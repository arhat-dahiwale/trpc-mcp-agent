/**
 * Security negative tests for RedisTaskStore (run 2, task 6;
 * reports/run-2/SECURITY_REVIEW.md): tenant isolation, key injection, and
 * no task data outliving its TTL. Real Redis; skipped when unreachable.
 */

import { createHash } from "node:crypto";
import { Queue } from "bullmq";
import { afterAll, describe, expect, it } from "vitest";
import { principalKey, type TaskPrincipal } from "@trpc-mcp/core";
import { RedisTaskStore } from "../src/redis-store.js";
import { connect, deleteMatching, redisAvailable } from "./redis.js";

const up = await redisAvailable();
const redis = up ? connect() : undefined;
const prefix = `sec:${globalThis.crypto.randomUUID()}:`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lease = (workerId = "w1", leaseMs = 5_000) => ({ workerId, leaseMs });

afterAll(async () => {
  if (redis === undefined) return;
  await deleteMatching(redis, `${prefix}*`);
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

// Run 5 (reports/run-5/CODE_REVIEW.md B2): PEXPIREAT takes whole milliseconds,
// and a Lua script that fails keeps the writes it already made. A retention
// such as 90000.5 or Infinity made settle, cancel and reconcile throw after
// the task was already terminal, so finished tasks kept their quota slots; a
// huge TTL left the task hash, input included, without any expiry.
describe.skipIf(!up)("RedisTaskStore expiry values Redis cannot store", () => {
  const indexKey = (scope: string, principal: TaskPrincipal) =>
    `${prefix}${scope}owner:${createHash("sha1").update(principalKey(principal)).digest("hex")}`;

  for (const retentionMs of [90_000.5, 3_600_000 * 1.1]) {
    it(`retentionMs ${retentionMs} is rounded down, so settle, cancel and reconcile run to the end`, async () => {
      const scope = `fraction-${retentionMs}:`;
      const s = new RedisTaskStore({
        redis: redis as NonNullable<typeof redis>,
        prefix: `${prefix}${scope}`,
        retentionMs,
        maxActiveTasksPerPrincipal: 3,
      });
      const p: TaskPrincipal = { id: "fraction" };
      const make = () =>
        s.create({ tool: "report", toolType: "mutation", input: {}, principal: p, ttlMs: 60_000 });
      const settled = await make();
      const cancelled = await make();
      const lost = await make();

      await s.claim(settled.taskId, lease());
      expect(
        await s.settle(settled.taskId, lease(), {
          kind: "completed",
          result: { ok: true, data: 1, durationMs: 1 },
        }),
      ).toBe(true);
      expect(await s.cancel(cancelled.taskId, principalKey(p))).toBe(true);
      await s.claim(lost.taskId, lease("dying", 50));
      await sleep(100);
      expect((await s.reconcile({ unclaimedAfterMs: 60_000 })).interrupted).toEqual([lost.taskId]);

      // Every script finished: the quota index is empty and each result got the retention.
      expect(await redis?.zcard(indexKey(scope, p))).toBe(0);
      await expect(make()).resolves.toBeDefined();
      for (const task of [settled, cancelled, lost]) {
        const taskKey = `${prefix}${scope}task:${task.taskId}`;
        expect(await redis?.hget(taskKey, "ttlMs")).toMatch(/^\d+$/);
        expect(await redis?.pttl(taskKey)).toBeGreaterThan(Math.floor(retentionMs) - 5_000);
        expect(Number.isInteger((await s.get(task.taskId, principalKey(p)))?.ttlMs)).toBe(true);
      }
    });
  }

  it("refuses retention and TTL values Redis cannot store, before anything is written", async () => {
    const scope = "range:";
    for (const retentionMs of [Number.POSITIVE_INFINITY, Number.NaN, -1, 1e300]) {
      expect(
        () =>
          new RedisTaskStore({
            redis: redis as NonNullable<typeof redis>,
            prefix: `${prefix}${scope}`,
            retentionMs,
          }),
      ).toThrow(RangeError);
    }
    const s = new RedisTaskStore({
      redis: redis as NonNullable<typeof redis>,
      prefix: `${prefix}${scope}`,
    });
    for (const ttlMs of [Number.MAX_VALUE, 1e19]) {
      await expect(
        s.create({ tool: "report", toolType: "query", input: {}, principal: owner, ttlMs }),
      ).rejects.toBeInstanceOf(RangeError);
    }
    let left = 0;
    for await (const keys of (redis as NonNullable<typeof redis>).scanStream({
      match: `${prefix}${scope}*`,
    })) {
      left += (keys as string[]).length;
    }
    expect(left).toBe(0);
  });
});

// Run 6: three more values the store accepted but could not handle
// (reports/run-5/CODE_REVIEW.md N8, N9, N10).
describe.skipIf(!up)("RedisTaskStore values a script, JSON or BullMQ cannot take", () => {
  const keysUnder = async (match: string) => {
    let found = 0;
    for await (const keys of (redis as NonNullable<typeof redis>).scanStream({ match })) {
      found += (keys as string[]).length;
    }
    return found;
  };

  // N8: the TTL was rounded down to 0, PEXPIREAT deleted the new hash at once,
  // and create threw "Task was not stored." with the id left in the working set.
  it("refuses a TTL under 1 ms before anything is written", async () => {
    const scope = `${prefix}sub-ms:`;
    const s = new RedisTaskStore({ redis: redis as NonNullable<typeof redis>, prefix: scope });
    for (const ttlMs of [0.5, 0.999]) {
      await expect(
        s.create({ tool: "report", toolType: "query", input: {}, principal: owner, ttlMs }),
      ).rejects.toBeInstanceOf(RangeError);
    }
    expect(await keysUnder(`${scope}*`)).toBe(0);
  });

  // N9: settle serialized the result itself; JSON.stringify throws for a BigInt,
  // a cycle or a throwing toJSON, so settle failed and the finished task ended
  // "Task interrupted" once its lease lapsed. A function was dropped silently.
  it("stores the fixed tool error for a result JSON cannot hold", async () => {
    const s = store();
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const throwing = {
      toJSON() {
        throw new Error("lazy load failed: postgres://admin:hunter2@db.internal");
      },
    };
    for (const data of [10n, cyclic, throwing, () => 1]) {
      const task = await create(s);
      await s.claim(task.taskId, lease());
      const result = { ok: true as const, data, durationMs: 4 };
      expect(await s.settle(task.taskId, lease(), { kind: "completed", result })).toBe(true);
      const view = await s.get(task.taskId, principalKey(owner));
      expect(view).toMatchObject({
        status: "completed",
        statusMessage: "Completed with a tool error",
        result: {
          ok: false,
          error: { code: "INTERNAL", message: "The tool result could not be serialized." },
          durationMs: 4,
        },
      });
      expect(JSON.stringify(view)).not.toContain("hunter2");
    }
  });

  // N10: BullMQ refuses a custom job id that is an integer, so a task whose id
  // was one could be stored but never submitted, and never ran.
  it("refuses task ids BullMQ cannot use as job ids, and keeps the ones it can", async () => {
    const scope = `${prefix}int-id:`;
    const queue = new Queue(`int-id-${globalThis.crypto.randomUUID().slice(0, 8)}`, {
      connection: redis as NonNullable<typeof redis>,
      prefix: "sec-int-id",
    });
    try {
      for (const id of ["123", "0", "-5"]) {
        // What the store's rule follows: BullMQ's own refusal ("0" has a rule of its own).
        await expect(queue.add("task", {}, { jobId: id })).rejects.toThrow(
          /Custom Id cannot be integers|JobId cannot be '0'/,
        );
        const s = new RedisTaskStore({
          redis: redis as NonNullable<typeof redis>,
          prefix: scope,
          createTaskId: () => id,
        });
        await expect(
          s.create({
            tool: "report",
            toolType: "query",
            input: {},
            principal: owner,
            ttlMs: 60_000,
          }),
        ).rejects.toThrow(/must not be an integer/);
        expect(await s.get(id, principalKey(owner))).toBeUndefined();
        expect(await s.claim(id, lease())).toBeUndefined();
      }
      expect(await keysUnder(`${scope}*`)).toBe(0);
      // Digits that BullMQ does not read as an integer stay usable.
      await expect(queue.add("task", {}, { jobId: "007" })).resolves.toBeDefined();
      const s = new RedisTaskStore({
        redis: redis as NonNullable<typeof redis>,
        prefix: scope,
        createTaskId: () => "007",
      });
      const task = await s.create({
        tool: "report",
        toolType: "query",
        input: {},
        principal: owner,
        ttlMs: 60_000,
      });
      expect(task.taskId).toBe("007");
    } finally {
      await queue.obliterate({ force: true }).catch(() => undefined);
      await queue.close();
    }
  });
});
