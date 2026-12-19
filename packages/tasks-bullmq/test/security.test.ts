/**
 * Security negative tests for RedisTaskStore (run 2, task 6;
 * reports/run-2/SECURITY_REVIEW.md): tenant isolation, key injection, and
 * no task data outliving its TTL. Real Redis; skipped when unreachable.
 */

import { afterAll, describe, expect, it } from "vitest";
import { principalKey, type TaskPrincipal } from "@trpc-mcp/core";
import { RedisTaskStore } from "../src/redis-store.js";
import { connect, redisAvailable } from "./redis.js";

const up = await redisAvailable();
const redis = up ? connect() : undefined;
const prefix = `sec:${globalThis.crypto.randomUUID()}:`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lease = (workerId = "w1", leaseMs = 5_000) => ({ workerId, leaseMs });

afterAll(async () => {
  if (redis === undefined) return;
  const keys = await redis.keys(`${prefix}*`);
  if (keys.length > 0) await redis.del(...keys);
  redis.disconnect();
});

const owner: TaskPrincipal = { id: "alice", tenantId: "t1" };
const store = (retentionMs?: number) =>
  new RedisTaskStore({
    redis: redis as NonNullable<typeof redis>,
    prefix,
    ...(retentionMs !== undefined ? { retentionMs } : {}),
  });
const create = (s: RedisTaskStore, ttlMs = 60_000, toolType: "query" | "mutation" = "mutation") =>
  s.create({ tool: "report", toolType, input: { secret: "s3cr3t" }, principal: owner, ttlMs });
const key = (taskId: string) => `${prefix}task:${taskId}`;

describe.skipIf(!up)("RedisTaskStore security", () => {
  it("the same user id in another tenant cannot read, check or cancel the task", async () => {
    const s = store();
    const task = await create(s);
    const twin = principalKey({ id: "alice", tenantId: "t2" });
    expect(await s.get(task.taskId, twin)).toBeUndefined();
    expect(await s.exists(task.taskId, twin)).toBe(false);
    expect(await s.cancel(task.taskId, twin)).toBe(false);
    expect((await s.get(task.taskId, principalKey(owner)))?.status).toBe("working");
  });

  it("task ids that are not plain ids never reach a Redis key", async () => {
    const s = store();
    const task = await create(s);
    const ownerKey = principalKey(owner);
    for (const id of [
      "*",
      `${task.taskId}*`,
      "a:b",
      "../task",
      "",
      "x".repeat(129),
      `${task.taskId} `,
    ]) {
      expect(await s.get(id, ownerKey)).toBeUndefined();
      expect(await s.cancel(id, ownerKey)).toBe(false);
      expect(await s.claim(id, lease())).toBeUndefined();
      expect(await s.heartbeat(id, lease())).toBe("lost");
      expect(await s.settle(id, lease(), { kind: "cancelled" })).toBe(false);
    }
    expect((await s.get(task.taskId, ownerKey))?.status).toBe("working");
  });

  it("the stored input never outlives the TTL: the key expires natively", async () => {
    const s = store();
    const task = await create(s, 300);
    const pttl = await redis?.pttl(key(task.taskId));
    expect(pttl).toBeGreaterThan(0);
    expect(pttl).toBeLessThanOrEqual(300);
    await sleep(450);
    // Gone from Redis itself, not just hidden by the store.
    expect(await redis?.exists(key(task.taskId))).toBe(0);
  });

  it("input is deleted as soon as the task ends, however it ends", async () => {
    const s = store(1_000);
    const cancelled = await create(s);
    await s.cancel(cancelled.taskId, principalKey(owner));

    const completed = await create(s);
    await s.claim(completed.taskId, lease());
    await s.settle(completed.taskId, lease(), {
      kind: "completed",
      result: { ok: true, data: 1, durationMs: 1 },
    });

    const interrupted = await create(s);
    await s.claim(interrupted.taskId, lease("dying", 50));
    await sleep(100);
    await s.reconcile({ unclaimedAfterMs: 60_000 });

    for (const task of [cancelled, completed, interrupted]) {
      expect(await redis?.hget(key(task.taskId), "input")).toBeNull();
      expect(await redis?.hget(key(task.taskId), "status")).not.toBe("working");
      // Results stay for the retention window only.
      const pttl = await redis?.pttl(key(task.taskId));
      expect(pttl).toBeGreaterThan(0);
      expect(pttl).toBeLessThanOrEqual(60_000);
    }
  });

  it("a view never carries the input, the principal or the owner key", async () => {
    const s = store();
    const task = await create(s);
    const view = await s.get(task.taskId, principalKey(owner));
    const text = JSON.stringify(view);
    expect(text).not.toContain("s3cr3t");
    expect(text).not.toContain("alice");
    expect(text).not.toContain("t1");
  });
});
