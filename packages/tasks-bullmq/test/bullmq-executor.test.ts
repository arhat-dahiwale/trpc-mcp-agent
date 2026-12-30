/**
 * Run 6 (reports/run-5/CODE_REVIEW.md N1): a BullMQ job that fails before its
 * task is claimed must not leave the task `working` until its TTL. BullMQ
 * ignores `add` while a job with the same id exists in any state, and failed
 * jobs are kept, so the reconciler's re-submission of the unclaimed task did
 * nothing. Real Redis and real BullMQ workers; skipped when Redis is
 * unreachable.
 */

import { afterAll, afterEach, describe, expect, it } from "vitest";
import { initTRPC } from "@trpc/server";
import { Queue, Worker, type WorkerOptions } from "bullmq";
import { z } from "zod";
import {
  createTaskRunner,
  createToolRegistry,
  INTERRUPTED_FAILURE,
  principalKey,
  startTaskReconciler,
  type McpMeta,
  type McpToolContext,
  type TaskPrincipal,
  type TaskStore,
} from "@trpc-mcp/core";
import { BullMqTaskExecutor } from "../src/bullmq-executor.js";
import { RedisTaskStore } from "../src/redis-store.js";
import { connect, deleteMatching, redisAvailable } from "./redis.js";

const up = await redisAvailable();
const runId = globalThis.crypto.randomUUID().slice(0, 8);
const storePrefix = `executor:${runId}:`;
const bullPrefix = `executor-${runId}`;
const redis = up ? connect() : undefined;
const cleanups: Array<() => Promise<unknown>> = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup().catch(() => undefined);
});

afterAll(async () => {
  if (redis === undefined) return;
  await deleteMatching(redis, `${storePrefix}*`);
  await deleteMatching(redis, `${bullPrefix}:*`);
  redis.disconnect();
});

interface Ctx {
  user: string;
  mcp?: McpToolContext;
}

const t = initTRPC.context<Ctx>().meta<McpMeta>().create();
/** How often each order was charged: the no-automatic-retry rule is about this count. */
const charges = new Map<string, number>();
const router = t.router({
  charge: t.procedure
    .meta({ mcp: { expose: true, task: "required" } })
    .input(z.object({ order: z.string() }))
    .mutation(({ input, ctx }) => {
      charges.set(input.order, (charges.get(input.order) ?? 0) + 1);
      return { charged: input.order, by: ctx.user };
    }),
});
const registry = createToolRegistry<typeof router, Ctx>({
  router,
  createContext: () => ({ user: "nobody" }),
});
const alice: TaskPrincipal = { id: "alice" };

let queues = 0;
/** A store, an executor and a queue handle of their own, closed after the test. */
function scope() {
  const connection = connect();
  const queueName = `queue-${++queues}`;
  const store = new RedisTaskStore({ redis: connection, prefix: `${storePrefix}${queueName}:` });
  const executor = new BullMqTaskExecutor({ connection, queueName, prefix: bullPrefix });
  const queue = new Queue(queueName, { connection, prefix: bullPrefix });
  cleanups.push(async () => {
    await executor.stop();
    await queue.close();
    connection.disconnect();
  });
  return { queueName, store, executor, state: (taskId: string) => queue.getJobState(taskId) };
}

/** A plain BullMQ worker on the test queue, standing in for another process. */
function worker(
  queueName: string,
  processor: () => Promise<unknown>,
  options: Partial<WorkerOptions> = {},
): Worker {
  const connection = connect();
  const w = new Worker(queueName, processor, { connection, prefix: bullPrefix, ...options });
  w.on("error", () => undefined);
  cleanups.push(async () => {
    await w.close(true);
    connection.disconnect();
  });
  return w;
}

const runnerFor = (store: TaskStore) =>
  createTaskRunner<Ctx>({
    store,
    registry,
    createTaskContext: (principal) => ({ user: principal.id }),
    leaseMs: 2_000,
  });

const create = (store: TaskStore, order: string) =>
  store.create({
    tool: "charge",
    toolType: "mutation",
    input: { order },
    principal: alice,
    ttlMs: 60_000,
  });
const view = (store: TaskStore, taskId: string) => store.get(taskId, principalKey(alice));

async function until<T>(read: () => Promise<T>, ok: (value: T) => boolean, ms = 10_000) {
  const deadline = Date.now() + ms;
  let value = await read();
  while (!ok(value) && Date.now() < deadline) {
    await sleep(50);
    value = await read();
  }
  return value;
}

/** One reconcile pass that re-submits every unclaimed task, as the timer would. */
async function reconcileOnce(store: TaskStore, executor: BullMqTaskExecutor) {
  const reconciler = startTaskReconciler({
    store,
    executor,
    unclaimedAfterMs: 0,
    intervalMs: 3_600_000,
  });
  try {
    return await reconciler.runOnce();
  } finally {
    reconciler.stop();
  }
}

