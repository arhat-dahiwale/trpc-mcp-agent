/**
 * Run 3 (reports/run-2/SECURITY_REVIEW.md S6): the per-principal task quota,
 * checked atomically in Redis, and the reconcile pass in bounded ZSCAN
 * batches, tested with thousands of tasks. Real Redis; skipped when it is
 * unreachable.
 */

import { createHash } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { principalKey, TaskQuotaExceededError, type TaskPrincipal } from "@trpc-mcp/core";
import { RedisTaskStore, type RedisLike } from "../src/redis-store.js";
import { connect, deleteMatching, redisAvailable } from "./redis.js";

const up = await redisAvailable();
const redis = up ? connect() : undefined;
const prefix = `quota:${globalThis.crypto.randomUUID()}:`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lease = (workerId = "w1", leaseMs = 60_000) => ({ workerId, leaseMs });

afterAll(async () => {
  if (redis === undefined) return;
  await deleteMatching(redis, `${prefix}*`);
  redis.disconnect();
});

const alice: TaskPrincipal = { id: "alice", tenantId: "t1" };
const store = (options: { maxActive?: number; batch?: number; redis?: RedisLike } = {}) =>
  new RedisTaskStore({
    redis: options.redis ?? (redis as NonNullable<typeof redis>),
    prefix,
    ...(options.maxActive !== undefined ? { maxActiveTasksPerPrincipal: options.maxActive } : {}),
    ...(options.batch !== undefined ? { reconcileBatchSize: options.batch } : {}),
  });
const create = (s: RedisTaskStore, principal = alice, ttlMs = 60_000) =>
  s.create({ tool: "report", toolType: "mutation", input: { a: 1 }, principal, ttlMs });
const indexKey = (principal: TaskPrincipal) =>
  `${prefix}owner:${createHash("sha1").update(principalKey(principal)).digest("hex")}`;

