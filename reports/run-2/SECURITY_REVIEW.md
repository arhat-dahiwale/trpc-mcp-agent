# Security review (run 2, task 6)

Written unattended on 2026-12-19 on branch `overnight/hardening`. **Update (run 3):** S6 is fixed on `overnight/final`; see "Update after run 3" at the end. The README's "Known limitations" section lists what is still open. Scope, as briefed: the task ownership checks, the Redis Lua scripts, error sanitization, hidden-tool handling and task TTL expiry, plus a short look at the demo backend and a dependency audit. Method: re-read the code paths listed below, write negative tests that try to break each rule, and fix what they broke. Nothing here has been reviewed by a human.

Versions: `@modelcontextprotocol/server` and `/client` 2.6.0, `@trpc/server` 11.23.0, Redis 8 (alpine), bullmq 6.5.4, Node 24.2.0 (host) and Node 20/22 (Linux containers, `pnpm ci:linux`).

Code read: `packages/mcp/src/{server,http,stdio,tasks}.ts`, `packages/core/src/{registry,errors}.ts`, `packages/core/src/tasks/{memory-store,principal,runner}.ts`, `packages/tasks-bullmq/src/{redis-store,bullmq-executor}.ts`, the SDK's `ext/tasks` store contract and its Streamable HTTP header validation (`validateStandardRequestHeaders`), and `examples/backend/src/{app,socket,tool-log,env}.ts`.

## Summary

| ID | Finding | Severity | Status | Negative tests |
|---|---|---|---|---|
| S1 | `createContext` errors reached the client verbatim | High | fixed | 6 (mcp) |
| S2 | Task store errors reached the client verbatim | Medium | fixed | 1 (mcp) |
| S3 | Principal size cap counted UTF-16 units, and its refusal leaked and broke `tasks/get` | Medium | fixed | 4 (core 3, mcp 1) |
| S4 | `InMemoryTaskStore` kept expired inputs and results until a read | Low | fixed | 2 (core) |
| S5 | A finished task's result can outlive `tasks.ttlMs` | Low | documented, by design | 1 (Redis) |
| S6 | No task quota, and the Redis reconcile scans every working task in one script | Medium | **not fixed** | none |
| S7 | Tampered `Mcp-Name` header | - | verified safe (SDK) | 4 (mcp) |
| S8 | Hidden tools through the task path | - | verified safe | 1 new (mcp) + existing |
| S9 | Ownership: foreign principals, tenants, key injection | - | verified safe | 6 (core 3, Redis 3), plus the task-5 example tests |
| S10 | Lua scripts | - | verified safe (one documented limit) | covered by S6, S9, S11 |
| S11 | TTL expiry | - | verified safe | 3 (mcp 1, core 1, Redis 1) |
| S12 | Timing differences between hidden and unknown tools, foreign and unknown tasks | Low | **not fixed** | none |
| S13 | Demo: the live call log shows tool names a viewer's policy hides | Low | **not fixed** (demo only) | none |
| S14 | README worker registry had no policy while its comment said policy runs again | Low | fixed (docs) | none |
| S15 | Dependency audit: 56 advisories, all in Next.js 16.1.1 and tooling of the unpublished apps | Medium (demo) | **not fixed**, needs approval | none |

28 new tests: `packages/mcp/src/security.test.ts` (14), `packages/core/src/tasks/security.test.ts` (9), `packages/tasks-bullmq/test/security.test.ts` (5). Before the fixes, 4 of the first 12 mcp tests failed (S1 twice, S2, S3), which is how S1 to S3 were confirmed. The core and Redis tests were written after the fixes; S4's test fails without the sweep by construction (the five expired records stay in the map).

## Findings

### S1. `createContext` errors reached the client verbatim (High, fixed)

Without `tasks`, and on any connection whose context had not been built yet, the context is built inside the `tools/list` and `tools/call` handlers. When `createContext` threw, the SDK answered the JSON-RPC request with `-32603` and the thrown error's message. The probe test got `session store unreachable: postgres://admin:hunter2@...` back on both protocol eras. Any caller who can make `createContext` fail (a malformed token that trips a parser, a database outage) can read whatever the error message holds.

