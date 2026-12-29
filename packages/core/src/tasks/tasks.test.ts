import { describe, expect, it } from "vitest";
import { initTRPC, TRPCError } from "@trpc/server";
import { z } from "zod";
import { createToolRegistry } from "../registry.js";
import type { McpMeta, McpToolContext } from "../types.js";
import { InMemoryTaskStore, INTERRUPTED_FAILURE } from "./memory-store.js";
import { InProcessTaskExecutor } from "./memory-executor.js";
import { normalizePrincipal, principalKey, TaskPrincipalError } from "./principal.js";
import { createTaskRunner, startTaskReconciler } from "./runner.js";
import type { TaskPrincipal, TaskStore } from "./types.js";

interface Ctx {
  userId: string | null;
  mcp?: McpToolContext;
}

const t = initTRPC.context<Ctx>().meta<McpMeta>().create();
const authed = t.procedure.use(({ ctx, next }) => {
  if (ctx.userId === null) throw new TRPCError({ code: "UNAUTHORIZED", message: "login" });
  return next();
});

/** Controls for procedures that wait for the test. */
const gates = new Map<string, () => void>();
const gate = (key: string) => new Promise<void>((r) => gates.set(key, r));
const open = async (key: string) => {
  for (let i = 0; i < 200 && !gates.has(key); i++) await new Promise((r) => setTimeout(r, 5));
  gates.get(key)?.();
  gates.delete(key);
};

