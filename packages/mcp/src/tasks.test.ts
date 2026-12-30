/**
 * Contract tests for durable tasks over the MCP Tasks extension
 * (io.modelcontextprotocol/tasks, spec 2026-07-28), driven by real SDK
 * clients against createHttpHandler in-process (the handler's fetch is used
 * as the client's fetch; nothing is dialed).
 */

import { Client, ProtocolError, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";
import {
  createTaskRunner,
  InMemoryTaskStore,
  InProcessTaskExecutor,
  createToolRegistry,
  principalKey,
  type TaskExecutor,
} from "@trpc-mcp/core";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { createHttpHandler } from "./http.js";
import { createMcpServer } from "./server.js";
import {
  openGate,
  taskContextFromPrincipal,
  taskPolicy,
  taskPrincipal,
  taskRouter,
  waitingOn,
  type TaskRouter,
  type TaskTestContext,
} from "./fixtures/task-router.js";

const MODERN = { versionNegotiation: { mode: { pin: "2026-07-28" } } } as const;
type Content = Array<{ type: string; text: string }>;
const textOf = (r: { content?: unknown }): string => (r.content as Content)[0]?.text ?? "";

interface Harness {
  store: InMemoryTaskStore;
  executor: InProcessTaskExecutor;
  fetch: (url: string | URL | Request, init?: RequestInit) => Promise<Response>;
  stop: () => Promise<void>;
}

const harnesses: Harness[] = [];
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map((h) => h.stop()));
});

function makeHarness(
  opts: { now?: () => number; executor?: TaskExecutor; withTasks?: boolean } = {},
): Harness {
  const store = new InMemoryTaskStore(opts.now !== undefined ? { now: opts.now } : {});
  const executor = new InProcessTaskExecutor();
  const registry = createToolRegistry<TaskRouter, TaskTestContext>({
    router: taskRouter,
    createContext: () => ({ user: null }),
    policy: taskPolicy,
  });
  void executor.start(
    createTaskRunner<TaskTestContext>({
      store,
      registry,
      createTaskContext: taskContextFromPrincipal,
      leaseMs: 2000,
      heartbeatMs: 10,
    }),
  );
  const handler = createHttpHandler<TaskRouter, TaskTestContext>({
    router: taskRouter,
    name: "tasks-test",
    version: "0.0.1",
    policy: taskPolicy,
    createContext: async (info) => {
      const auth = info.transport === "http" ? info.request.headers.get("authorization") : null;
      return { user: auth?.startsWith("Bearer ") === true ? auth.slice(7) : null };
    },
    auth: "custom",
    ...(opts.withTasks === false
      ? {}
      : {
          tasks: {
            store,
            executor: opts.executor ?? executor,
            principal: taskPrincipal,
            ttlMs: 60_000,
            pollIntervalMs: 10,
          },
        }),
  });
  const harness: Harness = {
    store,
    executor,
    fetch: (url, init) => handler(new Request(url, init)),
    stop: () => executor.stop(),
  };
  harnesses.push(harness);
  return harness;
}

async function connect(
  h: Harness,
  opts: { user?: string; extension?: boolean; era?: "modern" | "legacy" } = {},
) {
  const tasks = new TasksClientExtension();
  const client = new Client(
    { name: "tasks-test-client", version: "0.0.0" },
    {
      ...(opts.era === "legacy" ? {} : MODERN),
      ...(opts.extension === false ? {} : { extensions: [tasks] }),
    },
  );
  const transport = new StreamableHTTPClientTransport(new URL("http://tasks.test/mcp"), {
    fetch: h.fetch,
    requestInit: {
      headers: opts.user !== undefined ? { authorization: `Bearer ${opts.user}` } : {},
    },
  });
  await client.connect(transport);
  return { client, tasks };
}

async function startTask(tasks: TasksClientExtension, name: string, args: Record<string, unknown>) {
  const outcome = await tasks.callTool({ name, arguments: args });
  if (outcome.kind !== "task") throw new Error(`expected a task, got ${JSON.stringify(outcome)}`);
  return outcome.task;
}