Fix (`packages/mcp/src/server.ts`): the handlers go through `requestContext()`, which maps the error with `sanitizeError`. An intentional `TRPCError` (for example `UNAUTHORIZED` "Invalid token.") keeps its code and message; anything else becomes `INTERNAL` "The request context could not be built.". `tools/call` answers with an `isError` tool result, `tools/list` with a generic JSON-RPC error. A failed build is no longer cached for the connection, so a stdio session recovers from a transient failure. With `tasks`, `createHttpHandler` and `serveStdio` pre-build the context; a failure there now falls back to the handlers (sanitized) instead of escaping (`contextOrUndefined`).

Tests: "a throwing createContext leaks nothing" for both eras with tasks on and off (4), "an intentional TRPCError from createContext keeps its code and message", "retries a failed context build on the next request of the same connection".

### S2. Task store errors reached the client verbatim (Medium, fixed)

The SDK store adapter (`toSdkTaskStore`) passed store exceptions through. With Redis down, `tools/call` on a task tool and `tasks/get` answered with the driver's message (the probe returned `ECONNREFUSED redis://default:hunter2@...`). Real ioredis messages usually carry host and port, not credentials, but nothing guaranteed that.

Fix (`packages/mcp/src/tasks.ts`): every adapter method runs through `guarded()`, which replaces the error with "Task store unavailable." (`-32603`). A failed task creation returns the tool error `{ code: "INTERNAL", message: "Task could not be created." }`.

Test: "a failing task store leaks nothing when a task is created or read" (records every response body and checks none contains the secret).

### S3. Principal size cap counted UTF-16 units; the refusal leaked and broke `tasks/get` (Medium, fixed)

`normalizePrincipal` compared `JSON.stringify(principal).length` with `MAX_PRINCIPAL_SIZE` (4096). A claim of 3000 "é" is 3030 code units but about 6000 bytes in Redis, so it passed; the probe created a task with it. Astral characters (emoji) reach 4 bytes per 2 units. Two more problems sat on the refusal path: the `TaskPrincipalError` message went to the client as a JSON-RPC error, and the same error thrown inside the SDK's synchronous principal hook made every `tasks/get` for that identity fail with it.

Fix: the cap counts UTF-8 bytes (`TextEncoder`, available in every supported runtime, so core keeps zero dependencies). Task creation failures return the sanitized tool error from S2 and store nothing. The principal hook fails closed: an identity that cannot be normalized owns nothing, so `tasks/get` answers `-32602` like an unknown id.

Tests: core "counts UTF-8 bytes, so multi-byte claims cannot slip under the cap", "accepts a principal at the byte limit and refuses one byte more", "refuses non-JSON identity material"; mcp "oversized principal is refused with a sanitized tool error and creates no task".

### S4. `InMemoryTaskStore` kept expired data until a read (Low, fixed)

Expired records were deleted only when read or by `reconcile`. Without a reconciler (as in the HTTP examples), an unclaimed task's input and a finished task's result stayed in memory after their TTL, and the map grew without bound.

Fix: `create` sweeps expired records, at most once per second of store time. Remaining limit: an idle store keeps expired data until the next `create` or read. The store is documented for tests and local use only.

Tests: "drops expired records, inputs included, without waiting for a read or a reconciler", "drops a finished result once its extended retention has passed".

### S5. A result can outlive `tasks.ttlMs` (Low, documented, by design)

When a task ends, both stores delete its input and extend the TTL to at least the store's `retentionMs` (default 1 hour) after completion, so a result that finishes near its deadline can still be read. The client sees the new `ttlMs`. An operator who sets `tasks.ttlMs` as a data-retention limit (say 5 minutes) still keeps results for an hour unless `retentionMs` is lowered too. Now stated in API.md, DATA.md and the docs site.

Test: Redis "input is deleted as soon as the task ends, however it ends" (cancelled, completed and interrupted tasks have no `input` field and a bounded PTTL).

### S6. No task quota; the Redis reconcile is one full scan (Medium, not fixed)