describe.skipIf(!up)("BullMqTaskExecutor: a job that fails before its task is claimed", () => {
  it("a rejected claim fails the job; the reconciler's re-submission then runs the task once", async () => {
    const s = scope();
    let failures = 1;
    // The claim rejects once, as a script refused under `maxmemory` with `noeviction` would.
    const flaky: TaskStore = {
      create: (params) => s.store.create(params),
      get: (taskId, ownerKey) => s.store.get(taskId, ownerKey),
      exists: (taskId, ownerKey) => s.store.exists(taskId, ownerKey),
      cancel: (taskId, ownerKey) => s.store.cancel(taskId, ownerKey),
      claim: async (taskId, lease) => {
        if (failures > 0) {
          failures -= 1;
          throw new Error("OOM command not allowed when used memory > 'maxmemory'.");
        }
        return s.store.claim(taskId, lease);
      },
      heartbeat: (taskId, lease, patch) => s.store.heartbeat(taskId, lease, patch),
      settle: (taskId, lease, outcome) => s.store.settle(taskId, lease, outcome),
      reconcile: (opts) => s.store.reconcile(opts),
    };
    await s.executor.start(runnerFor(flaky));
    const task = await create(flaky, "A");
    await s.executor.submit(task.taskId);
    expect(
      await until(
        () => s.state(task.taskId),
        (state) => state === "failed",
      ),
    ).toBe("failed");
    expect((await view(flaky, task.taskId))?.status).toBe("working");

    expect(await reconcileOnce(flaky, s.executor)).toMatchObject({ resubmitted: 1 });
    const settled = await until(
      () => view(flaky, task.taskId),
      (v) => v?.status !== "working",
    );
    expect(settled).toMatchObject({
      status: "completed",
      result: { ok: true, data: { charged: "A", by: "alice" } },
    });
    expect(charges.get("A")).toBe(1);
  });

  it("a worker that dies between BullMQ activating the job and the claim: the task still runs once", async () => {
    const s = scope();
    const task = await create(s.store, "B");
    await s.executor.submit(task.taskId);

    // The job becomes active in a worker that never reaches the runner. A forced
    // close stops its lock renewal, as the death of its process would.
    const dying = worker(s.queueName, () => new Promise<never>(() => undefined), {
      lockDuration: 300,
      skipStalledCheck: true,
    });
    expect(
      await until(
        () => s.state(task.taskId),
        (state) => state === "active",
      ),
    ).toBe("active");
    await dying.close(true);

    // BullMQ's stall check, with the executor's `maxStalledCount: 0`, gives the job a
    // deferred failure; the next worker to fetch it fails it without running it.
    const checker = worker(s.queueName, async () => undefined, {
      autorun: false,
      maxStalledCount: 0,
      stalledInterval: 100,
    });
    await checker.startStalledCheckTimer();
    expect(
      await until(
        () => s.state(task.taskId),
        (state) => state === "waiting",
      ),
    ).toBe("waiting");
    await checker.close();

    await s.executor.start(runnerFor(s.store));
    expect(
      await until(
        () => s.state(task.taskId),
        (state) => state === "failed",
      ),
    ).toBe("failed");
    expect((await view(s.store, task.taskId))?.status).toBe("working");
    expect(charges.get("B")).toBeUndefined();

    expect(await reconcileOnce(s.store, s.executor)).toMatchObject({ resubmitted: 1 });
    const settled = await until(
      () => view(s.store, task.taskId),
      (v) => v?.status !== "working",
    );
    expect(settled).toMatchObject({
      status: "completed",
      result: { ok: true, data: { charged: "B", by: "alice" } },
    });
    expect(charges.get("B")).toBe(1);
  });

  it("keeps the no-automatic-retry rule: a task claimed before its job failed never runs again", async () => {
    const s = scope();
    const task = await create(s.store, "C");
    // A worker claimed the task and died before its procedure ran; its job then failed.
    expect(await s.store.claim(task.taskId, { workerId: "dead", leaseMs: 200 })).toBeDefined();
    await s.executor.submit(task.taskId);
    const crashing = worker(s.queueName, async () => {
      throw new Error("worker died");
    });
    expect(
      await until(
        () => s.state(task.taskId),
        (state) => state === "failed",
      ),
    ).toBe("failed");
    await crashing.close();

    await s.executor.start(runnerFor(s.store));
    // Submitted again by hand: the failed job makes way, and the store refuses a second claim.
    await s.executor.submit(task.taskId);
    expect(
      await until(
        () => s.state(task.taskId),
        (state) => state === "unknown",
      ),
    ).toBe("unknown");
    await sleep(250);
    expect(await reconcileOnce(s.store, s.executor)).toMatchObject({
      resubmitted: 0,
      interrupted: 1,
    });
    expect(await view(s.store, task.taskId)).toMatchObject({
      status: "failed",
      failure: INTERRUPTED_FAILURE,
    });
    expect(charges.get("C")).toBeUndefined();
  });
});
