# Code review (run 5, task 2)

Written unattended on 2026-12-29 on branch `overnight/release-prep`, starting at `e96a2b6`. Reviewer: an agent that did not write this code, reading it as an adversary. Nothing here has been reviewed by a human.

Scope, as briefed: every file in `packages/core/src`, `packages/mcp/src` and `packages/tasks-bullmq/src`, with the tests read where they define what is already covered. Focus: task ownership and principal checks, the Lua scripts, error sanitization, policy and hidden tools, TTL and quota edge cases, input validation. Not reviewed: `packages/ai-sdk`, `packages/otel`, the examples and the apps.

**Line numbers refer to the reviewed commit `e96a2b6`**, so they stay valid after the fixes moved code.

## Summary

| ID | Finding | Rank | Status |
|---|---|---|---|
| B1 | A tool result that `JSON.stringify` cannot serialize sends the serializer's error message, and a thrown error's `data`, to the client | **BLOCKING** (leak) | fixed in 235f579 |
| B2 | `RedisTaskStore` passes `retentionMs` and very large `ttlMs` values to Lua unchecked; `PEXPIREAT` then fails after the script has already written | **BLOCKING** (data corruption) | fixed in 81a92ec |
| N1 | A BullMQ job that fails before its task is claimed blocks every resubmission of that task | non-blocking, high | open |
| N2 | `meta.mcp.timeoutMs` above 2^31-1 ms (about 24.9 days) fires after 1 ms | non-blocking, medium | open |
| N3 | `createTaskRunner` does not check `leaseMs` and `heartbeatMs` | non-blocking, medium | open |
| N4 | A call whose signal is already aborted still starts the procedure | non-blocking, medium | open |
| N5 | `createHttpHandler` validates neither `Origin` nor `Host` (DNS rebinding), and the docs do not say to add it | non-blocking, medium | open |
| N6 | `InMemoryTaskStore` does not check `retentionMs` | non-blocking, low | open |
| N7 | `tasks.pollIntervalMs` is not checked, and `tasks.ttlMs` is checked per request instead of at startup | non-blocking, low | open |
| N8 | `RedisTaskStore` with `ttlMs` under 1 ms fails with "Task was not stored." and leaves the id in the working set | non-blocking, low | open |
| N9 | With `RedisTaskStore`, a task result that cannot be serialized ends `failed` ("Task interrupted") after the lease lapses | non-blocking, low | open (documented in API.md) |
| N10 | A custom `createTaskId` that returns only digits passes the store's check, but BullMQ refuses it | non-blocking, low | open |
| N11 | A principal claim named `__proto__` is dropped silently | non-blocking, low | open |
| N12 | `registry.call` can still throw: a throwing `errorFormatter`, or a throwing getter on the context | non-blocking, low | open |
| N13 | Task inputs are validated only in the worker, and no store caps the size of a result | non-blocking, low | open, by design |
| N14 | With `tasks`, a failing `createContext` runs twice per request | non-blocking, low | open |
| N15 | `awaitProcedure` waits for a procedure that never ends, past the task's TTL | info | by design (D5) |
| N16 | Still open from earlier reviews: S12 (timing), S13 (demo call log), no global task cap, `maxRequestBodySize` not exposed | info | open |

The two BLOCKING findings were each fixed with a failing test first, then all checks were rerun: turbo `typecheck`, `lint` and `test` (51 tasks; 313 tests, 0 skipped) and `prettier --check .`. No other code was changed.

## BLOCKING

### B1. Serializer errors reached the client verbatim (fixed)