async function protocolError(
  promise: Promise<unknown>,
): Promise<{ code: number; message: string }> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ProtocolError) return { code: error.code, message: error.message };
    const e = error as { code?: unknown; message?: unknown };
    return { code: Number(e.code), message: String(e.message) };
  }
  throw new Error("expected a protocol error");
}

describe("tasks: lifecycle", () => {
  it("advertises the extension and creates a durable task for a declaring client", async () => {
    const h = makeHarness();
    const { client, tasks } = await connect(h, { user: "alice" });
    try {
      expect(client.getServerCapabilities()?.extensions).toHaveProperty(
        "io.modelcontextprotocol/tasks",
      );
      const task = await startTask(tasks, "report", { key: "life-1" });
      expect(task).toMatchObject({ status: "working", ttlMs: 60_000, pollIntervalMs: 10 });
      expect(task.taskId).toMatch(/^[0-9a-f-]{36}$/);
      // Durable before the response: the store already has it.
      expect(await h.store.get(task.taskId, principalKey({ id: "alice" }))).toBeDefined();

      expect((await tasks.get(task.taskId)).status).toBe("working");
      await openGate("life-1");
      const done = await tasks.waitFor(task.taskId, { pollIntervalMs: 10 });
      expect(done.status).toBe("completed");
      if (done.status !== "completed") throw new Error("unreachable");
      const result = done.result as { content: Content; isError?: boolean };
      expect(result.isError).toBeUndefined();
      // The worker rebuilt the context from the stored principal.
      expect(JSON.parse(textOf(result))).toEqual({ report: "life-1", by: "alice" });
    } finally {
      await client.close();
    }
  });

  it("stores tool errors as completed + isError, sanitized", async () => {
    const h = makeHarness();
    const { client, tasks } = await connect(h, { user: "alice" });
    try {
      const boom = await tasks.waitFor((await startTask(tasks, "boom", {})).taskId, {
        pollIntervalMs: 10,
      });
      expect(boom.status).toBe("completed");
      const boomResult = (boom as unknown as { result: { content: Content; isError?: boolean } })
        .result;
      expect(boomResult.isError).toBe(true);
      expect(JSON.parse(textOf(boomResult))).toEqual({
        code: "FORBIDDEN",
        message: "Not for you.",
      });

      const leak = await tasks.waitFor((await startTask(tasks, "leak", {})).taskId, {
        pollIntervalMs: 10,
      });
      expect(leak.status).toBe("completed");
      expect(JSON.stringify(leak)).not.toContain("hunter2");
      expect(
        JSON.parse(textOf((leak as unknown as { result: { content: Content } }).result)).code,
      ).toBe("INTERNAL");

      // Invalid input is a tool error too (tRPC validates in the worker).
      const bad = await tasks.waitFor((await startTask(tasks, "report", { key: 42 })).taskId, {
        pollIntervalMs: 10,
      });
      expect(bad.status).toBe("completed");
      expect(
        JSON.parse(textOf((bad as unknown as { result: { content: Content } }).result)).code,
      ).toBe("BAD_REQUEST");
    } finally {
      await client.close();
    }
  });

  it("reports infrastructure failure as failed, interrupted", async () => {
    // An executor that never runs anything: we play a worker that dies.
    const h = makeHarness({
      executor: { submit: async () => undefined } as unknown as TaskExecutor,
    });
    const { client, tasks } = await connect(h, { user: "alice" });
    try {
      const task = await startTask(tasks, "report", { key: "dead" });
      await h.store.claim(task.taskId, { workerId: "doomed", leaseMs: 1 });
      await new Promise((r) => setTimeout(r, 10));
      expect((await h.store.reconcile({ unclaimedAfterMs: 60_000 })).interrupted).toEqual([
        task.taskId,
      ]);
      const view = await tasks.get(task.taskId);
      expect(view).toMatchObject({
        status: "failed",
        statusMessage: "Task interrupted",
        error: { code: -32603, message: "Task interrupted" },
      });
    } finally {
      await client.close();
    }
  });

  it("acknowledges tasks/update for known tasks only", async () => {
    const h = makeHarness();
    const { client, tasks } = await connect(h, { user: "alice" });
    try {
      const task = await startTask(tasks, "report", { key: "upd" });
      await expect(tasks.update(task.taskId, {})).resolves.toBeUndefined();
      expect((await protocolError(tasks.update("no-such-task", {}))).code).toBe(-32602);
      await openGate("upd");
    } finally {
      await client.close();
    }
  });
});

