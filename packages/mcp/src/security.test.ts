/**
 * Security negative tests (run 2, task 6). Each test pins down one finding
 * of reports/run-2/SECURITY_REVIEW.md: internals never reach the wire,
 * headers cannot redirect a call, hidden tools never become tasks, foreign
 * and expired tasks look unknown, and oversized principals are refused.
 */

import {
  Client,
  InMemoryTransport,
  ProtocolError,
  StreamableHTTPClientTransport,
  type Transport,
} from "@modelcontextprotocol/client";
import { TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";
import { initTRPC, TRPCError } from "@trpc/server";
import {
  createTaskRunner,
  createToolRegistry,
  InMemoryTaskStore,
  InProcessTaskExecutor,
  type McpMeta,
  type TaskExecutor,
  type TaskPrincipal,
  type TaskStore,
} from "@trpc-mcp/core";
import { afterEach, describe, expect, it } from "vitest";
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

const SECRET = "hunter2@db.internal";
const MODERN = { versionNegotiation: { mode: { pin: "2026-07-28" } } } as const;
type Content = Array<{ type: string; text: string }>;
const textOf = (r: { content?: unknown }): string => (r.content as Content)[0]?.text ?? "";

const executors: InProcessTaskExecutor[] = [];
const clients: Client[] = [];
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close().catch(() => undefined)));
  await Promise.all(executors.splice(0).map((e) => e.stop()));
});

interface HandlerOptions {
  createContext?: () => Promise<TaskTestContext>;
  store?: TaskStore;
  executor?: Pick<TaskExecutor, "submit">;
  principal?: (ctx: TaskTestContext) => TaskPrincipal | undefined;
  now?: () => number;
  withTasks?: boolean;
}

function bearer(request: Request): string | null {
  const auth = request.headers.get("authorization");
  return auth?.startsWith("Bearer ") === true ? auth.slice(7) : null;
}

function makeHandler(opts: HandlerOptions = {}) {
  const store = opts.store ?? new InMemoryTaskStore(opts.now ? { now: opts.now } : {});
  const executor = new InProcessTaskExecutor();
  executors.push(executor);
  void executor.start(
    createTaskRunner<TaskTestContext>({
      store,
      registry: createToolRegistry<TaskRouter, TaskTestContext>({
        router: taskRouter,
        createContext: () => ({ user: null }),
        policy: taskPolicy,
      }),
      createTaskContext: taskContextFromPrincipal,
    }),
  );
  const handler = createHttpHandler<TaskRouter, TaskTestContext>({
    router: taskRouter,
    name: "security-test",
    version: "0.0.1",
    policy: taskPolicy,
    auth: "custom",
    createContext:
      opts.createContext ??
      (async (info) => ({ user: info.transport === "http" ? bearer(info.request) : null })),
    ...(opts.withTasks === false
      ? {}
      : {
          tasks: {
            store,
            executor: opts.executor ?? executor,
            principal: opts.principal ?? taskPrincipal,
            ttlMs: 60_000,
            pollIntervalMs: 10,
          },
        }),
  });
  return { handler, store };
}

/** A fetch onto the handler that records every response body. */
function recording(
  handler: (r: Request) => Promise<Response>,
  rewrite?: (request: Request) => Promise<Request>,
) {
  const bodies: string[] = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    let request = new Request(url, init);
    if (rewrite !== undefined) request = await rewrite(request);
    const response = await handler(request);
    bodies.push(await response.clone().text());
    return response;
  };
  return { fetch, bodies };
}

async function connect(
  fetch: (url: string | URL | Request, init?: RequestInit) => Promise<Response>,
  opts: { user?: string; era?: "modern" | "legacy"; extension?: boolean } = {},
) {
  const tasks = new TasksClientExtension();
  const client = new Client(
    { name: "security-test-client", version: "0.0.0" },
    {
      ...(opts.era === "legacy" ? {} : MODERN),
      ...(opts.extension === false ? {} : { extensions: [tasks] }),
    },
  );
  clients.push(client);
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://security.test/mcp"), {
      fetch,
      requestInit: {
        headers: opts.user !== undefined ? { authorization: `Bearer ${opts.user}` } : {},
      },
    }),
  );
  return { client, tasks };
}

