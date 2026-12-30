# DURABLE_TASKS.md

The next direction for this project. It builds on README.md, ARCHITECTURE.md, API.md, DATA.md and PHASES.md. Where it conflicts with them, raise it first; update those files in the same change as the code.

Status: T0 approved on 2026-12-17 (see [`reports/run-0/T0_REPORT.md`](./reports/run-0/T0_REPORT.md)). This file was corrected after the audit.

## 1. Goal

Let an agent start a long-running tRPC procedure, disconnect, reconnect later, and still get the status or result.

Pitch: **durable agent tasks for tRPC.** Basic tRPC-to-MCP conversion is plumbing, and `trpc-to-mcp` already offers it (not yet verified in detail; see section 8).

## 2. Starting point

Phases 0 to 6 are marked done, including progress (`ctx.mcp.progress`), cancellation and timeouts. All of that is tied to an open request. A dropped connection leaves the client with no way to get the result. Cancellation and timeouts return to the caller immediately but do not stop a procedure that ignores `ctx.mcp.signal` (`packages/core/src/registry.ts`, `invokeProcedure`).

## 3. Protocol

Use the official MCP Tasks extension, `io.modelcontextprotocol/tasks` (spec 2026-07-28, SEP-2663). Do not invent a custom protocol. The spec text is `specification/2026-07-28/tasks.md` in https://github.com/modelcontextprotocol/ext-tasks and is the source of truth over this summary.

- Methods: `tasks/get`, `tasks/update`, `tasks/cancel`. There is no `tasks/list` or `tasks/result`. `notifications/tasks` (via `subscriptions/listen`) is optional; polling is the default. Our stateless HTTP handler has no standalone stream, so v1 of this feature is polling only.
- Capability: the client declares the extension per request in `_meta["io.modelcontextprotocol/clientCapabilities"].extensions`. The server advertises it in `server/discover`.
- A task is returned only to a client that declared the extension on that request. A `tasks/get`, `tasks/update` or `tasks/cancel` from a client that did not declare it returns `-32021` (Missing Required Client Capability).
- Unknown, expired and foreign task IDs return JSON-RPC `-32602` for `tasks/get` (MUST) and `tasks/update` and `tasks/cancel` (SHOULD). This is a protocol error, not a tool-level `NOT_FOUND` result.
- `tasks/update` must exist even though `input_required` is out of scope: it acknowledges with an empty result after the principal check, and ignores unknown keys.
- Over Streamable HTTP, `tasks/*` requests carry `Mcp-Name: <taskId>`. Handling this is part of using `createMcpHandler`.
- The extension is served on the 2026-07-28 protocol era only. On 2025-11-25 connections the `tasks/*` methods answer `-32601`, and clients on that era never receive a task.
- SDK status, updated 2026-12-18: `@modelcontextprotocol/server` **2.6.0** (published 2026-12-17 18:55 UTC) exports `./ext/tasks`. T2 adopted it (D1): the SDK's `TasksExtension` owns the wire, our core `TaskStore` sits behind it (adapter in `packages/mcp/src/tasks.ts`). Earlier status (checked 2026-12-17): `@modelcontextprotocol/server` 2.5.0 has no `ext/tasks` export. SDK PR #2782 adds `@modelcontextprotocol/server/ext/tasks` (`TasksExtension`, a four-method `TaskStore`, `InMemoryTaskStore`, marked experimental) and was merged to `main` on 2026-12-17 but is not released. Decision D1: do T1 first and re-check at T2. If a release exists, prefer it and adapt our store to its `TaskStore`. If not, keep hand-written handlers in one file so they are easy to delete.
- `@modelcontextprotocol/ext-tasks` (npm 0.2.3) covers requester lifecycle and 2025-11-25 receivers only. It is not a 2026-07-28 server implementation.

## 4. Design

| Piece | Location | Responsibility |
|---|---|---|
| `TaskStore` interface, task lifecycle | core | Create, read, cancel, expire, plus the execution-side methods (claim, heartbeat, settle) |
| `TaskExecutor` interface, task runner | core | Run a task outside the request, rebuild context, call the registry |
| In-memory store and in-process executor | core | Tests and local use. Not restart-safe, and documented as such |
| Protocol handlers | mcp | Map the extension to core (or to the SDK extension, per D1) |
| Redis store and BullMQ executor | new `@trpc-mcp/tasks-bullmq` | Survive restarts, run in workers |

Core keeps zero runtime dependencies. Task IDs use `globalThis.crypto.randomUUID()` or 128 random bits.

Opt-in per procedure with `meta.mcp.task: "optional" | "required"` (absent means off). `longRunning` was removed in run 2 (API review finding 3).

- `"optional"`: a client that declared the extension gets a task. Other clients keep today's behaviour: the call waits and reports progress.
- `"required"`: a client that did not declare the extension gets `-32021` instead of a held-open request.
- The AI SDK adapter has no task support. It treats `"optional"` tools as ordinary calls and does not list `"required"` tools.

The `TaskStore` should stay structurally close to the SDK's four-method store so our store can be adapted to `TasksExtension` later. Core stores `ToolCallResult`, not MCP `CallToolResult`. The mcp package maps at read time.

Task creation needs a policy-aware lookup the registry lacks today. Add `registry.resolve(name, ctx)` (returns the definition or `undefined`) with an API.md update.

## 5. Rules that must hold