describe("tasks: cancellation (D5)", () => {
  it("cancels a queued task immediately", async () => {
    const h = makeHarness({
      executor: { submit: async () => undefined } as unknown as TaskExecutor,
    });
    const { client, tasks } = await connect(h, { user: "alice" });
    try {
      const task = await startTask(tasks, "report", { key: "queued" });
      await tasks.cancel(task.taskId);
      expect((await tasks.get(task.taskId)).status).toBe("cancelled");
    } finally {
      await client.close();
    }
  });

  it("keeps a running mutation working until it ends, then records cancelled", async () => {
    const h = makeHarness();
    const { client, tasks } = await connect(h, { user: "alice" });
    try {
      const task = await startTask(tasks, "report", { key: "running", honour: false });
      for (let i = 0; i < 400 && !waitingOn("running"); i++)
        await new Promise((r) => setTimeout(r, 5));
      await tasks.cancel(task.taskId);
      await new Promise((r) => setTimeout(r, 50));
      expect(await tasks.get(task.taskId)).toMatchObject({
        status: "working",
        statusMessage: "Cancellation requested",
      });
      // This procedure ignores the signal: the real outcome is recorded.
      await openGate("running");
      const done = await tasks.waitFor(task.taskId, { pollIntervalMs: 10 });
      expect(done.status).toBe("completed");
    } finally {
      await client.close();
    }
  });

  it("records cancelled when the mutation honours the signal", async () => {
    const h = makeHarness();
    const { client, tasks } = await connect(h, { user: "alice" });
    try {
      const task = await startTask(tasks, "report", { key: "honour", honour: true });
      for (let i = 0; i < 400 && !waitingOn("honour"); i++)
        await new Promise((r) => setTimeout(r, 5));
      await tasks.cancel(task.taskId);
      const done = await tasks.waitFor(task.taskId, { pollIntervalMs: 10 });
      expect(done.status).toBe("cancelled");
    } finally {
      await client.close();
    }
  });
});