async function failure(promise: Promise<unknown>): Promise<{ code: number; message: string }> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ProtocolError) return { code: error.code, message: error.message };
    const e = error as { code?: unknown; message?: unknown };
    return { code: Number(e.code), message: String(e.message) };
  }
  throw new Error("expected the request to fail");
}

describe("error sanitization on the wire", () => {
  for (const era of ["modern", "legacy"] as const) {
    for (const withTasks of [true, false]) {
      it(`${era}, tasks ${withTasks ? "on" : "off"}: a throwing createContext leaks nothing`, async () => {
        const { handler } = makeHandler({
          withTasks,
          createContext: async () => {
            throw new Error(`session store unreachable: postgres://admin:${SECRET}`);
          },
        });
        const { fetch, bodies } = recording(handler);
        // Depending on the era and the tasks option the failure surfaces at
        // connect, list or call; whichever it is, it must not carry the cause.
        const attempt = (async () => {
          const { client } = await connect(fetch, { user: "alice", era });
          await client.listTools();
          await client.callTool({ name: "plain", arguments: {} });
        })();
        const error = await failure(attempt);
        expect(error.message).not.toContain(SECRET);
        expect(bodies.length).toBeGreaterThan(0);
        for (const body of bodies) expect(body).not.toContain(SECRET);
      });
    }
  }

  it("an intentional TRPCError from createContext keeps its code and message", async () => {
    const { handler } = makeHandler({
      withTasks: false,
      createContext: async () => {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Invalid token." });
      },
    });
    const { fetch } = recording(handler);
    const { client } = await connect(fetch, { user: "alice" });
    const result = await client.callTool({ name: "plain", arguments: {} });
    expect(result.isError).toBe(true);
    expect(JSON.parse(textOf(result))).toEqual({ code: "UNAUTHORIZED", message: "Invalid token." });
  });

  it("retries a failed context build on the next request of the same connection", async () => {
    let attempts = 0;
    const server = createMcpServer<TaskRouter, TaskTestContext>(
      {
        router: taskRouter,
        name: "retry-test",
        version: "0",
        createContext: async () => {
          attempts += 1;
          if (attempts === 1) throw new Error(`transient: ${SECRET}`);
          return { user: "alice" };
        },
      },
      { transport: "stdio", env: {} },
    );
    const client = new Client({ name: "retry-client", version: "0" });
    clients.push(client);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([
      server.connect(serverTransport as Transport),
      client.connect(clientTransport),
    ]);
    const first = await failure(client.listTools());
    expect(first.message).not.toContain(SECRET);
    expect((await client.listTools()).tools.map((t) => t.name)).toContain("plain");
    expect(attempts).toBe(2);
  });

  // Run 6 (reports/run-5/CODE_REVIEW.md N14): with tasks, createHttpHandler
  // builds the context before the server, and a failure there was swallowed
  // and then built again to answer it, so a createContext with side effects
  // (a rate limit, an audit log) counted the request twice.
  for (const era of ["modern", "legacy"] as const) {
    for (const withTasks of [true, false]) {
      it(`${era}, tasks ${withTasks ? "on" : "off"}: a failing createContext runs at most once per HTTP request`, async () => {
        let attempts = 0;
        const { handler } = makeHandler({
          withTasks,
          createContext: async () => {
            attempts += 1;
            throw new TRPCError({ code: "UNAUTHORIZED", message: "Invalid token." });
          },
        });
        // How many context builds each HTTP request caused, once its body is complete.
        const perRequest: number[] = [];
        const fetch = async (url: string | URL | Request, init?: RequestInit) => {
          const before = attempts;
          const response = await handler(new Request(url, init));
          await response.clone().text();
          perRequest.push(attempts - before);
          return response;
        };
        const { client } = await connect(fetch, { user: "alice", era });
        const result = await client.callTool({ name: "plain", arguments: {} });
        expect(result.isError).toBe(true);
        expect(JSON.parse(textOf(result))).toEqual({
          code: "UNAUTHORIZED",
          message: "Invalid token.",
        });
        expect(perRequest.length).toBeGreaterThan(0);
        expect(Math.max(...perRequest)).toBe(1);
      });
    }
  }

  it("a failing task store leaks nothing when a task is created or read", async () => {
    const broken: TaskStore = new Proxy(new InMemoryTaskStore(), {
      get(target, property, receiver) {
        if (property === "create" || property === "get" || property === "exists") {
          return async () => {
            throw new Error(`ECONNREFUSED redis://default:${SECRET}:6379`);
          };
        }
        const value: unknown = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const { handler } = makeHandler({ store: broken });
    const { fetch, bodies } = recording(handler);
    const { tasks } = await connect(fetch, { user: "alice" });

    const created = await tasks.callTool({ name: "report", arguments: { key: "x" } });
    expect(created.kind).toBe("result");
    if (created.kind !== "result") return;
    expect(created.result.isError).toBe(true);
    expect(JSON.parse(textOf(created.result))).toEqual({
      code: "INTERNAL",
      message: "Task could not be created.",
    });

    const read = await failure(tasks.get("00000000-0000-4000-8000-000000000000"));
    expect(read.message).not.toContain(SECRET);
    for (const body of bodies) expect(body).not.toContain(SECRET);
  });
});

describe("oversized principal", () => {
  it("is refused with a sanitized tool error and creates no task", async () => {
    const { handler, store } = makeHandler({
      // Server-side identity data the client may influence (a display name).
      principal: (ctx) =>
        ctx.user === null ? undefined : { id: ctx.user, claims: { name: "é".repeat(3000) } },
    });
    const { fetch, bodies } = recording(handler);
    const { tasks } = await connect(fetch, { user: "alice" });
    const outcome = await tasks.callTool({ name: "report", arguments: { key: "big" } });
    expect(outcome.kind).toBe("result");
    if (outcome.kind !== "result") return;
    expect(outcome.result.isError).toBe(true);
    expect(JSON.parse(textOf(outcome.result)).code).toBe("INTERNAL");
    expect((store as InMemoryTaskStore).size).toBe(0);
    expect(waitingOn("big")).toBe(false);
    // tasks/get with the same identity fails closed like an unknown id.
    expect((await failure(tasks.get("00000000-0000-4000-8000-000000000000"))).code).toBe(-32602);
    for (const body of bodies) expect(body).not.toMatch(/exceeds|TaskPrincipalError/);
  });
});

describe("tampered Mcp-Name header (2026-07-28 HTTP binding)", () => {
  const setHeader = (name: string) => async (request: Request) => {
    if (request.headers.get("mcp-method") !== "tools/call") return request;
    const headers = new Headers(request.headers);
    headers.set("mcp-name", name);
    return new Request(request, { headers });
  };

  it("rejects a tools/call whose header names another tool, before anything runs", async () => {
    const { handler, store } = makeHandler();
    const { fetch } = recording(handler, setHeader("plain"));
    const { tasks } = await connect(fetch, { user: "alice" });
    const error = await failure(tasks.callTool({ name: "report", arguments: { key: "t1" } }));
    expect(error.code).toBe(-32020);
    expect((store as InMemoryTaskStore).size).toBe(0);
    expect(waitingOn("t1")).toBe(false);
  });

  it("rejects a body rewritten to a hidden tool while the header still names a visible one", async () => {
    const { handler, store } = makeHandler();
    const rewriteBody = async (request: Request) => {
      if (request.headers.get("mcp-method") !== "tools/call") return request;
      const body = (await request.json()) as { params: { name: string } };
      body.params.name = "secret";
      return new Request(request.url, {
        method: request.method,
        headers: request.headers,
        body: JSON.stringify(body),
      });
    };
    const { fetch } = recording(handler, rewriteBody);
    const { tasks } = await connect(fetch, { user: "admin" });
    const error = await failure(tasks.callTool({ name: "plain", arguments: {} }));
    expect(error.code).toBe(-32020);
    expect((store as InMemoryTaskStore).size).toBe(0);
  });

  it("rejects tasks/get whose header names another task id", async () => {
    const { handler } = makeHandler();
    const tamper = async (request: Request) => {
      if (request.headers.get("mcp-method") !== "tasks/get") return request;
      const headers = new Headers(request.headers);
      headers.set("mcp-name", "00000000-0000-4000-8000-000000000000");
      return new Request(request, { headers });
    };
    const { fetch } = recording(handler, tamper);
    const { tasks } = await connect(fetch, { user: "alice" });
    const outcome = await tasks.callTool({ name: "report", arguments: { key: "t3" } });
    if (outcome.kind !== "task") throw new Error("expected a task");
    expect((await failure(tasks.get(outcome.task.taskId))).code).toBe(-32020);
    await openGate("t3");
  });

  it("2025-era requests are authorized from the body; a header cannot unlock a hidden tool", async () => {
    const { handler } = makeHandler();
    const { fetch } = recording(handler, setHeader("plain"));
    const { client } = await connect(fetch, { user: "bob", era: "legacy" });
    const result = await client.callTool({ name: "secret", arguments: {} });
    expect(result.isError).toBe(true);
    expect(JSON.parse(textOf(result))).toEqual({ code: "NOT_FOUND", message: "Tool not found." });
  });
});

describe("hidden tools and tasks", () => {
  it("a 2025-era client calling a hidden task-required tool gets NOT_FOUND, not -32021", async () => {
    const { handler, store } = makeHandler();
    const { fetch } = recording(handler);
    const { client } = await connect(fetch, { user: "bob", era: "legacy", extension: false });
    const result = await client.callTool({ name: "secret", arguments: {} });
    expect(JSON.parse(textOf(result))).toEqual({ code: "NOT_FOUND", message: "Tool not found." });
    expect((store as InMemoryTaskStore).size).toBe(0);
  });
});

describe("task quota (run 3)", () => {
  it("answers TOO_MANY_REQUESTS over the quota, creates nothing, and frees the slot when a task ends", async () => {
    const store = new InMemoryTaskStore({ maxActiveTasksPerPrincipal: 2 });
    const { handler } = makeHandler({ store });
    const { fetch } = recording(handler);
    const alice = await connect(fetch, { user: "alice" });
    const bob = await connect(fetch, { user: "bob" });

    const first = await alice.tasks.callTool({ name: "report", arguments: { key: "q1" } });
    const second = await alice.tasks.callTool({ name: "report", arguments: { key: "q2" } });
    expect([first.kind, second.kind]).toEqual(["task", "task"]);

    const third = await alice.tasks.callTool({ name: "report", arguments: { key: "q3" } });
    expect(third.kind).toBe("result");
    if (third.kind !== "result" || first.kind !== "task") return;
    expect(third.result.isError).toBe(true);
    expect(JSON.parse(textOf(third.result))).toEqual({
      code: "TOO_MANY_REQUESTS",
      message:
        "Task quota reached: at most 2 active tasks per caller. Wait for one to finish or cancel one, then try again.",
    });
    expect(store.size).toBe(2);
    expect(waitingOn("q3")).toBe(false);

    // Per principal: bob is not affected by alice's tasks.
    expect((await bob.tasks.callTool({ name: "report", arguments: { key: "q4" } })).kind).toBe(
      "task",
    );

    await openGate("q1");
    expect((await alice.tasks.waitFor(first.task.taskId, { pollIntervalMs: 10 })).status).toBe(
      "completed",
    );
    expect((await alice.tasks.callTool({ name: "report", arguments: { key: "q5" } })).kind).toBe(
      "task",
    );
    for (const key of ["q2", "q4", "q5"]) await openGate(key);
  });
});

describe("expired tasks", () => {
  it("cannot be read, cancelled, updated or run once the TTL has passed", async () => {
    let now = Date.now();
    const { handler, store } = makeHandler({
      now: () => now,
      executor: { submit: async () => undefined },
    });
    const { fetch } = recording(handler);
    const { tasks } = await connect(fetch, { user: "alice" });
    const outcome = await tasks.callTool({ name: "report", arguments: { key: "late" } });
    if (outcome.kind !== "task") throw new Error("expected a task");
    const { taskId } = outcome.task;
    now += 60_001;
    expect((await failure(tasks.get(taskId))).code).toBe(-32602);
    expect((await failure(tasks.cancel(taskId))).code).toBe(-32602);
    expect((await failure(tasks.update(taskId, {}))).code).toBe(-32602);
    // A worker that picks the id up late finds nothing to run.
    expect(await store.claim(taskId, { workerId: "late-worker", leaseMs: 1000 })).toBeUndefined();
    expect(waitingOn("late")).toBe(false);
  });
});

// Run 5 (reports/run-5/CODE_REVIEW.md B1): a result JSON cannot carry made
// the tools/call handler throw, and the SDK sent the TypeError's message, or
// whatever a throwing toJSON said, to the client.
const s = initTRPC.context<{ user: string | null }>().meta<McpMeta>().create();
const unserializableRouter = s.router({
  bigint: s.procedure.meta({ mcp: { expose: true } }).query(() => ({ id: 1n })),
  cycle: s.procedure.meta({ mcp: { expose: true } }).query(() => {
    const node: Record<string, unknown> = { name: "node" };
    node.self = node;
    return node;
  }),
  lazy: s.procedure.meta({ mcp: { expose: true } }).query(() => ({
    toJSON(): never {
      throw new Error(`lazy load failed: postgres://admin:${SECRET}`);
    },
  })),
  fn: s.procedure.meta({ mcp: { expose: true } }).query(() => () => "x"),
  report: s.procedure
    .meta({ mcp: { expose: true, task: "optional" } })
    .mutation(() => ({ id: 2n })),
});
type UnserializableRouter = typeof unserializableRouter;
const UNSERIALIZABLE = { code: "INTERNAL", message: "The tool result could not be serialized." };

describe("results that cannot be serialized", () => {
  for (const era of ["modern", "legacy"] as const) {
    it(`${era}: answer a sanitized tool error, never the serializer's message`, async () => {
      const handler = createHttpHandler<UnserializableRouter, { user: string | null }>({
        router: unserializableRouter,
        name: "serialize-test",
        version: "0.0.1",
        auth: "none",
        createContext: () => ({ user: null }),
      });
      const { fetch, bodies } = recording(handler);
      const { client } = await connect(fetch, { era, extension: false });
      for (const name of ["bigint", "cycle", "lazy", "fn"]) {
        const response = await client.callTool({ name, arguments: {} }).then(
          (result) => ({ result }),
          (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }),
        );
        expect(JSON.stringify(response)).not.toMatch(/BigInt|circular|lazy load|hunter2/i);
        expect(response).toHaveProperty("result");
        if (!("result" in response)) continue;
        expect(response.result.isError).toBe(true);
        expect(JSON.parse(textOf(response.result))).toEqual(UNSERIALIZABLE);
      }
      for (const body of bodies) expect(body).not.toMatch(/BigInt|circular|lazy load|hunter2/i);
    });
  }

  it("a task whose result cannot be serialized completes with the same tool error", async () => {
    const store = new InMemoryTaskStore();
    const executor = new InProcessTaskExecutor();
    executors.push(executor);
    const options = {
      router: unserializableRouter,
      createContext: () => ({ user: "alice" }),
    };
    await executor.start(
      createTaskRunner<{ user: string | null }>({
        store,
        registry: createToolRegistry<UnserializableRouter, { user: string | null }>(options),
        createTaskContext: (principal) => ({ user: principal.id }),
      }),
    );
    const handler = createHttpHandler<UnserializableRouter, { user: string | null }>({
      ...options,
      name: "serialize-task-test",
      version: "0.0.1",
      auth: "custom",
      tasks: {
        store,
        executor,
        principal: (ctx) => (ctx.user === null ? undefined : { id: ctx.user }),
        pollIntervalMs: 10,
      },
    });
    const { fetch, bodies } = recording(handler);
    const { tasks } = await connect(fetch);
    const outcome = await tasks.callTool({ name: "report", arguments: {} });
    if (outcome.kind !== "task") throw new Error("expected a task");
    const done = await tasks.waitFor(outcome.task.taskId, { pollIntervalMs: 10 });
    expect(done.status).toBe("completed");
    if (done.status !== "completed") return;
    expect(done.result.isError).toBe(true);
    expect(JSON.parse(textOf(done.result))).toEqual(UNSERIALIZABLE);
    for (const body of bodies) expect(body).not.toMatch(/BigInt|Task store unavailable/i);
  });
});