Any authenticated caller can create tasks without limit. Each request body is capped at 4 MiB by the SDK (`DEFAULT_MAX_REQUEST_BODY_SIZE`), and each input stays in the store until the task ends or expires. `RedisTaskStore.reconcile` walks the whole `working` set in one Lua script (`ZRANGE 0 -1` plus several `HGET`s per task), and Lua scripts block Redis. Many working tasks therefore stall every Redis client (including BullMQ and Socket.IO) once per reconcile interval (10 s default). This was not measured in run 2.

Not fixed: a quota needs an API decision, and a paged reconcile changes the `TaskStore.reconcile` contract. Mitigation today: rate-limit or cap task-tool calls per user in tRPC middleware or at the proxy, keep `ttlMs` short, and watch `ZCARD <prefix>working`.

### S7. Tampered `Mcp-Name` header (verified safe)

On 2026-07-28 HTTP requests the SDK (2.6.0, `validateStandardRequestHeaders`) compares `Mcp-Method` and `Mcp-Name` with the body and answers HTTP 400 / `-32020` before any handler runs, for `tools/call` (`params.name`) and `tasks/get|update|cancel` (`params.taskId`). On 2025-era requests the header is not checked, and our code never reads it: the tool that runs is always the body's `params.name`, resolved through the policy-aware registry.

Tests: "rejects a tools/call whose header names another tool, before anything runs", "rejects a body rewritten to a hidden tool while the header still names a visible one", "rejects tasks/get whose header names another task id", "2025-era requests are authorized from the body; a header cannot unlock a hidden tool". None of them created a task or ran a procedure.

### S8. Hidden tools through the task path (verified safe)

`tools/call` resolves the tool with the caller's policy (`registry.resolve`) before deciding on a task, so a hidden or unknown tool gets the usual `NOT_FOUND` result and never a task or a `-32021` capability error (which would reveal that the tool exists). The worker calls through `registry.call`, which checks policy again with the context rebuilt from the stored principal, and the stored tool name comes from the server, not the client.

Tests: existing "never creates a task, or a capability error, for a tool hidden by policy" (modern, with and without the extension) and core "re-runs policy at execution time"; new "a 2025-era client calling a hidden task-required tool gets NOT_FOUND, not -32021".

### S9. Ownership checks (verified safe)

Both stores key ownership on `principalKey` = `JSON.stringify([tenantId ?? null, id])`, which cannot collide across tenants or through quoting, and ignore claims. `get`, `exists` and `cancel` return the same answer for foreign, unknown and expired ids, and the SDK maps all three to `-32602`. `RedisTaskStore` validates ids against `[A-Za-z0-9_-]{1,128}` before building any key. Views never carry the input, the principal or the owner key.

Tests: core "ownership keys cannot collide across tenants or through quoting", "the same user id in another tenant cannot read, check or cancel the task", "claims do not change ownership"; Redis "the same user id in another tenant ...", "task ids that are not plain ids never reach a Redis key" (`*`, `a:b`, `../task`, empty, 129 characters, trailing space), "a view never carries the input, the principal or the owner key"; the cross-user tests added to the Hono, Express and Next examples in task 5.

### S10. Lua scripts (verified safe, one documented limit)

The six scripts (`CREATE`, `CANCEL`, `CLAIM`, `HEARTBEAT`, `SETTLE`, `RECONCILE`, sharing one prelude) are constants and take every value through `ARGV`; nothing is concatenated into Lua source. Each state change is one atomic script on the Redis clock. `CLAIM` succeeds once per task; `HEARTBEAT` and `SETTLE` require the worker id and an unexpired lease; `CANCEL` checks the owner inside the script; `terminate` deletes `input` and `leaseExpiresAt` and sets `PEXPIREAT`. `RECONCILE` builds task keys from a prefix, which Redis Cluster forbids (single instance only, already documented); its cost is S6.

### S11. TTL expiry (verified safe)

The TTL is the server's `tasks.ttlMs`: the SDK's `TasksExtension.create` uses the value we pass, and the client cannot choose it. Expired tasks cannot be read, cancelled, updated or claimed. Redis deletes the whole hash at the TTL (PTTL is at most the TTL at creation, and the key is gone afterwards).