const router = t.router({
  add: authed
    .meta({ mcp: { expose: true, task: "optional" } })
    .input(z.object({ a: z.number(), b: z.number() }))
    .mutation(({ input, ctx }) => ({ sum: input.a + input.b, by: ctx.userId })),
  fail: authed.meta({ mcp: { expose: true, task: "optional" } }).query(() => {
    throw new TRPCError({ code: "NOT_FOUND", message: "nothing here" });
  }),
  slowQuery: authed
    .meta({ mcp: { expose: true, task: "required" } })
    .input(z.object({ key: z.string() }))
    .query(async ({ input, ctx }) => {
      ctx.mcp?.progress(1, 2, "half way");
      await gate(input.key);
      return { done: input.key };
    }),
  slowMutation: authed
    .meta({ mcp: { expose: true, task: "required" } })
    .input(z.object({ key: z.string(), honour: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      await gate(input.key);
      if (input.honour && ctx.mcp?.signal.aborted === true) {
        throw new TRPCError({ code: "CLIENT_CLOSED_REQUEST", message: "stopped" });
      }
      return { wrote: input.key };
    }),
});

const alice: TaskPrincipal = { id: "alice", tenantId: "org1" };
const bob: TaskPrincipal = { id: "bob", tenantId: "org1" };

function setup(opts: { now?: () => number; policyDenies?: string } = {}) {
  const store = new InMemoryTaskStore(opts.now ? { now: opts.now } : {});
  const registry = createToolRegistry<typeof router, Ctx>({
    router,
    createContext: () => ({ userId: null }),
    ...(opts.policyDenies !== undefined
      ? { policy: (_ctx, tool) => tool.name !== opts.policyDenies }
      : {}),
  });
  const executor = new InProcessTaskExecutor();
  const runner = createTaskRunner<Ctx>({
    store,
    registry,
    createTaskContext: (p) => ({ userId: p.id }),
    leaseMs: 1000,
    heartbeatMs: 10,
  });
  void executor.start(runner);
  const create = (
    tool: string,
    toolType: "query" | "mutation",
    input: unknown,
    principal = alice,
  ) => store.create({ tool, toolType, input, principal, ttlMs: 60_000, pollIntervalMs: 100 });
  return { store, registry, executor, runner, create };
}

async function waitFor(store: TaskStore, taskId: string, owner = alice, ms = 3000) {
  const deadline = Date.now() + ms;
  for (;;) {
    const view = await store.get(taskId, principalKey(owner));
    if (view !== undefined && view.status !== "working") return view;
    if (Date.now() > deadline) return view;
    await new Promise((r) => setTimeout(r, 5));
  }
}

describe("principal", () => {
  it("accepts plain JSON and builds an ownership key without claims", () => {
    const p = normalizePrincipal({
      id: "u1",
      tenantId: "t1",
      claims: { role: "admin", scopes: ["a"] },
    });
    expect(p).toEqual({ id: "u1", tenantId: "t1", claims: { role: "admin", scopes: ["a"] } });
    expect(principalKey(p)).toBe(principalKey({ id: "u1", tenantId: "t1" }));
    expect(principalKey({ id: "u1" })).not.toBe(principalKey({ id: "u1", tenantId: "t1" }));
  });

  it.each([
    ["a Request", new Request("http://x")],
    ["no id", { tenantId: "t" }],
    ["a function claim", { id: "u", claims: { f: () => 1 } }],
    ["a nested claim", { id: "u", claims: { o: { x: 1 } } }],
    ["an extra field", { id: "u", token: "secret" }],
    ["an oversize principal", { id: "u", claims: { big: "x".repeat(5000) } }],
  ])("rejects %s", (_label, value) => {
    expect(() => normalizePrincipal(value)).toThrow(TaskPrincipalError);
  });
});

describe("in-memory store and runner", () => {
  it("runs a task outside the request and stores the result as completed", async () => {
    const { store, create, executor } = setup();
    const task = await create("add", "mutation", { a: 2, b: 3 });
    expect(task.status).toBe("working");
    expect(task.taskId).toMatch(/^[0-9a-f-]{36}$/);
    await executor.submit(task.taskId);
    const done = await waitFor(store, task.taskId);
    expect(done?.status).toBe("completed");
    // The worker rebuilt the context from the principal: middleware saw alice.
    expect(done?.result).toMatchObject({ ok: true, data: { sum: 5, by: "alice" } });
  });

  it("stores tool errors as completed with an error result, not failed", async () => {
    const { store, create, executor } = setup();
    const task = await create("fail", "query", undefined);
    await executor.submit(task.taskId);
    const done = await waitFor(store, task.taskId);
    expect(done?.status).toBe("completed");
    expect(done?.result).toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND", message: "nothing here" },
    });
    expect(done?.failure).toBeUndefined();
  });

  it("re-runs policy at execution time", async () => {
    const { store, create, executor } = setup({ policyDenies: "add" });
    const task = await create("add", "mutation", { a: 1, b: 1 });
    await executor.submit(task.taskId);
    const done = await waitFor(store, task.taskId);
    expect(done?.result).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  });

  it("settles UNAUTHORIZED when the task context cannot be rebuilt", async () => {
    const store = new InMemoryTaskStore();
    const registry = createToolRegistry<typeof router, Ctx>({
      router,
      createContext: () => ({ userId: null }),
    });
    const runner = createTaskRunner<Ctx>({
      store,
      registry,
      createTaskContext: () => {
        throw new Error("user disabled");
      },
    });
    const task = await store.create({
      tool: "add",
      toolType: "mutation",
      input: { a: 1, b: 1 },
      principal: alice,
      ttlMs: 60_000,
    });
    await runner(task.taskId);
    const view = await store.get(task.taskId, principalKey(alice));
    expect(view?.result).toMatchObject({ ok: false, error: { code: "UNAUTHORIZED" } });
    expect(JSON.stringify(view)).not.toContain("user disabled");
  });

  it("hides tasks from other principals exactly like unknown ids", async () => {
    const { store, create } = setup();
    const task = await create("add", "mutation", { a: 1, b: 1 });
    expect(await store.get(task.taskId, principalKey(bob))).toBeUndefined();
    expect(await store.get("no-such-task", principalKey(bob))).toBeUndefined();
    expect(await store.cancel(task.taskId, principalKey(bob))).toBe(false);
    expect(await store.exists(task.taskId, principalKey(bob))).toBe(false);
    expect((await store.get(task.taskId, principalKey(alice)))?.status).toBe("working");
  });

  it("claims a task only once, ever (no automatic retries)", async () => {
    const { store, create } = setup();
    const task = await create("add", "mutation", { a: 1, b: 1 });
    const lease = { workerId: "w1", leaseMs: 1000 };
    expect(await store.claim(task.taskId, lease)).toBeDefined();
    expect(await store.claim(task.taskId, lease)).toBeUndefined();
    expect(await store.claim(task.taskId, { workerId: "w2", leaseMs: 1000 })).toBeUndefined();
  });

  it("never lets a late result overwrite a terminal state", async () => {
    const { store, create } = setup();
    const task = await create("slowQuery", "query", { key: "x" });
    const lease = { workerId: "w1", leaseMs: 1000 };
    await store.claim(task.taskId, lease);
    expect(await store.cancel(task.taskId, principalKey(alice))).toBe(true);
    const late = await store.settle(task.taskId, lease, {
      kind: "completed",
      result: { ok: true, data: 1, durationMs: 1 },
    });
    expect(late).toBe(false);
    expect((await store.get(task.taskId, principalKey(alice)))?.status).toBe("cancelled");
  });

  it("reports progress as statusMessage", async () => {
    const { store, create, executor } = setup();
    const task = await create("slowQuery", "query", { key: "progress" });
    await executor.submit(task.taskId);
    let message: string | undefined;
    for (let i = 0; i < 200 && message === undefined; i++) {
      message = (await store.get(task.taskId, principalKey(alice)))?.statusMessage;
      await new Promise((r) => setTimeout(r, 5));
    }
    expect(message).toBe("half way");
    await open("progress");
    expect((await waitFor(store, task.taskId))?.status).toBe("completed");
  });
});