1. A task belongs to the principal that created it. Anyone else gets the same `-32602` as for an unknown ID.
2. Task IDs are unguessable, but an ID alone never grants access.
3. A worker cannot reuse a request context. Store a minimal serializable principal (no raw tokens), rebuild context in the worker through a dedicated hook (`createTaskContext`, not `createContext`), and run policy and tRPC middleware again at execution time by calling `registry.call`. Never call a procedure directly.
4. Result mapping follows the spec. A `ToolCallResult` of any kind, including errors, `TIMEOUT` and `CANCELLED`, is stored as `completed` with an `isError` tool result, sanitized the same way as today. `failed` is only for a JSON-RPC error: infrastructure failures such as a lost worker or an expired lease (`Task interrupted`). A task that outlives its TTL while working is deleted like any expired task, so clients get `-32602`. Stored `failed` messages are sanitized too.
5. Cancellation (decision D5). `tasks/cancel` is acknowledged and cooperative. A queued task, or a running task whose tool is a query, becomes `cancelled` immediately and its worker is signalled. A running mutation receives the signal through `ctx.mcp.signal` and stays `working` until the procedure really ends. The runner then records the actual outcome (`completed`, or `cancelled` if the procedure honoured the abort). This needs the runner to await the procedure itself rather than use the registry's abort race, which returns early. A late result must never overwrite a terminal state (compare-and-set). `notifications/cancelled` is not used for tasks.
6. No automatic retries (decision D6). A queue can deliver a job twice, so a second claim of an already-claimed task is refused. BullMQ must run with `attempts: 1`, and BullMQ re-delivers stalled jobs by default (`maxStalledCount` 1), so the runner must settle such a task instead of re-running it (see open problem B). Handlers still need idempotency for their own reasons; document it.
7. Every task has a finite TTL (our choice; the spec allows `null`). TTL runs from creation, so it is separate from the execution timeout (`meta.mcp.timeoutMs`). On settle the store deletes the input and extends `ttlMs` to at least its `retentionMs` after completion, so a finished result stays readable (and can outlive the requested TTL). Results are deleted when the extended TTL ends.
8. Progress: `notifications/progress` is not supported on tasks. In task mode `ctx.mcp.progress` can only update `statusMessage` and `lastUpdatedAt`. Numeric `progress` and `total` are not carried.
9. Tasks served to clients that did not declare the extension never exist. Never return `CreateTaskResult` to such a client, whatever it declared on earlier requests.
10. Quota (added in run 3). A principal may own a bounded number of working tasks (`maxActiveTasksPerPrincipal`, default 10). The store checks and inserts atomically; beyond the quota nothing is stored and the caller gets the `TOO_MANY_REQUESTS` tool error.

## 6. Phases

These come before Phase 7 in PHASES.md, so that the demo shows durable tasks.

**T0: Audit and design.** No code.
Exit: spec read, SDK support confirmed, docs checked against code, design approved. Done 2026-12-17.

**T1: SDK v2 migration.** Split in two. Nothing is published yet, so this is a hard switch to `@modelcontextprotocol/server` 2.x (decision D2); 1.x is not kept.
- T1a: package swap, codemod or manual edits, tests moved to `@modelcontextprotocol/client`.
- T1b: serve the 2026-07-28 revision with `createMcpHandler` and `serveStdio`, and keep serving 2025 clients.
Exit: all existing tests pass on 2.x. Tests cover both protocol eras over HTTP and stdio, including cancellation. Tool results and error results are unchanged. The demand check (section 8) has run.

**T2: Tasks in memory.** Re-check SDK Tasks support first (D1).
Exit: contract tests cover create, poll, complete, fail, cancel (queued, running query, running mutation), expiry, wrong-principal access, `-32021` for clients without the extension, and a `required` tool called without it.

**T3: Redis and BullMQ.**
Exit, one case each, with Redis persistence on:
- a queued task completes after the server and worker restart, with the same task ID;
- a running query is not retried and settles per rule 6;
- a running mutation interrupted by a crash settles `failed` ("interrupted") and is not re-run.

**T4: Demo and release.** Folds into Phases 7 to 9.

### Open design problems

These must be answered in T2 before T3.

**A. Crash between `store.create` and `executor.submit`.** The task exists as `working` but no job was queued, so nothing will ever run it. Options: submit before the response and have a sweeper re-submit `working` tasks with no claim after a grace period; or make create and enqueue one atomic step in stores that can (Redis script); or an outbox flag `submitted` that the sweeper retries. Rule 6 says re-submission is safe only because `claim` refuses a second claim.

**B. Settling tasks whose worker lease expired.** If a worker dies mid-run, its lease lapses. For a task that was never started (claim happened, tool not yet invoked) the runner could re-claim; for one that was invoked, the outcome is unknown. Needs a definition of "invoked" recorded in the store before the procedure runs, a sweeper that settles expired-lease tasks as `failed` ("interrupted"), and a rule for a worker that comes back after its lease was reassigned (its `settle` must lose the compare-and-set).

## 7. Out of scope for now

`input_required` flows (`tasks/update` is acknowledged only), `notifications/tasks`, a PostgreSQL task store, tRPC subscriptions, Socket.IO and charts.

## 8. Check demand

During T1 (decision D7), before T3, ask a few developers who run background jobs whether they need this, and check whether `trpc-to-mcp` or the SDK has added it. Read the `trpc-to-mcp` source and its task support; the claim in section 1 is currently unverified.