Tests: mcp "cannot be read, cancelled, updated or run once the TTL has passed", core "an expired task cannot be claimed, so its input never reaches a worker", Redis "the stored input never outlives the TTL: the key expires natively".

### S12. Timing differences (Low, not fixed)

A policy-denied tool spends the policy's time before answering `NOT_FOUND`; an unknown tool answers at once. For a foreign task id the Redis store reads the hash before comparing owners. Both leak existence through timing only. Task ids are random UUIDs (122 bits), so the second needs a leaked id. A custom `createTaskId` must stay unguessable.

### S13. Demo call log shows hidden tool names (Low, demo only, not fixed)

The backend broadcasts every tool call in an organization (`toolcall:new`: tool name, status, user id, duration; no inputs or outputs) to all its members, so a viewer sees the names of tools that the viewer's policy hides. This is a demo design choice; a real app should filter rows by what the receiving user may see.

### S14. Worker policy in the README (Low, fixed in docs)

The README's worker built `createToolRegistry({ router, createContext })` without a policy, while the comment said "policy and middleware run again". Middleware does run again in the worker; policy only runs if the worker's registry has it. The README and the docs site now say to give the worker the same registry options, policy included.

### S15. Dependency audit (Medium for the demo, not fixed)

`pnpm audit --prod` on 2026-12-19: 56 advisories (5 critical, 22 high, 25 moderate, 4 low). All of them are in `next` 16.1.1 (patched in 16.4.5 for the newest ones), `postcss` and `sharp` pulled in by Next, `cross-spawn` (landing and playground tooling) and `semver`. They come from the unpublished apps, the Next example, and `@trpc/server`'s optional `next` peer, which pnpm resolves in every workspace package that has `@trpc/server`. The five published packages have no runtime dependencies besides `@trpc-mcp/core`, so a user installing them gets none of these. The risk is the demo: `docker compose up` serves the playground (Next.js) on port 3000. Not fixed: upgrading Next across three apps is a dependency change that AGENTS.md routes to a human, and the playground E2E would need a re-run.

## Other checks

- Request size: the SDK caps HTTP request bodies at 4 MiB (413) by default. `createHttpHandler` does not expose the SDK's `maxRequestBodySize` option; cap it at the proxy if 4 MiB is too much.
- Logging: no package logs tool inputs or outputs. `@trpc-mcp/otel` records I/O only with `recordIo: true`; the demo writes I/O to its call log only with `LOG_TOOL_IO=1`.
- The demo refuses its development defaults for `DATABASE_URL` and `BETTER_AUTH_SECRET` when `NODE_ENV=production`, and its seeded users share a published password (stated in the README).

## What a human should decide

1. S6: a per-principal task quota (or documented middleware recipe) and a paged `RedisTaskStore.reconcile`.
2. S15: upgrade `next` to 16.4.5 or later in `apps/*` and `examples/http-next`, then re-run the playground E2E.
3. S12 and S13: accept as documented, or filter the demo call log per viewer.
4. Whether `createHttpHandler` should expose `maxRequestBodySize`.

## Update after run 3