describe("cancellation (D5)", () => {
  it("cancels a queued task immediately and never runs it", async () => {
    const { store, create, runner } = setup();
    const task = await create("add", "mutation", { a: 1, b: 1 });
    await store.cancel(task.taskId, principalKey(alice));
    expect((await store.get(task.taskId, principalKey(alice)))?.status).toBe("cancelled");
    await runner(task.taskId); // a late delivery must not run it
    expect((await store.get(task.taskId, principalKey(alice)))?.result).toBeUndefined();
  });

  it("cancels a running query immediately", async () => {
    const { store, create, executor } = setup();
    const task = await create("slowQuery", "query", { key: "q1" });
    await executor.submit(task.taskId);
    for (let i = 0; i < 200 && !gates.has("q1"); i++) await new Promise((r) => setTimeout(r, 5));
    await store.cancel(task.taskId, principalKey(alice));
    expect((await store.get(task.taskId, principalKey(alice)))?.status).toBe("cancelled");
    await open("q1");
    await executor.idle();
    expect((await store.get(task.taskId, principalKey(alice)))?.status).toBe("cancelled");
  });

  it("keeps a running mutation working until it ends, then records cancelled if it honoured the signal", async () => {
    const { store, create, executor } = setup();
    const task = await create("slowMutation", "mutation", { key: "m1", honour: true });
    await executor.submit(task.taskId);
    for (let i = 0; i < 200 && !gates.has("m1"); i++) await new Promise((r) => setTimeout(r, 5));
    await store.cancel(task.taskId, principalKey(alice));
    await new Promise((r) => setTimeout(r, 50));
    const during = await store.get(task.taskId, principalKey(alice));
    expect(during?.status).toBe("working");
    expect(during?.statusMessage).toBe("Cancellation requested");
    await open("m1");
    expect((await waitFor(store, task.taskId))?.status).toBe("cancelled");
  });

  it("records the actual outcome when a cancelled mutation finishes anyway", async () => {
    const { store, create, executor } = setup();
    const task = await create("slowMutation", "mutation", { key: "m2", honour: false });
    await executor.submit(task.taskId);
    for (let i = 0; i < 200 && !gates.has("m2"); i++) await new Promise((r) => setTimeout(r, 5));
    await store.cancel(task.taskId, principalKey(alice));
    await open("m2");
    const done = await waitFor(store, task.taskId);
    expect(done?.status).toBe("completed");
    expect(done?.result).toMatchObject({ ok: true, data: { wrote: "m2" } });
  });
});

