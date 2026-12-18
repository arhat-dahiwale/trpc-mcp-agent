/**
 * T3 exit test: tasks survive a hard kill of the server and the worker.
 *
 * 1. Start server1 + worker1. Start a slow query and a slow mutation task
 *    and wait until the worker reports them running.
 * 2. SIGKILL worker1. Start a quick task (it stays queued: no worker).
 * 3. SIGKILL server1. Optionally restart the Redis container
 *    (TASKS_REDIS_CONTAINER) to prove persistence.
 * 4. Start server2 + worker2 and poll the same task ids with a new client:
 *    the queued task completes; the running query and mutation settle
 *    `failed` "Task interrupted" and are never run again (D6).
 */

import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";
import { connect, redisAvailable } from "./redis.js";

const up = await redisAvailable();
const prefix = `restart-${globalThis.crypto.randomUUID().slice(0, 8)}:`;
const children = new Set<ChildProcess>();
const packageDir = resolve(import.meta.dirname, "..");

afterAll(async () => {
  for (const child of children) child.kill("SIGKILL");
  if (!up) return;
  const redis = connect();
  const keys = await redis.keys(`*${prefix.replace(/[^A-Za-z0-9_-]/g, "_")}*`);
  const own = await redis.keys(`${prefix}*`);
  const all = [...keys, ...own];
  if (all.length > 0) await redis.del(...all);
  redis.disconnect();
});

function start(role: "server" | "worker"): Promise<{ child: ChildProcess; port: number }> {
  const child = spawn(process.execPath, ["--import", "tsx", "test/fixtures/app.ts"], {
    cwd: packageDir,
    env: { ...process.env, ROLE: role, TASKS_PREFIX: prefix },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.add(child);
  return new Promise((resolvePromise, reject) => {
    let out = "";
    let err = "";
    const timer = setTimeout(() => reject(new Error(`${role} did not start: ${err}`)), 30_000);
    child.stderr?.on("data", (d: Buffer) => (err += d.toString()));
    child.stdout?.on("data", (d: Buffer) => {
      out += d.toString();
      const match = /READY (\d+)/.exec(out);
      if (match !== null) {
        clearTimeout(timer);
        resolvePromise({ child, port: Number(match[1]) });
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`${role} exited early (${String(code)}): ${err}`));
    });
  });
}

async function killHard(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  const exited = new Promise((r) => child.once("exit", r));
  child.kill("SIGKILL");
  await exited;
  children.delete(child);
}

async function client(port: number) {
  const tasks = new TasksClientExtension();
  const c = new Client(
    { name: "restart-test", version: "0.0.0" },
    { versionNegotiation: { mode: { pin: "2026-07-28" } }, extensions: [tasks] },
  );
  await c.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { authorization: "Bearer alice" } },
    }),
  );
  return { c, tasks };
}

async function startTask(tasks: TasksClientExtension, name: string, args: Record<string, unknown>) {
  const outcome = await tasks.callTool({ name, arguments: args });
  if (outcome.kind !== "task") throw new Error(`expected a task: ${JSON.stringify(outcome)}`);
  return outcome.task.taskId;
}

async function until<T>(read: () => Promise<T>, ok: (v: T) => boolean, ms = 20_000): Promise<T> {
  const deadline = Date.now() + ms;
  let value = await read();
  while (!ok(value) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
    value = await read();
  }
  return value;
}

describe.skipIf(!up)("restart safety (Redis + BullMQ, real processes)", () => {
  it(
    "a queued task completes and running tasks settle failed interrupted after a hard restart",
    { timeout: 120_000 },
    async () => {
      const server1 = await start("server");
      const worker1 = await start("worker");
      const first = await client(server1.port);

      const slowQuery = await startTask(first.tasks, "slowQuery", {});
      const slowMutation = await startTask(first.tasks, "slowMutation", {});
      for (const id of [slowQuery, slowMutation]) {
        const running = await until(
          () => first.tasks.get(id),
          (task) => task.statusMessage === "running",
        );
        expect(running).toMatchObject({ status: "working", statusMessage: "running" });
      }

      await killHard(worker1.child);
      const quick = await startTask(first.tasks, "quick", { n: 21 });
      expect((await first.tasks.get(quick)).status).toBe("working");
      await first.c.close().catch(() => undefined);
      await killHard(server1.child);

      const container = process.env.TASKS_REDIS_CONTAINER;
      if (container !== undefined && container !== "") {
        execFileSync("docker", ["restart", container], { stdio: "ignore", timeout: 60_000 });
        await until(redisAvailable, (v) => v, 30_000);
      }

      const server2 = await start("server");
      const worker2 = await start("worker");
      const second = await client(server2.port);
      try {
        const done = await until(
          () => second.tasks.get(quick),
          (task) => task.status !== "working",
        );
        expect(done.status).toBe("completed");
        const result = (done as unknown as { result: { content: Array<{ text: string }> } }).result;
        expect(JSON.parse(result.content[0]?.text ?? "{}")).toEqual({ doubled: 42, by: "alice" });

        for (const id of [slowQuery, slowMutation]) {
          const settled = await until(
            () => second.tasks.get(id),
            (task) => task.status !== "working",
          );
          expect(settled).toMatchObject({
            taskId: id,
            status: "failed",
            statusMessage: "Task interrupted",
            error: { code: -32603, message: "Task interrupted" },
          });
        }

        // D6: nothing ran twice, even though BullMQ saw the jobs die mid-run.
        await new Promise((r) => setTimeout(r, 1_000));
        const redis = connect();
        try {
          expect(await redis.get(`${prefix}runs:slowQuery`)).toBe("1");
          expect(await redis.get(`${prefix}runs:slowMutation`)).toBe("1");
          expect(await redis.get(`${prefix}runs:quick`)).toBe("1");
        } finally {
          redis.disconnect();
        }
      } finally {
        await second.c.close().catch(() => undefined);
        await killHard(worker2.child);
        await killHard(server2.child);
      }
    },
  );
});
