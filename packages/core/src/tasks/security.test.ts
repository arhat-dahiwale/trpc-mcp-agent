/**
 * Security negative tests for the core task contracts (run 2, task 6;
 * reports/run-2/SECURITY_REVIEW.md): principal size and ownership keys,
 * tenant isolation, expiry and how long the in-memory store keeps data.
 */

import { describe, expect, it } from "vitest";
import { InMemoryTaskStore } from "./memory-store.js";
import {
  MAX_PRINCIPAL_SIZE,
  normalizePrincipal,
  principalKey,
  TaskPrincipalError,
} from "./principal.js";
import type { TaskPrincipal } from "./types.js";

const lease = { workerId: "w1", leaseMs: 1000 };

describe("oversized principals", () => {
  it("counts UTF-8 bytes, so multi-byte claims cannot slip under the cap", () => {
    // 3000 x "é" is 3000 UTF-16 code units but 6000 UTF-8 bytes.
    const multibyte = { id: "u1", claims: { name: "é".repeat(3000) } };
    expect(JSON.stringify(multibyte).length).toBeLessThan(MAX_PRINCIPAL_SIZE);
    expect(() => normalizePrincipal(multibyte)).toThrow(TaskPrincipalError);
    expect(() => normalizePrincipal({ id: "😀".repeat(1100) })).toThrow(TaskPrincipalError);
  });

  it("accepts a principal at the byte limit and refuses one byte more", () => {
    const overhead = JSON.stringify({ id: "" }).length;
    const atLimit = { id: "a".repeat(MAX_PRINCIPAL_SIZE - overhead) };
    expect(normalizePrincipal(atLimit).id).toHaveLength(MAX_PRINCIPAL_SIZE - overhead);
    expect(() => normalizePrincipal({ id: `${atLimit.id}a` })).toThrow(TaskPrincipalError);
  });

  it("refuses non-JSON identity material (a Request, nested claims, functions)", () => {
    expect(() => normalizePrincipal(new Request("http://x/"))).toThrow(TaskPrincipalError);
    expect(() => normalizePrincipal({ id: "u", claims: { nested: { a: 1 } } })).toThrow(
      TaskPrincipalError,
    );
    expect(() => normalizePrincipal({ id: "u", token: "Bearer abc" })).toThrow(TaskPrincipalError);
    expect(() => normalizePrincipal({ id: "u", claims: { f: () => 1 } })).toThrow(
      TaskPrincipalError,
    );
  });

  // Run 6 (reports/run-5/CODE_REVIEW.md N11): JSON.parse makes "__proto__" an
  // own key; copying it by assignment replaced the copy's prototype, and the
  // claim disappeared from the stored principal without an error.
  it("refuses a claim named __proto__ instead of dropping it", () => {
    for (const json of [
      '{"__proto__":["admin"]}',
      '{"__proto__":"admin"}',
      '{"role":"user","__proto__":true}',
    ]) {
      const claims = JSON.parse(json) as Record<string, unknown>;
      expect(() => normalizePrincipal({ id: "u1", claims }), json).toThrow(
        /claims may not be named "__proto__"/,
      );
    }
    expect(normalizePrincipal({ id: "u1", claims: { constructor: "x" } }).claims).toEqual({
      constructor: "x",
    });
  });
});

describe("foreign principals", () => {
  it("ownership keys cannot collide across tenants or through quoting", () => {
    const keys = [
      principalKey({ id: "alice" }),
      principalKey({ id: "alice", tenantId: "t1" }),
      principalKey({ id: "alice", tenantId: "t2" }),
      principalKey({ id: "t1", tenantId: "alice" }),
      // An id that spells out another principal's key must not become it.
      principalKey({ id: principalKey({ id: "alice", tenantId: "t1" }) }),
      principalKey({ id: 'alice"],["t1' }),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("the same user id in another tenant cannot read, check or cancel the task", async () => {
    const store = new InMemoryTaskStore();
    const owner: TaskPrincipal = { id: "alice", tenantId: "t1" };
    const twin: TaskPrincipal = { id: "alice", tenantId: "t2" };
    const task = await store.create({
      tool: "report",
      toolType: "mutation",
      input: { secret: 1 },
      principal: owner,
      ttlMs: 60_000,
    });
    expect(await store.get(task.taskId, principalKey(twin))).toBeUndefined();
    expect(await store.exists(task.taskId, principalKey(twin))).toBe(false);
    expect(await store.cancel(task.taskId, principalKey(twin))).toBe(false);
    expect((await store.get(task.taskId, principalKey(owner)))?.status).toBe("working");
  });

  it("claims do not change ownership: the key is id and tenant only", () => {
    expect(principalKey({ id: "u", claims: { role: "admin" } })).toBe(principalKey({ id: "u" }));
  });
});

describe("expiry and retention (in-memory store)", () => {
  it("an expired task cannot be claimed, so its input never reaches a worker", async () => {
    let now = 1_000_000;
    const store = new InMemoryTaskStore({ now: () => now });
    const task = await store.create({
      tool: "report",
      toolType: "mutation",
      input: { secret: 1 },
      principal: { id: "alice" },
      ttlMs: 1_000,
    });
    now += 1_000;
    expect(await store.claim(task.taskId, lease)).toBeUndefined();
  });

  it("drops expired records, inputs included, without waiting for a read or a reconciler", async () => {
    let now = 1_000_000;
    const store = new InMemoryTaskStore({ now: () => now });
    const principal = { id: "alice" };
    for (let i = 0; i < 5; i++) {
      await store.create({
        tool: "report",
        toolType: "mutation",
        input: { i },
        principal,
        ttlMs: 1_000,
      });
    }
    expect(store.size).toBe(5);
    now += 5_000;
    // Nobody read the five expired tasks; the next create sweeps them.
    await store.create({
      tool: "report",
      toolType: "mutation",
      input: {},
      principal,
      ttlMs: 60_000,
    });
    expect(store.size).toBe(1);
  });

  it("drops a finished result once its extended retention has passed", async () => {
    let now = 1_000_000;
    const store = new InMemoryTaskStore({ now: () => now, retentionMs: 2_000 });
    const principal = { id: "alice" };
    const task = await store.create({
      tool: "report",
      toolType: "query",
      input: {},
      principal,
      ttlMs: 1_000,
    });
    await store.claim(task.taskId, lease);
    await store.settle(task.taskId, lease, {
      kind: "completed",
      result: { ok: true, data: { private: true }, durationMs: 1 },
    });
    now += 1_500; // past ttlMs, inside retention
    expect((await store.get(task.taskId, principalKey(principal)))?.status).toBe("completed");
    now += 1_000; // past retention
    await store.create({ tool: "report", toolType: "query", input: {}, principal, ttlMs: 60_000 });
    expect(await store.get(task.taskId, principalKey(principal))).toBeUndefined();
    expect(store.size).toBe(1);
  });
});