describe("tasks: access control and expiry", () => {
  it("gives a foreign principal the same -32602 as an unknown id", async () => {
    const h = makeHarness();
    const alice = await connect(h, { user: "alice" });
    const bob = await connect(h, { user: "bob" });
    const anon = await connect(h);
    try {
      const task = await startTask(alice.tasks, "report", { key: "mine" });
      const unknown = await protocolError(bob.tasks.get("00000000-0000-4000-8000-000000000000"));
      const foreign = await protocolError(bob.tasks.get(task.taskId));
      expect(unknown.code).toBe(-32602);
      expect(foreign).toEqual(unknown);
      expect((await protocolError(anon.tasks.get(task.taskId))).code).toBe(-32602);
      expect((await protocolError(bob.tasks.cancel(task.taskId))).code).toBe(-32602);
      expect((await alice.tasks.get(task.taskId)).status).toBe("working");
      await openGate("mine");
    } finally {
      await Promise.all([alice.client.close(), bob.client.close(), anon.client.close()]);
    }
  });

  it("forgets expired tasks (-32602) and deletes them", async () => {
    let now = Date.now();
    const h = makeHarness({
      now: () => now,
      executor: { submit: async () => undefined } as unknown as TaskExecutor,
    });
    const { client, tasks } = await connect(h, { user: "alice" });
    try {
      const task = await startTask(tasks, "report", { key: "old" });
      now += 60_001;
      expect((await protocolError(tasks.get(task.taskId))).code).toBe(-32602);
      expect(h.store.size).toBe(0);
    } finally {
      await client.close();
    }
  });

  it("never creates a task, or a capability error, for a tool hidden by policy", async () => {
    const h = makeHarness();
    const withExt = await connect(h, { user: "bob" });
    const withoutExt = await connect(h, { user: "bob", extension: false });
    try {
      for (const client of [withExt.client, withoutExt.client]) {
        const r = await client.callTool({ name: "secret", arguments: {} });
        expect(r.isError).toBe(true);
        expect(JSON.parse(textOf(r))).toEqual({ code: "NOT_FOUND", message: "Tool not found." });
      }
      expect(h.store.size).toBe(0);
    } finally {
      await withExt.client.close();
      await withoutExt.client.close();
    }
  });

  it("gives anonymous callers no task: required tools answer UNAUTHORIZED, optional run normally", async () => {
    const h = makeHarness();
    const { client, tasks } = await connect(h);
    try {
      const required = await tasks.callTool({ name: "lookup", arguments: { q: "x" } });
      expect(required.kind).toBe("result");
      const result = (required as unknown as { result: { content: Content; isError?: boolean } })
        .result;
      expect(result.isError).toBe(true);
      expect(JSON.parse(textOf(result)).code).toBe("UNAUTHORIZED");
      const optional = await tasks.callTool({ name: "plain", arguments: {} });
      expect(optional.kind).toBe("result");
      expect(h.store.size).toBe(0);
    } finally {
      await client.close();
    }
  });
});

describe("tasks: clients without the extension, both eras", () => {
  for (const era of ["modern", "legacy"] as const) {
    it(`${era}: optional tools run as normal calls, required tools answer -32021`, async () => {
      const h = makeHarness();
      const { client } = await connect(h, { user: "alice", extension: false, era });
      try {
        expect(client.getProtocolEra()).toBe(era);
        const call = client.callTool({ name: "report", arguments: { key: `sync-${era}` } });
        await openGate(`sync-${era}`);
        const result = await call;
        expect(result.isError).toBeUndefined();
        expect(JSON.parse(textOf(result))).toEqual({ report: `sync-${era}`, by: "alice" });

        const missing = await protocolError(
          client.callTool({ name: "lookup", arguments: { q: "x" } }),
        );
        expect(missing.code).toBe(-32021);
        expect(h.store.size).toBe(0);
      } finally {
        await client.close();
      }
    });
  }

  it("modern client without the extension: tasks/get answers -32021", async () => {
    const h = makeHarness();
    const { client } = await connect(h, { user: "alice", extension: false });
    try {
      const error = await protocolError(
        client.request(
          { method: "tasks/get", params: { taskId: "x" } },
          z.object({}).passthrough(),
        ),
      );
      expect(error.code).toBe(-32021);
    } finally {
      await client.close();
    }
  });

  it("legacy client: tasks/get is not served (-32601)", async () => {
    const h = makeHarness();
    const { client } = await connect(h, { user: "alice", extension: false, era: "legacy" });
    try {
      const error = await protocolError(
        client.request(
          { method: "tasks/get", params: { taskId: "x" } },
          z.object({}).passthrough(),
        ),
      );
      expect(error.code).toBe(-32601);
    } finally {
      await client.close();
    }
  });

  it("without the tasks option, task meta is ignored", async () => {
    const h = makeHarness({ withTasks: false });
    const { client, tasks } = await connect(h, { user: "alice" });
    try {
      expect(client.getServerCapabilities()?.extensions ?? {}).not.toHaveProperty(
        "io.modelcontextprotocol/tasks",
      );
      const outcome = await tasks.callTool({ name: "lookup", arguments: { q: "x" } });
      expect(outcome.kind).toBe("result");
    } finally {
      await client.close();
    }
  });
});