- **Where:** `packages/mcp/src/server.ts:56` (`JSON.stringify(result.data ?? null)` in `toCallToolResult`), called outside any `try` from the `tools/call` handler at `:282`.
- **Why it leaks:** when a request handler throws, the SDK answers with `error.message` and, if present, `error.data` (`@modelcontextprotocol/server` 2.6.0, `dist/src-Bhyim4Xz.mjs`, the rejection branch of `_onrequest`, line 6821). `JSON.stringify` throws for a `BigInt`, a cycle, or any `toJSON` or getter that throws. The registry had sanitized the call correctly; the leak was in the transport.
- **Probe** (a temporary test over HTTP, deleted afterwards), the bodies the client received:
  - a `{ id: 1n }` result: `-32603` "Do not know how to serialize a BigInt";
  - a self-referencing object: `-32603` "Converting circular structure to JSON --> starting at object with constructor 'Object' --- property 'self' closes the circle", which names internal structure;
  - an object whose `toJSON` throws an error with a connection string and a `data` property (as an ORM entity's lazy loader might): `-32603` with the full connection string as the message and `"data":{"host":"db.internal"}`;
  - a function result: `-32602` "Invalid tools/call result: ...", the SDK's own result validation, because the text content was `undefined`.
- **Task path:** with `InMemoryTaskStore`, the same failure surfaced at every `tasks/get` as `-32603` "Task store unavailable.", so the result could never be read. With `RedisTaskStore` the result cannot be stored at all; see N9.
- **Fix (235f579):** `toCallToolResult` serializes in a `try`. When the result has no JSON text (it throws, or yields `undefined`), the call answers the tool error `{ code: "INTERNAL", message: "The tool result could not be serialized." }`. The message says only that the result could not be serialized, nothing about the data. API.md's `tools/call` row says so.
- **Tests:** three in `packages/mcp/src/security.test.ts`, "results that cannot be serialized":
  - 2026-07-28 and 2025-era clients over HTTP each call the four tools above; every response is the fixed tool error, and no response body contains "BigInt", "circular", the `toJSON` message or the secret;
  - a durable task whose result is a `BigInt` completes with the same tool error over `InMemoryTaskStore`.
- **Before the fix**, all three failed: both eras got `-32603` "Do not know how to serialize a BigInt", and the task got "Task store unavailable." After it, they pass, and the mcp package has 81 tests.

### B2. Values Redis cannot use as an expiry left scripts half done (fixed)

- **Where:** `packages/tasks-bullmq/src/redis-store.ts`:
  - `:224` takes `retentionMs` as given, with no check and no rounding;
  - it reaches Lua unchanged at `:315` (cancel), `:390` (settle) and `:412` (reconcile);
  - the `terminate` function (`:69-76`) writes the terminal status, deletes the input, and only then calls `PEXPIREAT` at `:75`;
  - `create` (`:266`) accepts any finite `ttlMs` (`assertValidTtl`); its script writes the hash before `PEXPIREAT` at `:94`.
- **Mechanism:** `PEXPIREAT` takes whole milliseconds. Redis passes a Lua number that is not an integer within `long long` range as a decimal or exponent string, and the command fails with "ERR value is not an integer or out of range". A Lua script that fails keeps every write it made before the error; nothing is rolled back.
- **Probe on Redis 8.10.2** (a temporary test, deleted afterwards). With `retentionMs` 90000.5 or `Infinity`:
  - `settle`, `cancel` and `reconcile` all threw that error;
  - the settled, cancelled and interrupted tasks were already terminal (`completed`, `cancelled`, `failed`), with their inputs deleted;
  - all three stayed in the per-principal quota index (the script stops before its `ZREM`), so the next `create` failed with `TaskQuotaExceededError` until their original deadline;
  - the interrupted one also stayed in the working set, and every reconcile pass stopped at the first such task;
  - a cancel reported an error for a cancel that had happened;
  - with `Infinity`, views carried `ttlMs: null`.
- **A plausible trigger:** `retentionMs: HOUR * 1.1` is 3960000.0000000005. Its deadline happened to round to an integer, but `ttlMs` was stored as "3.9600210000000005e+6", so views carried a fractional `ttlMs`.
- **Huge TTLs:** with `ttlMs` of `Number.MAX_VALUE` or `1e19`, `create` threw, but the task hash stayed in Redis with its input and no expiry (`PTTL` -1). That breaks run 2's S11 guarantee that an input never outlives its TTL.
- **`NaN`** was the one harmless value: `math.max(ttl, nan)` returns `ttl`, so a `NaN` retention only meant "no retention".
- **Fix (81a92ec):**
  - the constructor rounds `retentionMs` down, and throws a `RangeError` unless it is finite and from 0 to `Number.MAX_SAFE_INTEGER`;
  - `create` throws a `RangeError` for a `ttlMs` above `Number.MAX_SAFE_INTEGER`, before anything is written;
  - the option's TSDoc and API.md say so.
- **Tests:** three in `packages/tasks-bullmq/test/security.test.ts`, "RedisTaskStore expiry values Redis cannot store":
  - for `retentionMs` 90000.5 and `HOUR * 1.1`: settle, cancel and reconcile succeed, the quota index ends empty, a new task fits, and every stored and viewed `ttlMs` is an integer with the retention applied;
  - `Infinity`, `NaN`, -1 and 1e300 are refused at construction, and the two huge TTLs are refused with no key left under the prefix.
- **Before the fix**, all three failed: the `ReplyError` above, `ttlMs` "3.9600170000000005e+6", and "expected function to throw". After it, they pass, and the package has 23 tests.

## Non-blocking (for the human)

### N1. A failed BullMQ job blocks the resubmission of its task (high)

- **Where:** `packages/tasks-bullmq/src/bullmq-executor.ts:63` (`jobId: taskId`, `removeOnFail: { count: 1000 }`) and `packages/core/src/tasks/runner.ts:54` (`store.claim` sits outside the runner's `try`, so a rejected claim fails the job).
- **Mechanism:** BullMQ ignores `add` for a job id whose key still exists, in any state. `includes/handleDuplicatedJob.lua` emits "duplicated" and returns the old id. A failed job is kept, so the reconciler's re-submit of the still-unclaimed task does nothing.
- **Probe** (temporary, deleted): the first run failed the way a rejected `claim` does. `reconcile` then listed the task as unclaimed and it was submitted again, but the processor never ran a second time. The task stayed `working`, and the failed job was still in Redis. It would expire at its TTL (default 1 hour), and the client sees `working` until then, then `-32602`.
- **How it happens:**
  - a `claim` that rejects, for example a script refused under `maxmemory` with `noeviction`. The documented `maxRetriesPerRequest: null` makes plain outages wait instead of reject;
  - a worker killed between BullMQ activating the job and the claim. `maxStalledCount: 0` then moves the job to failed. The window is about one Redis round trip.
- **Fix options:**
  - catch errors from `claim` in the runner and return, so the job completes and the reconciler can re-submit;
  - or `removeOnFail: true`;
  - or have `submit` remove a failed job with the same id before adding.

  Each needs a test with a real BullMQ worker.

### N2. Long timeouts fire after 1 ms (medium)

- **Where:** `packages/core/src/registry.ts:238` arms `setTimeout(..., timeoutMs)` with `meta.mcp.timeoutMs` exactly as written (`:142`). Node clamps a delay above 2^31-1 ms to 1 ms and prints a `TimeoutOverflowWarning`; measured here, a 2^31 ms timer fired after 3 ms. The same happens for `NaN`, 0 and negative values.
- **Impact:** a durable task tool with `timeoutMs` of 25 days or more times out at once, and a procedure that honours the signal stops at the start.
- **Suggestion:** check `timeoutMs` at registry creation (positive, finite, at most 2^31-1), as is already done for `meta.mcp.task`.

### N3. Runner lease options are not checked (medium)

- **Where:** `packages/core/src/tasks/runner.ts:45-46` and `:83`.
- **`NaN` `leaseMs`:** the heartbeat interval becomes `NaN`, which Node runs every millisecond (about every 15 ms on this Windows machine: 50 ticks took 753 ms), so the runner hammers the store. The stored `leaseExpiresAt` is `nan` in Redis and `NaN` in memory, which never compares as expired, so a dead worker's task is never settled "interrupted".
- **`heartbeatMs` at or above `leaseMs`:** the lease lapses between beats, and live tasks are interrupted.
- **Suggestion:** `RangeError`s for both options.

### N4. A pre-aborted call still starts the procedure (medium)

- **Where:** `packages/core/src/registry.ts:228-230` aborts the internal controller when `opts.signal` is already aborted, but `invokeProcedure` still calls the procedure (`:388`) before it checks the signal.
- **Impact:** a client cancellation that lands while the context or policy is still being awaited returns `CANCELLED`, yet a mutation that ignores `ctx.mcp.signal` runs anyway. MCP cancellation is best effort, so this is not a protocol violation, but nothing should start.
- **Suggestion:** return `CANCELLED` without invoking when the signal is already aborted.

### N5. No Origin or Host validation, and no word about it (medium)

- **Where:** `packages/mcp/src/http.ts:69` and `:109`.
- **The spec:** the [MCP Streamable HTTP transport (2026-07-28)](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) requires servers to validate the `Origin` header against DNS rebinding.
- **The SDK:** `createMcpHandler` is "deliberately validation-free" by its own TSDoc (`dist/index.mjs`, line 1148). It asks the code that mounts it to call `hostHeaderValidationResponse` and `originValidationResponse` (exported, with `localhostAllowedHostnames` and `localhostAllowedOrigins`). The transport options `allowedHosts`, `allowedOrigins` and `enableDnsRebindingProtection` are deprecated in favour of that middleware.
- **This package:** `createHttpHandler` wraps the SDK handler, and neither its TSDoc nor README, API.md or the docs site says to add the check.
- **Exposure:** cross-site browser requests are already refused, because the SDK requires `Content-Type: application/json` (415 otherwise), which needs a CORS preflight the handler never grants. What is left is DNS rebinding against endpoints on a developer machine or a private network, mainly `auth: "none"` ones.
- **Suggestion:** document the two SDK helpers next to `auth: "none"` now, and consider an option in a later minor release. An option is an API change and would need a changeset.

### N6. `InMemoryTaskStore` does not check `retentionMs` (low)

`packages/core/src/tasks/memory-store.ts:109` and `:154`. With `Infinity`, finished tasks carry `ttlMs: Infinity`, which reaches the wire as `null`; with `NaN` they never expire. The store is for tests and local use. The Redis store's new check (B2) could move to core and cover both.

### N7. Task option checks are incomplete or late (low)

- `packages/mcp/src/tasks.ts:250` takes `tasks.pollIntervalMs` unchecked. A `NaN` reaches the store, and from there the client as `null`.
- `tasks.ttlMs` is checked at `:249` inside `createTaskWiring`, which `buildMcpServer` (`server.ts:176`) calls once per HTTP request or stdio connection. A bad value therefore makes every HTTP request a 500 at run time instead of failing when `createHttpHandler` is called.

### N8. A Redis TTL under 1 ms (low)

`redis-store.ts:280` rounds `ttlMs` down. 0.5 becomes 0, `PEXPIREAT` deletes the new hash at once, and `create` throws "Task was not stored.". The probe found the id left in `{prefix}working`; the next reconcile removes it and counts it as expired. Nothing lasting, but `assertValidTtl` accepts the value.

### N9. Unserializable task results with Redis end as "Task interrupted" (low)

`RedisTaskStore.settle` calls `JSON.stringify(outcome.result)`, which throws for the B1 values. The runner swallows the error ("Store failure while settling"), stops heartbeating, and the reconciler settles the task `failed` "Task interrupted" once the lease lapses. That misreports a tool that did finish. API.md now says so. A fix would settle the B1 tool error instead.

### N10. All-digit custom task ids (low)

`TASK_ID_PATTERN` (`redis-store.ts:203`) accepts "123", but BullMQ throws "Custom Id cannot be integers" (bullmq 6.5.4 `dist/esm/classes/job.js:909`). Every `submit` of such a task fails, and the task never runs. The option's TSDoc (`:41`) says only `[A-Za-z0-9_-]+`.

### N11. A claim named `__proto__` (low)

`packages/core/src/tasks/principal.ts:68` copies claims into `{}` by assignment. An array under `__proto__` (an own key after `JSON.parse`) replaces the copy's prototype and is dropped from the stored principal without an error. Only that one object is affected, not `Object.prototype`. `Object.defineProperty`, or an `Object.create(null)` copy, would keep or refuse it explicitly.

### N12. `registry.call` can still throw (low)

`packages/core/src/registry.ts:279` calls a custom `errorFormatter` without a guard, and `:259` spreads the context, which runs its getters, outside the `try`. If either throws, `call` throws despite its "never throws" contract, and on MCP the SDK would send that error's message. Both are the integrator's code. A guard that falls back to `sanitizeError` would close it.

### N13. Task inputs are validated only in the worker, and results are uncapped (low, by design)

`tools/call` stores a task's arguments without running the input parser (`mcp/src/tasks.ts:279`). tRPC validates them when the worker calls the procedure, so invalid input completes as `BAD_REQUEST`. Until then it takes store space, within the SDK's 4 MiB body cap and the per-principal quota. Neither store caps the size of a result.

### N14. A failing `createContext` runs twice with tasks (low)

`packages/mcp/src/http.ts:78` (and `stdio.ts:30`) builds the context up front, swallows a failure (`server.ts:103`), and the handler builds it again to send the sanitized error. A context with side effects (a rate limit, an audit log) counts the request twice.

### N15. `awaitProcedure` and hung procedures (info, by design)

The runner passes `awaitProcedure: true` (`runner.ts:101`), per D5. A procedure that never settles keeps its worker slot after its task has expired and its heartbeat reports `lost`.

### N16. Still open from earlier reviews (info)

S12 (timing differences), S13 (the demo's call log shows hidden tool names), the missing global task cap and `maxRequestBodySize` not exposed: see [SECURITY_REVIEW.md](../run-2/SECURITY_REVIEW.md) and the README's "Known limitations".

## What was checked and found sound

- **Ownership:**
  - The owner key is `JSON.stringify([tenantId ?? null, id])`, which cannot collide across tenants or through quoting, and claims never take part in it.
  - `RedisTaskStore.get` and `exists` compare the stored owner in code, and `CANCEL` compares it inside Lua. Foreign, unknown and expired ids get the same answer, which the SDK maps to `-32602`.
  - The SDK's `TasksExtension` (2.6.0, `dist/ext/tasks/index.mjs`) calls our principal hook for `tasks/get`, `update` and `cancel` and for creation. The hook fails closed: no context, or a principal that cannot be normalized, owns nothing. The store adapter refuses a create whose stored principal differs from the request's.
- **Lua:**
  - All six scripts are constants and take every value through `ARGV`.
  - Task ids are checked against `[A-Za-z0-9_-]{1,128}` before any key is built, and the reconcile batch builds keys only from ids that passed that check.
  - The per-principal index key is `sha1hex(owner)`.
  - Every state change is one script on the Redis clock. `CLAIM` succeeds once; `HEARTBEAT` and `SETTLE` require the worker id and an unexpired lease; reconcile and settle agree on lease expiry because both use the same clock.
  - Redis Cluster is unsupported, and the README says so.
  - The one way to break a script was B2.
- **Error sanitization:**
  - `sanitizeError` keeps only deliberate `TRPCError` codes and messages; anything tRPC wraps becomes `INTERNAL_SERVER_ERROR` and the generic message.
  - `createContext` errors, store errors, quota errors, principal errors and HTTP transport errors all reach the wire as fixed text. Run 2's tests cover each.
  - B1 was the gap.
  - No file in the three packages logs anything (`console`, `process.stdout` and `process.stderr` appear only in a test), and the SDK's `_onerror` only calls a user-set `onerror`.
- **Policy and hidden tools:**
  - `tools/list` and `tools/call` both apply the policy, and a policy that throws denies.
  - With tasks, `registry.resolve` runs before any task decision, so a hidden tool never becomes a task or a `-32021`.
  - The worker calls through `registry.call` again, and the stored tool name comes from the server's definition.
  - `definitions()`, which ignores policy, is used only to decide on `structuredContent`.
- **TTL and quota:**
  - The client cannot choose the TTL: the SDK uses the server's `ttlMs`.
  - Inputs are deleted when a task ends.
  - The Redis quota check and insert are one script, and expired tasks drop out of the count by score.
  - The in-memory store checks and inserts with no `await` in between.
  - B2 was the gap.
- **Input:**
  - Tool names are looked up in a `Map`, so `__proto__` and `constructor` are just unknown names.
  - Arguments go through tRPC's parsers, and no-input procedures drop them.
  - Principals are normalized and capped at 4096 UTF-8 bytes.
- **Crashes:**
  - Every timer and background promise in the three packages catches its errors: heartbeat, reconciler, executor pump, context build, progress sink.
  - BullMQ's `Queue` has no `error` listener here, but BullMQ 6.5.4's `QueueBase.emit` catches the throw of an unlistened `error` event (`queue-base.js:76-88`), so a Redis drop does not crash the server process.

## Method

- Read every source file of the three packages, listed with line counts in LOGS.md (Session 21), and the tests that pin earlier findings.
- Read the installed sources the code depends on, instead of assuming: `@modelcontextprotocol/server` 2.6.0 (the request error path, `TasksExtension`, `createMcpHandler` and its validation helpers, the transport's content-type check), bullmq 6.5.4 (`QueueBase.emit`, `handleDuplicatedJob.lua`, `job.js` id rules), and Redis 8.10.2 behaviour through probes.
- Probes were temporary test files inside the packages, deleted right after they ran. The results quoted above are their output.
- The BLOCKING fixes followed AGENTS.md: a failing test first (shown failing against the old code, the B2 tests by stashing the fix), then the fix, then the package checks, then turbo across the monorepo.