- **S6 fixed** (run 3, task 2). Both stores enforce a per-principal quota: at most `maxActiveTasksPerPrincipal` working tasks (default 10, `Infinity` turns it off). `RedisTaskStore` checks and inserts in one Lua script, against a per-principal sorted set scored by task deadline, so the quota holds across server instances and expired tasks stop counting on their own. Over MCP the caller gets the tool error `{ code: "TOO_MANY_REQUESTS", message: "Task quota reached: ..." }`; the demo's REST endpoint answers 429. `RedisTaskStore.reconcile` now runs one short script per ZSCAN batch (`reconcileBatchSize`, default 100) instead of one script over the whole working set: with 20,000 working tasks on Redis 8.10 the longest script took 12 ms instead of 135 ms. Tests: `packages/core/src/tasks/quota.test.ts` (7), `packages/tasks-bullmq/test/quota.test.ts` (8, including 3,000 tasks across 300 principals), one MCP test in `packages/mcp/src/security.test.ts`.
- **S16, new (Low, demo only, not fixed).** Found in run 3's final checks: the demo backend takes the client IP for Better Auth's rate limits from `x-forwarded-for`, which Next 16.1.1 rewrites neither set nor strip. Clients without the header share one bucket per path, and a client that sends a different value on each request is never rate-limited (probe: 35 wrong-password sign-ins with rotated headers, no 429). Evidence and fix options: [reports/run-3/OVERNIGHT.md](../run-3/OVERNIGHT.md#s16-the-demos-sign-in-rate-limit-trusts-a-header-the-client-sets-low-demo-only-not-fixed).
- **Still open:** no global cap on the number of tasks (the total grows with the number of principals), S12, S13, S15, S16, and `maxRequestBodySize` not exposed. They are listed in the README under "Known limitations".
- `ToolErrorCode` gained `TOO_MANY_REQUESTS`, and `sanitizeError` now keeps the message of a `TRPCError` with that code (it used to become `INTERNAL`).

## Update after run 4

- **S16 fixed** (run 4, task 1a). The playground now runs a small custom Next server (`apps/playground/server.ts`, `lib/playground-server.ts`) that sets `X-Forwarded-For` to the connection's address and deletes any `X-Forwarded-For`, `Forwarded` or `X-Real-IP` the client sent, for HTTP requests and WebSocket upgrades, before Next's rewrites forward them. Tests: `apps/playground/lib/playground-server.test.ts` (6: spoofed values replaced, upgrades rewritten before Next's listener, no details on a handler error) and the Playwright test `e2e/sign-in-rate-limit.spec.ts`, which sends 31 wrong-password sign-ins with a new `X-Forwarded-For` each through the compose stack and expects a 429, then waits for the limit to lift. Results: [reports/run-4/OVERNIGHT.md](../run-4/OVERNIGHT.md).
- **Still open:** no global task cap, S12, S13, S15, and `maxRequestBodySize` not exposed.
## Update after the run-4 follow-up
- **S15 partly fixed** (2026-12-27/28). The playground, landing page and docs site use Next.js 16.5.3; the GitHub advisory database lists 45 advisories for 16.1.1 and none for 16.5.3. `examples/http-next` still pins 16.1.1, and pnpm resolves that copy as the optional `next` peer of `@trpc/server` and Better Auth in the other workspace packages. So `pnpm audit --prod` still reports its 45 advisories, plus `postcss` 8.4.31 and `sharp` 0.34.5 that come with it; no path goes through `apps/*`. Upgrading `examples/http-next` would clear them.
- **S16 still fixed on Next 16.5.3.** Next now proxies rewrites with `httpxy`, with `xfwd` off and request headers copied. An echo backend behind the production and development servers always received `x-forwarded-for: ::ffff:127.0.0.1` and never `Forwarded` or `X-Real-IP`, whatever the client sent. The Playwright rate-limit test passed on the rebuilt compose stack, and its sessions recorded the gateway address `172.26.0.1`.
- **New audit findings, none in the published packages:** `cross-spawn` 7.0.6 (critical, Windows batch files) via the landing page and playground tooling, `hono` 4.13.16 (low) in `examples/http-hono`, `semver` 7.8.5 (moderate), and pnpm 12.8.1 itself (critical, fixed in 12.10.0), which `packageManager` pins. Details: [reports/run-4/OVERNIGHT.md](../run-4/OVERNIGHT.md#1-nextjs-1653).
- **Still open:** no global task cap, S12, S13, the rest of S15 (`examples/http-next`), and `maxRequestBodySize` not exposed.
## Update after the second run-4 follow-up
- **S15 fixed** (2026-12-28). `examples/http-next` uses Next.js 16.5.3 too, so no copy of 16.1.1 is left, nor the `postcss` 8.4.31 and `sharp` 0.34.5 that came with it. `hono` is 4.13.28 in `examples/http-hono`, `cross-spawn` 7.1.2 everywhere, and pnpm 12.31.0 is pinned (12.8.1 had a critical advisory, GHSA-jg5c-8mvg-5wph).
- `pnpm audit --prod` now reports one moderate advisory: `semver` 7.8.5 through `bullmq` in the demo backend and `examples/bullmq-jobs` (fixed in 7.8.6). With dev dependencies, `pnpm audit` also reports `vite` 8.3.5 (critical, dev server only, through `vitest`), `esbuild` 0.18.20 (through `drizzle-kit`), `minimatch` 10.2.6 (through `typescript-eslint`) and `semver` 7.8.5 (through `@changesets/cli`). None of them reach the published packages. Details: [reports/run-4/OVERNIGHT.md](../run-4/OVERNIGHT.md#3-advisories).
- **Provenance:** `release.yml` now requests it with `PNPM_CONFIG_PROVENANCE`, the variable pnpm 12 reads; the old `NPM_CONFIG_PROVENANCE` and `publishConfig.provenance` were ignored.
- **Still open:** no global task cap, S12, S13, the audit items above, and `maxRequestBodySize` not exposed.
## Update after run 5
A fresh adversarial review of core, mcp and tasks-bullmq on 2026-12-29: [reports/run-5/CODE_REVIEW.md](../run-5/CODE_REVIEW.md).
- **B1, fixed (235f579).** A tool result that `JSON.stringify` cannot serialize (a `BigInt`, a cycle, a throwing `toJSON`) made `tools/call` throw. The SDK then sent the error's message and its `data` property to the client; a probe got a connection string back this way. S1 and S2 were the same class of leak. The call now answers the tool error `INTERNAL` "The tool result could not be serialized.".
- **B2, fixed (81a92ec).** `RedisTaskStore` passed `retentionMs` and very large `ttlMs` values to Lua unchecked. `PEXPIREAT` then failed after the script had already written: finished tasks kept their quota slots, and a huge TTL left a task's input without any expiry, which breaks S11's guarantee. Retention is now rounded down and range-checked, and out-of-range TTLs are refused before anything is written.
- **New and open:**
  - N1: a failed BullMQ job blocks the re-submission of its task;
  - N5: no `Origin` or `Host` validation, and no documentation telling users to add it;
  - N2 to N4 and N6 to N14: unchecked option values and smaller gaps.
- **Still open:** no global task cap, S12, S13, the audit items from the second run-4 follow-up, and `maxRequestBodySize` not exposed.

## Update after run 6

Run 6 (2026-12-29, [reports/run-6/OVERNIGHT.md](../run-6/OVERNIGHT.md)) fixed the run-5 findings below, each with a test that failed first:

- **N5, fixed (09aa539).** `createHttpHandler` answers HTTP 403 with a fixed JSON-RPC error when the `Host` header, or a browser's `Origin`, names a host outside the new `allowedHosts` and `allowedOrigins` options. Both default to loopback, so a page on an attacker's domain that resolves to 127.0.0.1 is refused before anything runs. Before, the handler served such a request like any other (HTTP 200 in the new tests, run against the old code). The MCP spec (2026-07-28, Streamable HTTP) requires the Origin check.
- **N1, fixed (3b41e2e).** A task whose BullMQ job failed before its claim is re-submitted by the reconciler instead of staying `working` until its TTL. No task is claimed twice.
- **N12, fixed (b9a60d9).** `registry.call` no longer throws for a throwing `errorFormatter` or context getter, so the SDK can no longer send such an error's message.
- **N9, fixed (dbcf921, 4375146).** A task result that a store cannot keep is stored as the fixed tool error, never the serializer's message.
- **N11, fixed (dbcf921).** A `__proto__` claim is refused instead of dropped.
- **N2 to N4, N6 to N8, N10 and N14, fixed** (b9a60d9, dbcf921, adda0ef, 4375146): option values are checked at startup, a cancelled call never starts its procedure, and a failing `createContext` runs once per request.
- **Open, listed in the README's "Known limitations":** N13 (task inputs validated only in the worker, results uncapped) and N15 (a hung procedure keeps its worker slot), both by design.
- **Still open:** no global task cap, S12, S13, the audit items from the second run-4 follow-up, and `maxRequestBodySize` not exposed.