describe("TTL, expiry and the reconciler", () => {
  it("rejects non-finite TTLs", async () => {
    const { store } = setup();
    await expect(
      store.create({
        tool: "add",
        toolType: "mutation",
        input: {},
        principal: alice,
        ttlMs: Number.POSITIVE_INFINITY,
      }),
    ).rejects.toThrow(RangeError);
  });

  it("expires tasks and deletes them", async () => {
    let now = 1_000_000;
    const { store, create } = setup({ now: () => now });
    const task = await create("add", "mutation", { a: 1, b: 1 });
    now += 60_001;
    expect(await store.get(task.taskId, principalKey(alice))).toBeUndefined();
    expect(store.size).toBe(0);
  });

  it("extends ttl on settle so the result stays readable", async () => {
    let now = 1_000_000;
    const store = new InMemoryTaskStore({ now: () => now, retentionMs: 10_000 });
    const task = await store.create({
      tool: "add",
      toolType: "mutation",
      input: {},
      principal: alice,
      ttlMs: 5_000,
    });
    const lease = { workerId: "w", leaseMs: 60_000 };
    await store.claim(task.taskId, lease);
    now += 4_000;
    await store.settle(task.taskId, lease, {
      kind: "completed",
      result: { ok: true, data: 1, durationMs: 1 },
    });
    now += 9_000; // past the original ttl, inside retention
    const view = await store.get(task.taskId, principalKey(alice));
    expect(view?.status).toBe("completed");
    expect(view?.ttlMs).toBe(14_000);
  });

  it("re-submits tasks never claimed (crash between create and submit)", async () => {
    let now = 1_000_000;
    const store = new InMemoryTaskStore({ now: () => now });
    const submitted: string[] = [];
    const reconciler = startTaskReconciler({
      store,
      executor: { submit: async (id) => void submitted.push(id) },
      unclaimedAfterMs: 1_000,
      intervalMs: 60_000,
    });
    try {
      const task = await store.create({
        tool: "add",
        toolType: "mutation",
        input: {},
        principal: alice,
        ttlMs: 60_000,
      });
      expect((await reconciler.runOnce()).resubmitted).toBe(0);
      now += 1_500;
      expect((await reconciler.runOnce()).resubmitted).toBe(1);
      expect(submitted).toEqual([task.taskId]);
      // Not re-submitted again until another timeout passes.
      expect((await reconciler.runOnce()).resubmitted).toBe(0);
    } finally {
      reconciler.stop();
    }
  });

  it("settles tasks whose worker lease expired as failed, interrupted; the dead worker cannot settle later", async () => {
    let now = 1_000_000;
    const store = new InMemoryTaskStore({ now: () => now });
    const task = await store.create({
      tool: "add",
      toolType: "mutation",
      input: {},
      principal: alice,
      ttlMs: 60_000,
    });
    const lease = { workerId: "dead", leaseMs: 1_000 };
    await store.claim(task.taskId, lease);
    now += 1_001;
    const result = await store.reconcile({ unclaimedAfterMs: 1_000 });
    expect(result.interrupted).toEqual([task.taskId]);
    const view = await store.get(task.taskId, principalKey(alice));
    expect(view).toMatchObject({
      status: "failed",
      failure: INTERRUPTED_FAILURE,
      statusMessage: "Task interrupted",
    });
    expect(await store.settle(task.taskId, lease, { kind: "cancelled" })).toBe(false);
    expect(await store.heartbeat(task.taskId, lease)).toBe("lost");
  });
});

describe("registry additions for tasks", () => {
  it("resolve is policy-aware and hides denied tools like unknown ones", async () => {
    const registry = createToolRegistry<typeof router, Ctx>({
      router,
      createContext: () => ({ userId: null }),
      policy: (ctx, tool) => tool.name !== "add" || ctx.userId === "alice",
    });
    expect((await registry.resolve("add", { userId: "alice" }))?.task).toBe("optional");
    expect(await registry.resolve("add", { userId: "bob" })).toBeUndefined();
    expect(await registry.resolve("nope", { userId: "alice" })).toBeUndefined();
    expect(registry.definitions().find((d) => d.name === "slowQuery")?.task).toBe("required");
  });

  it("rejects an invalid meta.mcp.task value at creation", () => {
    const bad = t.router({
      x: t.procedure.meta({ mcp: { expose: true, task: "always" as never } }).query(() => 1),
    });
    expect(() =>
      createToolRegistry({ router: bad, createContext: () => ({ userId: null }) }),
    ).toThrow(/Invalid meta.mcp.task/);
  });

  it("awaitProcedure waits past an abort and reports the real outcome", async () => {
    const registry = createToolRegistry<typeof router, Ctx>({
      router,
      createContext: () => ({ userId: null }),
    });
    const controller = new AbortController();
    const call = registry.call(
      "slowMutation",
      { key: "await1", honour: false },
      { userId: "alice" },
      { signal: controller.signal, awaitProcedure: true },
    );
    for (let i = 0; i < 200 && !gates.has("await1"); i++)
      await new Promise((r) => setTimeout(r, 5));
    controller.abort();
    await open("await1");
    expect(await call).toMatchObject({ ok: true, data: { wrote: "await1" } });

    // Without it, the abort race still answers CANCELLED immediately.
    const raced = new AbortController();
    const early = registry.call(
      "slowMutation",
      { key: "await2", honour: false },
      { userId: "alice" },
      { signal: raced.signal },
    );
    for (let i = 0; i < 200 && !gates.has("await2"); i++)
      await new Promise((r) => setTimeout(r, 5));
    raced.abort();
    expect(await early).toMatchObject({ ok: false, error: { code: "CANCELLED" } });
    await open("await2");
  });
});

