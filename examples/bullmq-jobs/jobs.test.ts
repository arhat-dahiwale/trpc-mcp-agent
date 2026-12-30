/**
 * Durable report tasks against real Redis + BullMQ
 * (docker run -p 6399:6379 redis:8-alpine). Reported as skipped when Redis
 * is unreachable.
 */

import { afterAll, describe, expect, it } from "vitest";
import IORedis from "ioredis";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";
import { createHttpHandler } from "@trpc-mcp/mcp";
import { createTaskInfra, REDIS_URL, type TaskInfra } from "./queue.js";
import { jobsRouter, taskPrincipal, type JobsContext, type JobsRouter } from "./router.js";
import { startReportWorker } from "./worker.js";

async function redisAvailable(): Promise<boolean> {
  const probe = new IORedis(REDIS_URL, {
    lazyConnect: true,
    connectTimeout: 500,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
  });
  probe.on("error", () => undefined);
  try {
    await probe.connect();
    return probe.status === "ready";
  } catch {
    return false;
  } finally {
    probe.disconnect();
  }
}

const redisUp = await redisAvailable();
const tag = globalThis.crypto.randomUUID().slice(0, 8);
let infra: TaskInfra | undefined;

afterAll(async () => {
  if (infra === undefined) return;
  // SCAN, not KEYS: KEYS blocks Redis while it walks every key.
  for await (const keys of infra.redis.scanStream({ match: `*${tag}*`, count: 500 })) {
    if ((keys as string[]).length > 0) await infra.redis.unlink(...(keys as string[]));
  }
  await infra.close();
});

async function connect(user: string, withTasks: boolean) {
  infra ??= createTaskInfra({ prefix: `example-${tag}:`, queueName: `reports-${tag}` });
  const handler = createHttpHandler<JobsRouter, JobsContext>({
    router: jobsRouter,
    name: "bullmq-demo",
    version: "0.2.0",
    auth: "custom",
    createContext: async (info) => {
      const auth = info.transport === "http" ? info.request.headers.get("authorization") : null;
      return { userId: auth?.startsWith("Bearer ") === true ? auth.slice(7) : null };
    },
    tasks: {
      store: infra.store,
      executor: infra.executor,
      principal: taskPrincipal,
      pollIntervalMs: 50,
    },
  });
  const tasks = new TasksClientExtension();
  const client = new Client(
    { name: "example-test", version: "0" },
    withTasks ? { versionNegotiation: { mode: { pin: "2026-07-28" } }, extensions: [tasks] } : {},
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://example.test/mcp"), {
      fetch: (url, init) => handler(new Request(url, init)),
      requestInit: { headers: { authorization: `Bearer ${user}` } },
    }),
  );
  return { client, tasks };
}

describe.skipIf(!redisUp)("durable report tasks (Redis + BullMQ)", () => {
  it("returns a task id at once; a BullMQ worker completes it", { timeout: 30_000 }, async () => {
    const { client, tasks } = await connect("u1", true);
    try {
      await startReportWorker(infra as TaskInfra);
      const outcome = await tasks.callTool({
        name: "reports_generate",
        arguments: { from: "2026-01-01", to: "2026-01-31", pages: 4 },
      });
      expect(outcome.kind).toBe("task");
      if (outcome.kind !== "task") return;
      const done = await tasks.waitFor(outcome.task.taskId, { pollIntervalMs: 50 });
      expect(done.status).toBe("completed");
      const result = (done as unknown as { result: { content: Array<{ text: string }> } }).result;
      const data = JSON.parse(result.content[0]?.text ?? "{}") as { url: string; pages: number };
      expect(data.pages).toBe(4);
      expect(data.url).toContain("/reports/u1/2026-01-01_2026-01-31_");
    } finally {
      await client.close();
    }
  });

  it("hides one user's task from another", { timeout: 30_000 }, async () => {
    const owner = await connect("u1", true);
    const other = await connect("u2", true);
    try {
      const outcome = await owner.tasks.callTool({
        name: "reports_generate",
        arguments: { from: "2026-02-01", to: "2026-02-28" },
      });
      if (outcome.kind !== "task") throw new Error("expected a task");
      await expect(other.tasks.get(outcome.task.taskId)).rejects.toMatchObject({ code: -32602 });
      await owner.tasks.waitFor(outcome.task.taskId, { pollIntervalMs: 50 });
    } finally {
      await owner.client.close();
      await other.client.close();
    }
  });

  it(
    "a client without the extension waits and gets progress, as before",
    { timeout: 30_000 },
    async () => {
      const { client } = await connect("u3", false);
      try {
        const progress: number[] = [];
        const result = await client.callTool(
          {
            name: "reports_generate",
            arguments: { from: "2026-03-01", to: "2026-03-31", pages: 3 },
          },
          { onprogress: (p) => progress.push(p.progress) },
        );
        expect(result.isError).toBeUndefined();
        expect(progress).toEqual([1, 2, 3]);
      } finally {
        await client.close();
      }
    },
  );
});
