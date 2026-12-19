/**
 * RedisTaskStore against a real Redis (docker run -p 6399:6379 redis:8-alpine).
 * Reported as skipped when Redis is unreachable.
 */

import { afterAll, describe, expect, it } from "vitest";
import { INTERRUPTED_FAILURE, principalKey, type TaskPrincipal } from "@trpc-mcp/core";
import { RedisTaskStore } from "../src/redis-store.js";
import { connect, redisAvailable } from "./redis.js";

const up = await redisAvailable();
const redis = up ? connect() : undefined;
const prefix = `test:${globalThis.crypto.randomUUID()}:`;

afterAll(async () => {
  if (redis === undefined) return;
  const keys = await redis.keys(`${prefix}*`);
  if (keys.length > 0) await redis.del(...keys);
  redis.disconnect();
});

const alice: TaskPrincipal = { id: "alice", tenantId: "org1", claims: { role: "admin" } };
const bob: TaskPrincipal = { id: "bob", tenantId: "org1" };
const lease = (workerId = "w1", leaseMs = 5_000) => ({ workerId, leaseMs });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function store(retentionMs?: number) {
  return new RedisTaskStore({
    redis: redis as NonNullable<typeof redis>,
    prefix,
    ...(retentionMs !== undefined ? { retentionMs } : {}),
  });
}
const create = (s: RedisTaskStore, toolType: "query" | "mutation" = "mutation", ttlMs = 60_000) =>
  s.create({
    tool: "report",
    toolType,
    input: { a: 1 },
    principal: alice,
    ttlMs,
    pollIntervalMs: 50,
  });

describe.skipIf(!up)("RedisTaskStore", () => {
  it("creates durably and enforces ownership", async () => {
    const s = store();
    const view = await create(s);
    expect(view).toMatchObject({
      status: "working",
      tool: "report",
      ttlMs: 60_000,
      pollIntervalMs: 50,
    });
    expect(await s.get(view.taskId, principalKey(alice))).toMatchObject({ taskId: view.taskId });
    expect(await s.get(view.taskId, principalKey(bob))).toBeUndefined();
    expect(await s.get("no-such-task", principalKey(alice))).toBeUndefined();
    expect(await s.get("bad id with spaces", principalKey(alice))).toBeUndefined();
    expect(await s.exists(view.taskId, principalKey(bob))).toBe(false);
    expect(await s.cancel(view.taskId, principalKey(bob))).toBe(false);
  });

  it("claims once, returns the stored input and principal, and settles with compare-and-set", async () => {
    const s = store();
    const view = await create(s);
    const claimed = await s.claim(view.taskId, lease());
    expect(claimed).toEqual({
      taskId: view.taskId,
      tool: "report",
      toolType: "mutation",
      input: { a: 1 },
      principal: alice,
    });
    expect(await s.claim(view.taskId, lease("w2"))).toBeUndefined();
    expect(await s.claim(view.taskId, lease())).toBeUndefined();
    expect(await s.settle(view.taskId, lease("w2"), { kind: "cancelled" })).toBe(false);
    const result = { ok: true as const, data: { done: 1 }, durationMs: 3 };
    expect(await s.settle(view.taskId, lease(), { kind: "completed", result })).toBe(true);
    expect(await s.settle(view.taskId, lease(), { kind: "cancelled" })).toBe(false);
    expect(await s.get(view.taskId, principalKey(alice))).toMatchObject({
      status: "completed",
      result,
      statusMessage: "Completed",
    });
  });

  it("heartbeat extends the lease, carries progress, and reports cancel and loss", async () => {
    const s = store();
    const view = await create(s);
    await s.claim(view.taskId, lease());
    expect(await s.heartbeat(view.taskId, lease(), { statusMessage: "3/10" })).toBe("ok");
    expect((await s.get(view.taskId, principalKey(alice)))?.statusMessage).toBe("3/10");
    expect(await s.heartbeat(view.taskId, lease("intruder"))).toBe("lost");
    await s.cancel(view.taskId, principalKey(alice));
    expect(await s.heartbeat(view.taskId, lease())).toBe("cancel-requested");
  });

  it("follows D5: queued and running queries cancel now, running mutations wait", async () => {
    const s = store();
    const queued = await create(s);
    expect(await s.cancel(queued.taskId, principalKey(alice))).toBe(true);
    expect((await s.get(queued.taskId, principalKey(alice)))?.status).toBe("cancelled");
    expect(await s.claim(queued.taskId, lease())).toBeUndefined();

    const query = await create(s, "query");
    await s.claim(query.taskId, lease());
    await s.cancel(query.taskId, principalKey(alice));
    expect((await s.get(query.taskId, principalKey(alice)))?.status).toBe("cancelled");

    const mutation = await create(s, "mutation");
    await s.claim(mutation.taskId, lease());
    await s.cancel(mutation.taskId, principalKey(alice));
    expect(await s.get(mutation.taskId, principalKey(alice))).toMatchObject({
      status: "working",
      statusMessage: "Cancellation requested",
    });
    expect(await s.settle(mutation.taskId, lease(), { kind: "cancelled" })).toBe(true);
    expect((await s.get(mutation.taskId, principalKey(alice)))?.status).toBe("cancelled");
    // Idempotent on terminal tasks.
    expect(await s.cancel(mutation.taskId, principalKey(alice))).toBe(true);
  });

  it("reconcile re-submits never-claimed tasks and interrupts expired leases", async () => {
    const s = store();
    const unclaimed = await create(s);
    const running = await create(s);
    await s.claim(running.taskId, lease("dying", 100));
    await sleep(150);
    const result = await s.reconcile({ unclaimedAfterMs: 100 });
    expect(result.unclaimed).toContain(unclaimed.taskId);
    expect(result.interrupted).toContain(running.taskId);
    expect(await s.get(running.taskId, principalKey(alice))).toMatchObject({
      status: "failed",
      failure: INTERRUPTED_FAILURE,
      statusMessage: "Task interrupted",
    });
    // The dead worker cannot write any more.
    expect(await s.settle(running.taskId, lease("dying", 100), { kind: "cancelled" })).toBe(false);
    expect(await s.heartbeat(running.taskId, lease("dying", 100))).toBe("lost");
    // Not re-submitted again before another timeout.
    expect((await s.reconcile({ unclaimedAfterMs: 100 })).unclaimed).not.toContain(
      unclaimed.taskId,
    );
  });

  it("expires tasks natively and keeps finished results for the retention window", async () => {
    const s = store(1_500);
    const short = await create(s, "mutation", 300);
    await sleep(400);
    expect(await s.get(short.taskId, principalKey(alice))).toBeUndefined();

    const kept = await create(s, "mutation", 300);
    await s.claim(kept.taskId, lease());
    await s.settle(kept.taskId, lease(), {
      kind: "completed",
      result: { ok: true, data: 1, durationMs: 1 },
    });
    await sleep(400);
    const view = await s.get(kept.taskId, principalKey(alice));
    expect(view?.status).toBe("completed");
    expect(view?.ttlMs).toBeGreaterThanOrEqual(1_500);
    // Input is deleted once terminal.
    expect(await redis?.hget(`${prefix}task:${kept.taskId}`, "input")).toBeNull();
  });
});