// Run 6: option and value checks from reports/run-5/CODE_REVIEW.md.
describe("runner and store options that cannot work", () => {
  // N3: a NaN lease made the heartbeat fire every millisecond and the stored
  // lease never expire; a heartbeat as long as the lease let it lapse between
  // beats, so live tasks were interrupted.
  it("createTaskRunner refuses leases and heartbeats that cannot work", () => {
    const { store, registry } = setup();
    const runner = (leaseMs?: number, heartbeatMs?: number) =>
      createTaskRunner<Ctx>({
        store,
        registry,
        createTaskContext: (p) => ({ userId: p.id }),
        ...(leaseMs !== undefined ? { leaseMs } : {}),
        ...(heartbeatMs !== undefined ? { heartbeatMs } : {}),
      });
    for (const leaseMs of [Number.NaN, 0, -1, Number.POSITIVE_INFINITY, 2 ** 31]) {
      expect(() => runner(leaseMs), `leaseMs ${leaseMs}`).toThrow(/leaseMs must be/);
    }
    for (const heartbeatMs of [Number.NaN, 0, -5, 1000, 1500, Number.POSITIVE_INFINITY]) {
      expect(() => runner(1000, heartbeatMs), `heartbeatMs ${heartbeatMs}`).toThrow(
        /heartbeatMs must be/,
      );
    }
    // The default beat, a third of the lease and at least 10 ms, must fit as well.
    expect(() => runner(10)).toThrow(RangeError);
    expect(() => runner()).not.toThrow();
    expect(() => runner(30)).not.toThrow();
    expect(() => runner(1000, 999)).not.toThrow();
  });

  // N6: with Infinity, finished tasks carried ttlMs Infinity (null on the
  // wire); with NaN they never expired.
  it("InMemoryTaskStore refuses a retentionMs it cannot apply", () => {
    for (const retentionMs of [Number.POSITIVE_INFINITY, Number.NaN, -1, 1e300]) {
      expect(() => new InMemoryTaskStore({ retentionMs }), String(retentionMs)).toThrow(
        /retentionMs must be/,
      );
    }
    expect(() => new InMemoryTaskStore({ retentionMs: 0 })).not.toThrow();
  });

  // N9, in memory: structuredClone refuses a function or a symbol, so settle
  // threw and the finished task ended "Task interrupted" when its lease lapsed.
  it("InMemoryTaskStore keeps a fixed tool error for a result it cannot copy", async () => {
    const store = new InMemoryTaskStore();
    const lease = { workerId: "w", leaseMs: 1000 };
    for (const data of [() => 1, Symbol("s"), { nested: () => 1 }]) {
      const task = await store.create({
        tool: "add",
        toolType: "mutation",
        input: {},
        principal: alice,
        ttlMs: 60_000,
      });
      await store.claim(task.taskId, lease);
      const result = { ok: true as const, data, durationMs: 2 };
      expect(await store.settle(task.taskId, lease, { kind: "completed", result })).toBe(true);
      expect(await store.get(task.taskId, principalKey(alice))).toMatchObject({
        status: "completed",
        statusMessage: "Completed with a tool error",
        result: {
          ok: false,
          error: { code: "INTERNAL", message: "The tool result could not be serialized." },
          durationMs: 2,
        },
      });
    }
  });
});