describe.skipIf(!up)("RedisTaskStore task quota", () => {
  it("allows the default of 10 working tasks per principal and refuses the 11th", async () => {
    const s = store();
    const p = { id: "default-user" };
    for (let i = 0; i < 10; i++) await create(s, p);
    const error = await create(s, p).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TaskQuotaExceededError);
    expect(error).toMatchObject({ limit: 10 });
    expect((error as Error).message).toContain("at most 10 active tasks per caller");
    expect(await redis?.zcard(indexKey(p))).toBe(10);
  });

  it("holds under concurrent creates (the check runs inside the CREATE script)", async () => {
    const s = store({ maxActive: 5 });
    const p = { id: "racer" };
    const results = await Promise.allSettled(Array.from({ length: 30 }, () => create(s, p)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    for (const r of results) {
      if (r.status === "rejected") expect(r.reason).toBeInstanceOf(TaskQuotaExceededError);
    }
  });

  it("counts per principal: other users and the same id in another tenant are not affected", async () => {
    const s = store({ maxActive: 1 });
    await create(s, alice);
    await expect(create(s, alice)).rejects.toBeInstanceOf(TaskQuotaExceededError);
    await expect(create(s, { id: "bob", tenantId: "t1" })).resolves.toBeDefined();
    await expect(create(s, { id: "alice", tenantId: "t2" })).resolves.toBeDefined();
  });

  it("frees a slot when a task is settled, cancelled or interrupted", async () => {
    const s = store({ maxActive: 3 });
    const p = { id: "freer" };
    const done = await create(s, p);
    const cancelled = await create(s, p);
    const lost = await create(s, p);
    await expect(create(s, p)).rejects.toBeInstanceOf(TaskQuotaExceededError);

    await s.claim(done.taskId, lease());
    await s.settle(done.taskId, lease(), {
      kind: "completed",
      result: { ok: true, data: 1, durationMs: 1 },
    });
    const replacement1 = await create(s, p);

    await s.cancel(cancelled.taskId, principalKey(p));
    const replacement2 = await create(s, p);

    await s.claim(lost.taskId, lease("dying", 50));
    await sleep(100);
    expect((await s.reconcile({ unclaimedAfterMs: 60_000 })).interrupted).toContain(lost.taskId);
    const replacement3 = await create(s, p);
    await expect(create(s, p)).rejects.toBeInstanceOf(TaskQuotaExceededError);
    // The index holds exactly the working tasks.
    expect(new Set(await redis?.zrange(indexKey(p), "0", "-1"))).toEqual(
      new Set([replacement1.taskId, replacement2.taskId, replacement3.taskId]),
    );
  });

  it("stops counting tasks whose TTL passed, and the index expires with them", async () => {
    const s = store({ maxActive: 2 });
    const p = { id: "short-lived" };
    await create(s, p, 300);
    await create(s, p, 300);
    await expect(create(s, p)).rejects.toBeInstanceOf(TaskQuotaExceededError);
    const pttl = await redis?.pttl(indexKey(p));
    expect(pttl).toBeGreaterThan(0);
    expect(pttl).toBeLessThanOrEqual(300);
    await sleep(400);
    // Nothing left behind for an idle principal.
    expect(await redis?.exists(indexKey(p))).toBe(0);
    await expect(create(s, p)).resolves.toBeDefined();
  });

  it("can be turned off with Infinity and refuses invalid settings", async () => {
    const s = store({ maxActive: Infinity });
    const p = { id: "unlimited" };
    for (let i = 0; i < 25; i++) await create(s, p);
    expect(await redis?.zcard(indexKey(p))).toBe(25);
    for (const bad of [0, -3, 2.5, Number.NaN]) {
      expect(() => store({ maxActive: bad })).toThrow(RangeError);
      expect(() => store({ batch: bad })).toThrow(RangeError);
    }
  });
});

describe.skipIf(!up)("RedisTaskStore reconcile in bounded batches", () => {
  it("walks 3,000 working tasks in ZSCAN batches of about 100, with correct results", async () => {
    const batchPrefix = `${prefix}many:`;
    const scanned: number[] = [];
    // Records what each reconcile script returned; everything else passes through.
    const recording: RedisLike = {
      hgetall: (key) => (redis as NonNullable<typeof redis>).hgetall(key),
      async eval(script, numKeys, ...args) {
        const reply = await (redis as NonNullable<typeof redis>).eval(script, numKeys, ...args);
        if (script.includes("'ZSCAN'")) scanned.push(Number((reply as unknown[])[4]));
        return reply;
      },
    };
    const s = new RedisTaskStore({
      redis: recording,
      prefix: batchPrefix,
      reconcileBatchSize: 100,
    });
    const principals = Array.from({ length: 300 }, (_, i) => ({ id: `user-${i}` }));

    // 300 principals x 10 tasks (exactly the default quota each):
    //  0-49   500 tasks with a 300 ms TTL   -> expire       -> "expired"
    //  50-69  200 tasks claimed, 50 ms lease -> lease lapses -> "interrupted"
    //  70-299 2,300 tasks never claimed                     -> "unclaimed"
    const all: Array<{ taskId: string; group: "expire" | "lease" | "wait" }> = [];
    for (let start = 0; start < principals.length; start += 30) {
      const created = await Promise.all(
        principals.slice(start, start + 30).flatMap((p, offset) => {
          const index = start + offset;
          const group = index < 50 ? "expire" : index < 70 ? "lease" : "wait";
          return Array.from({ length: 10 }, async () => ({
            taskId: (await create(s, p, group === "expire" ? 300 : 60_000)).taskId,
            group,
          }));
        }),
      );
      all.push(...(created as typeof all));
    }
    expect(all).toHaveLength(3_000);
    await Promise.all(
      all
        .filter((t) => t.group === "lease")
        .map((t) => s.claim(t.taskId, { workerId: "dying", leaseMs: 50 })),
    );
    await sleep(450);

    const result = await s.reconcile({ unclaimedAfterMs: 0 });

    expect(result.expired).toBe(500);
    expect(new Set(result.interrupted)).toEqual(
      new Set(all.filter((t) => t.group === "lease").map((t) => t.taskId)),
    );
    expect(result.unclaimed).toHaveLength(2_300);
    expect(new Set(result.unclaimed)).toEqual(
      new Set(all.filter((t) => t.group === "wait").map((t) => t.taskId)),
    );
    // Bounded work per script: many short scripts, none near the whole set.
    expect(scanned.length).toBeGreaterThanOrEqual(25);
    // COUNT is a hint: a batch can exceed it a little (bucket chains, rehashing).
    expect(Math.max(...scanned)).toBeLessThanOrEqual(250);
    expect(scanned.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(3_000);
    // Expired and interrupted ids left the working set; waiting ones stayed.
    expect(await redis?.zcard(`${batchPrefix}working`)).toBe(2_300);
  }, 60_000);

  it("an empty working set is one script call", async () => {
    let calls = 0;
    const counting: RedisLike = {
      hgetall: (key) => (redis as NonNullable<typeof redis>).hgetall(key),
      eval: (script, numKeys, ...args) => {
        calls += 1;
        return (redis as NonNullable<typeof redis>).eval(script, numKeys, ...args);
      },
    };
    const s = new RedisTaskStore({ redis: counting, prefix: `${prefix}empty:` });
    expect(await s.reconcile({ unclaimedAfterMs: 0 })).toEqual({
      unclaimed: [],
      interrupted: [],
      expired: 0,
    });
    expect(calls).toBe(1);
  });
});