describe("tasks over stdio (child process)", () => {
  it(
    "2026-07-28 client creates, polls and completes a task; a 2025 client gets -32021",
    { timeout: 60_000 },
    async () => {
      const { StdioClientTransport } = await import("@modelcontextprotocol/client/stdio");
      const { resolve } = await import("node:path");
      const spawn = async (modern: boolean) => {
        const tasks = new TasksClientExtension();
        const client = new Client(
          { name: "tasks-stdio", version: "0.0.0" },
          modern ? { ...MODERN, extensions: [tasks] } : {},
        );
        await client.connect(
          new StdioClientTransport({
            command: process.execPath,
            args: ["--import", "tsx", "src/fixtures/tasks-stdio-server.ts"],
            cwd: resolve(import.meta.dirname, ".."),
            env: { ...process.env, MCP_USER: "carol" } as Record<string, string>,
          }),
        );
        return { client, tasks };
      };

      const modern = await spawn(true);
      try {
        const task = await startTask(modern.tasks, "lookup", { q: "stdio" });
        const done = await modern.tasks.waitFor(task.taskId, { pollIntervalMs: 20 });
        expect(done.status).toBe("completed");
        expect(
          JSON.parse(textOf((done as unknown as { result: { content: Content } }).result)),
        ).toEqual({
          found: "stdio",
        });
      } finally {
        await modern.client.close();
      }

      const legacy = await spawn(false);
      try {
        expect(legacy.client.getProtocolEra()).toBe("legacy");
        expect(
          (await protocolError(legacy.client.callTool({ name: "lookup", arguments: { q: "x" } })))
            .code,
        ).toBe(-32021);
      } finally {
        await legacy.client.close();
      }
    },
  );
});

// Run 6 (reports/run-5/CODE_REVIEW.md N7): tasks.ttlMs was checked once per
// HTTP request, so a bad value made every request a 500 at run time, and
// tasks.pollIntervalMs was not checked at all (a NaN reached clients as null).
describe("tasks: options checked when the entry point is created", () => {
  const base = {
    router: taskRouter,
    name: "tasks-options-test",
    version: "0.0.1",
    createContext: () => ({ user: "alice" }),
  };
  const tasksWith = (extra: { ttlMs?: number; pollIntervalMs?: number }) => ({
    store: new InMemoryTaskStore(),
    executor: new InProcessTaskExecutor(),
    principal: taskPrincipal,
    ...extra,
  });

  it("createHttpHandler and createMcpServer refuse a TTL or poll interval that cannot work", () => {
    for (const extra of [
      { ttlMs: Number.NaN },
      { ttlMs: 0 },
      { ttlMs: -1 },
      { ttlMs: Number.POSITIVE_INFINITY },
      { pollIntervalMs: Number.NaN },
      { pollIntervalMs: 0 },
      { pollIntervalMs: -5 },
      { pollIntervalMs: Number.POSITIVE_INFINITY },
    ]) {
      const label = JSON.stringify(extra, (_k, v: unknown) =>
        typeof v === "number" && !Number.isFinite(v) ? String(v) : v,
      );
      expect(
        () =>
          createHttpHandler<TaskRouter, TaskTestContext>({
            ...base,
            auth: "custom",
            tasks: tasksWith(extra),
          }),
        label,
      ).toThrow(RangeError);
      expect(
        () =>
          createMcpServer<TaskRouter, TaskTestContext>(
            { ...base, tasks: tasksWith(extra) },
            { transport: "stdio", env: {} },
          ),
        label,
      ).toThrow(RangeError);
    }
    expect(() =>
      createHttpHandler<TaskRouter, TaskTestContext>({
        ...base,
        auth: "custom",
        tasks: tasksWith({ ttlMs: 1, pollIntervalMs: 1 }),
      }),
    ).not.toThrow();
  });
});
