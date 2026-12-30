/**
 * Per-principal task quota in InMemoryTaskStore (run 3; SECURITY_REVIEW S6).
 * The Redis store has the same tests in packages/tasks-bullmq/test/quota.test.ts.
 */

import { describe, expect, it } from "vitest";
import { InMemoryTaskStore } from "./memory-store.js";
import { principalKey } from "./principal.js";
import { DEFAULT_MAX_ACTIVE_TASKS_PER_PRINCIPAL, TaskQuotaExceededError } from "./quota.js";
import type { TaskPrincipal } from "./types.js";

const alice: TaskPrincipal = { id: "alice", tenantId: "t1" };
const lease = { workerId: "w1", leaseMs: 60_000 };

function create(store: InMemoryTaskStore, principal = alice, ttlMs = 60_000) {
  return store.create({ tool: "report", toolType: "mutation", input: {}, principal, ttlMs });
}

async function fill(store: InMemoryTaskStore, count: number, principal = alice) {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) ids.push((await create(store, principal)).taskId);
  return ids;
}

describe("task quota (InMemoryTaskStore)", () => {
  it("defaults to 10 working tasks per principal and refuses the 11th with a clear error", async () => {
    expect(DEFAULT_MAX_ACTIVE_TASKS_PER_PRINCIPAL).toBe(10);
    const store = new InMemoryTaskStore();
    await fill(store, 10);
    const error = await create(store).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TaskQuotaExceededError);
    expect(error).toMatchObject({ name: "TaskQuotaExceededError", limit: 10 });
    expect((error as Error).message).toBe(
      "Task quota reached: at most 10 active tasks per caller. Wait for one to finish or cancel one, then try again.",
    );
    expect(store.size).toBe(10);
  });

  it("counts per principal: other users and the same id in another tenant are not affected", async () => {
    const store = new InMemoryTaskStore({ maxActiveTasksPerPrincipal: 2 });
    await fill(store, 2);
    await expect(create(store)).rejects.toBeInstanceOf(TaskQuotaExceededError);
    await expect(create(store, { id: "bob", tenantId: "t1" })).resolves.toBeDefined();
    await expect(create(store, { id: "alice", tenantId: "t2" })).resolves.toBeDefined();
  });

  it("frees a slot when a task ends: settled, cancelled, or interrupted", async () => {
    let now = 1_000_000;
    const store = new InMemoryTaskStore({ now: () => now, maxActiveTasksPerPrincipal: 3 });
    const [done, cancelled, lost] = await fill(store, 3);
    await expect(create(store)).rejects.toBeInstanceOf(TaskQuotaExceededError);

    await store.claim(done as string, lease);
    await store.settle(done as string, lease, {
      kind: "completed",
      result: { ok: true, data: 1, durationMs: 1 },
    });
    await expect(create(store)).resolves.toBeDefined();

    await store.cancel(cancelled as string, principalKey(alice));
    await expect(create(store)).resolves.toBeDefined();

    await store.claim(lost as string, { workerId: "dying", leaseMs: 10 });
    now += 11;
    expect((await store.reconcile({ unclaimedAfterMs: 60_000 })).interrupted).toEqual([lost]);
    await expect(create(store)).resolves.toBeDefined();
    await expect(create(store)).rejects.toBeInstanceOf(TaskQuotaExceededError);
  });

  it("still counts a running mutation whose cancellation was only requested", async () => {
    const store = new InMemoryTaskStore({ maxActiveTasksPerPrincipal: 1 });
    const [running] = await fill(store, 1);
    await store.claim(running as string, lease);
    await store.cancel(running as string, principalKey(alice)); // D5: stays working
    await expect(create(store)).rejects.toBeInstanceOf(TaskQuotaExceededError);
  });

  it("does not count tasks whose TTL passed while they were working", async () => {
    let now = 1_000_000;
    const store = new InMemoryTaskStore({ now: () => now, maxActiveTasksPerPrincipal: 2 });
    await create(store, alice, 1_000);
    await create(store, alice, 1_000);
    await expect(create(store)).rejects.toBeInstanceOf(TaskQuotaExceededError);
    now += 1_000;
    await expect(create(store)).resolves.toBeDefined();
  });

  it("can be turned off with Infinity and refuses invalid values", async () => {
    const unlimited = new InMemoryTaskStore({ maxActiveTasksPerPrincipal: Infinity });
    await fill(unlimited, 50);
    expect(unlimited.size).toBe(50);
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      expect(() => new InMemoryTaskStore({ maxActiveTasksPerPrincipal: bad })).toThrow(RangeError);
    }
  });

  it("holds under concurrent creates", async () => {
    const store = new InMemoryTaskStore({ maxActiveTasksPerPrincipal: 5 });
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => create(store)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    expect(store.size).toBe(5);
  });
});
