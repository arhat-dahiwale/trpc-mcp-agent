# T0 report: audit and design for durable tasks

Date: 2026-12-17. Repo at `217dca8` (branch `main`). Scope: phase T0 of `DURABLE_TASKS.md`. No source, dependency or existing-doc changes were made. This report and a `LOGS.md` entry are the only files written. `DURABLE_TASKS.md` was already untracked before this session.

## 0. Summary

- Typecheck, lint, test, build and `check:publish` all pass on a forced (uncached) run. Two of the 128 tests do not exercise anything without Redis (section 1).
- Phases 0 to 6 are mostly accurate. Section 2 lists 18 doc/code mismatches (the last is a drift note, not an error). Four matter for the durable-tasks work: ai-sdk context is not per call, `longRunning` has no effect, the Express example test is not run by `pnpm test`, and `API.md` omits `mcpProcedure` and `callTool`.
- The Tasks extension spec (2026-07-28) is stable and I read it in full. `@modelcontextprotocol/server` 2.5.0 (latest on npm) has no `ext/tasks`. SDK PR #2782, which adds it, **was merged into `main` today at 11:58 UTC and is unreleased**. `DURABLE_TASKS.md` section 3 is stale on this point (section 4).
- Moving to server 2.x touches every file that imports the SDK, and an upgrade alone does not serve the 2026-07-28 revision (section 5).
- `DURABLE_TASKS.md` has several statements that conflict with the spec. The most important: tool errors must be `completed` with `isError: true`, not `failed`; `notifications/progress` is not supported on tasks; `tasks/*` from a client without the extension must return `-32021` (section 6.4).
- Eight decisions need your approval before T1 (section 7).

## 1. Check results

I ran each task with `pnpm exec turbo run <task> --force` so Turborepo's cache could not hide a failure. `typecheck` and `test` depend on `^build`, so packages were also rebuilt inside those runs. Node v24.2.0, pnpm 12.8.1.

| Command | Result |
|---|---|
| `typecheck` | 15/15 tasks pass, 0 cached |
| `lint` | 12/12 tasks pass; `prettier --check .` clean |
| `test` | 11/11 tasks pass, 128 tests (core 75, mcp 24, ai-sdk 9, landing 9, otel 5, bullmq-jobs 3, hono 2, quickstart 1) |
| `build` | 5/5 tasks pass (4 packages + landing static export) |
| `check:publish` | 9/9 tasks pass (publint + attw) |

Caveats:

1. **Two bullmq tests are vacuous here.** Redis is not reachable at `127.0.0.1:6399` (TCP test false, `REDIS_URL` unset, no Redis container in `docker ps`). `examples/bullmq-jobs/jobs.test.ts:49-52` and `:68` return early when Redis is down, and vitest counts that as a pass. Only `jobs-stale-snapshot.test.ts` (mocked queue) ran for real. Session 3 already noted this.
2. **`examples/http-express` has a test that `pnpm test` never runs.** Its `package.json` has no `test` script. Run by hand (`vitest run` in that folder), it passes (1/1). So "128 tests" excludes it.
3. I ran the Turborepo tasks, not the literal `pnpm lint` and `pnpm typecheck` scripts, because those would hit the cache. The scripts are thin wrappers (`package.json`).
4. Turborepo reports 12 lint tasks and 11 test tasks because not every package defines both.

## 2. Phases 0-6 versus the code

Legend: **Material** affects durable-tasks work or a documented guarantee. **Minor** is cosmetic or stale.

| # | Claim (where) | Reality (evidence) | Severity |
|---|---|---|---|
| 1 | Phase 3: "Per-call context creation" (`PHASES.md`) | Context is built once per `toAiSdkTools()` call, or taken from `options.context`, then shared by every `execute` (`packages/ai-sdk/src/to-ai-sdk-tools.ts:47`). Per-call only if the app rebuilds the toolset per request. The file's own docstring says so. | Material |
| 2 | `ARCHITECTURE.md` section 5 and `types.ts:33`: `longRunning` "enables the progress contract" / procedures that set it "receive progress capability" | `longRunning` is copied into `ToolDefinition` (`registry.ts:107`) and read nowhere else in `packages/*/src` (grep). Progress and signal are injected for every call. `ARCHITECTURE.md` section 3's note says this correctly, so sections 3 and 5 contradict each other. The `types.ts:33` comment repeats the claim. | Material |
| 3 | Phase 4: "Hono + Express tested" | Express test exists but is not in `pnpm test` (section 1, caveat 2). | Material |
| 4 | `AGENTS.md` section 3: "Do not change public API signatures without updating `API.md`" | `mcpProcedure`, `callTool`, `ExposedToolNames`, `ToolInputForName`, `ToolPathForName`, `introspectRouter`, `defaultNameStrategy`, `pathMatchesGlob(s)`, `deriveAnnotations`, `sanitizeError`, `ToolRegistryError` are exported from `packages/core/src/index.ts` but absent from `API.md` (grep: zero matches for `callTool`, `mcpProcedure`). They are documented only in `README.md`. | Material |
| 5 | Phase 1: "`createToolRegistry()`: list, get, filter" and "`invokeTool()` via `createCaller`" | The registry has `definitions`, `list`, `call`, `router`. There is no `get` and no `invokeTool`; `call` does the invocation. The tasks work needs a policy-aware lookup (section 6.1), which does not exist. | Minor |
| 6 | `types.ts:27`: description "falls back to the tRPC procedure description" | Code uses `mcpMeta.description ?? ""` (`registry.ts:102`). `DATA.md` and `API.md` correctly say tRPC v11 has no description. The `types.ts` comment is wrong. | Minor |
| 7 | `DATA.md` `ToolDefinition.annotations: Required<...>`, `ToolCallResult.error.code: string`, `RegistryOptions.errorFormatter -> code: string` | Code: `annotations: ToolAnnotations` (all optional), `code: ToolErrorCode`, and `RegistryOptions` has an extra `convertSchema` that `DATA.md` omits. | Minor |
| 8 | `API.md` lists `zodToJsonSchema` twice (full section, then a one-line stub) | Duplicate heading. | Minor |
| 9 | `API.md` Part 2: `/mcp` is "POST/GET/DELETE" | The library answers 405 to GET and DELETE (`http.ts:65-80`). Part 2 is a Phase 7 design target, but it now contradicts the handler. | Minor |
| 10 | Phase 0: "GitHub Actions: lint, typecheck, test, build on Node 20/22"; `ARCHITECTURE.md` section 8: matrix includes "tRPC latest 11.x" | `ci.yml`: lint/typecheck/build/publish run on Node 22 only. Only `test` runs on 20 and 22. No tRPC matrix. | Minor |
| 11 | `AGENTS.md` section 4 and `README.md`: `pnpm test:e2e`; `README.md`: `pnpm dev`, "pnpm 9+" | Root `package.json` has no `test:e2e` or `dev` script. `packageManager` is `pnpm@12.8.1`. No Playwright config exists. | Minor |
| 12 | `AGENTS.md` section 2: unpublished = `apps/playground`, `apps/docs`, `examples/backend` | None exist. Actual: `apps/landing`, `examples/{bullmq-jobs,http-express,http-hono,http-next,quickstart,stdio-demo}`. `README.md` repo layout has the same drift. | Minor |
| 13 | `AGENTS.md` section 3: "Keep all tRPC `_def` access inside `introspect.ts`" | Runtime access is isolated. A type-level read `TRouter["_def"]["procedures"]` is in `typing.ts:55`. Probably acceptable, but the rule as written is violated. | Minor |
| 14 | `PHASES.md` Backlog: "Output schema support" | Implemented: `outputSchema` in definitions and `structuredContent` in `mcp/src/server.ts:47-73`, contract-tested. `PRD.md` FR-14 and open question 2 also still read as undecided. | Minor |
| 15 | Phase 1 exit: "55 tests pass"; Phase 2: "13 contract tests" | Core is now 75 tests; contract tests are still 13 (`contract.test.ts`). The 55 was a point-in-time count. | Minor |
| 16 | `LOGS.md` Session 3 ends with "post-merge suite run recorded below" | Nothing follows. The post-merge verification was never recorded. Session numbering also repeats ("Session 1" twice). | Minor |
| 17 | `README.md` Docs list | Does not link `DURABLE_TASKS.md`. | Minor |
| 18 | Peer ranges: `mcp` peer `@modelcontextprotocol/sdk ^1.20.0`, tested only against 1.32.2; core pins `@trpc/server 11.23.0` | npm latest is `@trpc/server` 11.36.16 and `ai` 7.1.10 (this session). The Phase 9 matrix is unchecked, so no claim is wrong yet. Noted as drift risk. | Info |

Phase claims I confirmed against code: registry/introspection/naming/collisions, uniform `NOT_FOUND`, fail-closed policy, error sanitization allow-list, annotations, structured output, stdio and HTTP transports (stateless, GET/DELETE 405), AI SDK adapter, otel wrapper (5 tests), `mcpProcedure`/`callTool` type tests, publish checks, and that core has no runtime `dependencies`. `npm` has no `@trpc-mcp/core` or `@trpc-mcp/mcp` (404), so nothing is published and breaking changes are currently free. Unscoped `trpc-mcp` is taken (0.0.1), as logged.

## 3. How the current mechanisms work

All of this is tied to one open request. Nothing is persisted.

### Context creation

| Transport | When `createContext` runs | Where |
|---|---|---|
| stdio | Once per process, lazily on the first `tools/list` or `tools/call`, then cached for the connection's life. Receives `process.env` by reference. | `packages/mcp/src/stdio.ts:17`, `server.ts:110-122` |
| HTTP | Once per HTTP request. A fresh transport and server are built each time; the context gets the raw `Request`. The server is never closed after the response. | `packages/mcp/src/http.ts:82-88` |
| AI SDK | Once per `toAiSdkTools()` call (or `options.context`), shared by all tool calls (finding 1). | `packages/ai-sdk/src/to-ai-sdk-tools.ts:47` |
| Inside a call | `registry.call` builds the caller with `{ ...ctx, mcp }`. A shallow spread: a class-instance context loses its prototype, and a user `mcp` key is overwritten. | `packages/core/src/registry.ts:217-221` |

The `Request`, headers and tokens are only reachable through `TransportInfo` (`types.ts:100-104`). That is why a worker cannot call `createContext` as it is today.

### Policy

`checkPolicy` (`registry.ts:123-131`) runs the optional `policy(ctx, toolInfo)`. A throwing policy returns `false` (fail closed). It runs in `list` and again at the top of every `call` (`:170`), before any timer, signal or caller exists. Denied and unknown both return the same `NOT_FOUND` / `"Tool not found."`. Policy sees the user context, not the injected `mcp` fragment. tRPC middleware (the real authz) runs inside `createCaller`.

### Progress

`ctx.mcp.progress(value, total?, message?)` builds an event and calls `opts.onProgress` inside a try/catch (`registry.ts:203-216`). Sinks:

- MCP: `server.ts:145-162` sends `notifications/progress` through `extra.sendNotification`, only when the request carried `_meta.progressToken`. Failures are swallowed.
- AI SDK: one `onProgress` per toolset (`to-ai-sdk-tools.ts:64`). Concurrent tool calls share it, so events interleave with no call identifier.
- Otherwise a no-op.

### Cancellation

- MCP: the SDK aborts `extra.signal` on `notifications/cancelled`. `server.ts:142` passes it as `CallOptions.signal`. The registry links it to its own `AbortController` (`registry.ts:187-195`), exposed as `ctx.mcp.signal`.
- `invokeProcedure` races the procedure against that abort (`:324-369`). The caller gets `CANCELLED` immediately even if the procedure ignores the signal. `server.ts:163-180` then returns an `isError` result the client no longer reads.
- AI SDK: `execute`'s `abortSignal` is forwarded the same way.
- **Gap for tasks:** the race returns, but the procedure keeps running if it does not watch the signal. A mutation can finish after the client was told `CANCELLED` or `TIMEOUT`.

### Timeouts

- Only per tool, via `meta.mcp.timeoutMs`. No registry-level default and no transport timeout in this repo.
- `setTimeout` is armed after the policy check (`registry.ts:197`). On firing it aborts the controller with reason `timeout`; the race rejects with `TIMEOUT`.
- Same gap as cancellation: the procedure is not stopped unless it observes `ctx.mcp.signal`.
- The MCP client's own request timeout (SDK default 60 s) is outside this code; it is one reason a request-bound call cannot run for minutes.

### Existing example

`examples/bullmq-jobs/router.ts` already shows the weak pattern tasks should replace: the procedure enqueues, then polls BullMQ every 50 ms inside the open request. If the client disconnects, the job continues but the client has no handle to it.

## 4. MCP Tasks spec and SDK support

Checked 2026-12-17 against live sources, not memory.

### Spec

| Item | Finding | Link |
|---|---|---|
| Extension id, revision | `io.modelcontextprotocol/tasks`, spec `2026-07-28`, status Stable. Based on SEP-2663. | [ext-tasks README](https://github.com/modelcontextprotocol/ext-tasks), [overview](https://modelcontextprotocol.io/extensions/tasks/overview) |
| Normative text | Read in full. | [specification/2026-07-28/tasks.md](https://github.com/modelcontextprotocol/ext-tasks/blob/main/specification/2026-07-28/tasks.md) |
| Methods | `tasks/get`, `tasks/update`, `tasks/cancel`. No `tasks/list` or `tasks/result`. Matches `DURABLE_TASKS.md`. Notification: `notifications/tasks`, opt-in via `subscriptions/listen`. | same |
| ext-tasks repo state | Last commit 2026-12-07. | [commits](https://github.com/modelcontextprotocol/ext-tasks/commits/main) |

### SDK

| Item | Finding | Link |
|---|---|---|
| Latest `@modelcontextprotocol/server` | **2.5.0**, published 2026-12-08. No `ext/tasks` in its `exports` (`.`, `./stdio`, `./_shims`, `./ext/skills`, `./validators/*`). | [npm registry](https://registry.npmjs.org/@modelcontextprotocol%2fserver) |
| Tasks PR | [typescript-sdk #2782](https://github.com/modelcontextprotocol/typescript-sdk/pull/2782): GitHub API says `merged: true`, `merged_at 2026-12-17T11:58:37Z`, base `main`. Adds `@modelcontextprotocol/{server,client,core}/ext/tasks`. **Unreleased**: it landed nine days after 2.5.0. | [PR](https://github.com/modelcontextprotocol/typescript-sdk/pull/2782), [changeset](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/.changeset/tasks-extension.md) |
| What it ships | `TasksExtension(store)` registered in `McpServerOptions.extensions`; serves `tasks/get|update|cancel`; gates handles on client capability (`-32021`); binds each task to the creating request's principal; 2026-07-28 only (`-32601` on 2025-11-25); `InMemoryTaskStore`. Marked `@experimental`, may change in a minor release. | changeset above |
| Its `TaskStore` | Four methods: `create(CreateTaskParams)`, `get(id, access)`, `update(id, inputResponses, access)`, `cancel(id, access)`. `create` must be durable before resolving. Foreign or expired tasks return `undefined`/`false`. How work runs is left to the server. | [store.ts](https://raw.githubusercontent.com/modelcontextprotocol/typescript-sdk/main/packages/server/src/ext/tasks/store.ts) |
| `@modelcontextprotocol/ext-tasks` 0.2.3 (npm) | Per its README: requester lifecycle APIs plus **2025-11-25** receiver support. Peer `@modelcontextprotocol/client ^2.2.0`. Not a 2026-07-28 server implementation. | [README](https://github.com/modelcontextprotocol/ext-tasks), [npm](https://registry.npmjs.org/@modelcontextprotocol%2fext-tasks) |

What I could not verify: the shape of `ext/tasks` in any release, because none contains it. Everything about its API above comes from `main` and may change before release. I did not read `tasksExtension.ts` itself.

**Conclusion for `DURABLE_TASKS.md` section 3:** "check for an open SDK pull request" is answered. It is merged, not released. Options: wait for the next 2.x minor, install from a git/pkg.pr.new snapshot (not recommended for a published peer), or write the handlers in one deletable file as the doc says. Shaping our `TaskStore` to match the SDK's four-method interface (section 6.2) keeps all three open.

## 5. What breaks moving from `@modelcontextprotocol/sdk` 1.x to `@modelcontextprotocol/server` 2.x

Sources: the official [upgrade guide](https://ts.sdk.modelcontextprotocol.io/v2/migration/upgrade-to-v2) (source files under [docs/migration](https://github.com/modelcontextprotocol/typescript-sdk/tree/main/docs/migration) and [skills reference files](https://github.com/modelcontextprotocol/typescript-sdk/tree/main/skills/mcp-typescript-sdk-upgrade-to-v2)), plus the 2.5.0 tarball's type declarations, which I downloaded and inspected. I did not install or compile against 2.5.0 in this repo.

### Repo sites that must change

| Site | v1 | v2 | Effort |
|---|---|---|---|
| `packages/mcp/package.json` peer + dev dep | `@modelcontextprotocol/sdk` `^1.20.0` / `1.32.2` | `@modelcontextprotocol/server` (and `/client` for tests). Different package name, so this is a semver-breaking peer change. | Small |
| `packages/mcp/src/server.ts` | `import { Server } from ".../sdk/server/index.js"`; `setRequestHandler(CallToolRequestSchema, (req, extra) => ...)` | `Server` still exists in 2.5.0. `setRequestHandler("tools/call", (req, ctx) => ...)` takes a method string. `extra.signal` becomes `ctx.mcpReq.signal`; `extra.sendNotification` becomes `ctx.mcpReq.notify`. The `*RequestSchema` imports go away. | Medium |
| `packages/mcp/src/stdio.ts` | `new StdioServerTransport()` from `sdk/server/stdio.js` | `@modelcontextprotocol/server/stdio`. A hand-connected `Server` serves only the 2025 era. To serve 2026-07-28, use `serveStdio(() => server)`. | Medium |
| `packages/mcp/src/http.ts` | `WebStandardStreamableHTTPServerTransport` from `sdk/server/webStandardStreamableHttp.js`, fresh per request | Class still exported from `@modelcontextprotocol/server`. To serve 2026-07-28 use `createMcpHandler(factory)`; its default `legacy: "stateless"` also serves 2025 clients per request, which is what our handler does today. `McpServerFactory` accepts a low-level `Server` (checked in 2.5.0 `.d.mts`). Our hand-written GET/DELETE 405 and 500 wrapper need re-checking against it. | Medium to large |
| `packages/mcp/src/types.ts` | `import(".../sdk/server/index.js").Server`, `.../shared/transport.js` `Transport` | Both exported from the `server` package root. | Small |
| `TrpcMcpServer.server` / `connect()` | Public type exposes the SDK `Server` | Public type changes with the package; part of the semver break. | Small |
| Tests (`contract`, `http`, `stdio-child`, `examples/quickstart`) | `Client` + `InMemoryTransport` + `StdioClientTransport` + `StreamableHTTPClientTransport` from `sdk/*` | `@modelcontextprotocol/client` (stdio from `client/stdio`). `InMemoryTransport` pairs 2025-era instances only. Testing 2026 behaviour needs `createMcpHandler(...).fetch` driven through a client with a custom `fetch`, or a spawned stdio child. | Medium |
| `README.md`, `API.md`, `AGENTS.md` section 2, `apps/landing/content.ts:16` | Quickstart and install command name `@modelcontextprotocol/sdk` | Update to the new package. `content.test.ts` guards copy drift, so it will fail until updated. | Small |
| Zod | Our peer is `zod ^3.25 || ^4`; v1 SDK deduped on it | v2 packages depend on `zod ^4.2.0`. In the zod-3 CI cell the mcp package gets a nested zod 4. Core's zod-3 matrix is unaffected. | Small, verify in CI |

### Behaviour changes that affect us

1. **Two eras, not one.** Upgrading does not serve 2026-07-28. `server.connect(new StdioServerTransport())` and a raw `*StreamableHTTPServerTransport` serve 2025 only. `DURABLE_TASKS.md` T1 ("older clients still served") is easy, but Tasks need the 2026 era: the extension is gated on per-request `_meta` capabilities and returns `-32601` on 2025-11-25 (changeset above).
2. **`initialize` is replaced by per-request envelopes and `server/discover`** on the 2026 era. Our `API.md` protocol table and tests that assert `initialize`-time capabilities (`contract.test.ts` first test, `http.test.ts` "answers initialize") apply only to the legacy path.
3. **2026 HTTP validates headers**: `MCP-Protocol-Version`, `Mcp-Method`, `Mcp-Name` (and `params.taskId` for `tasks/*`) must match the body; mismatches return 400 / `-32020`. Hand-built test requests will need them.
4. **Client cancel on 2026 HTTP is closing the request's SSE stream**, not `notifications/cancelled`. Our cancellation path (`server.ts:142`) relies on `ctx.mcpReq.signal` firing; the contract test `aborts the procedure when the client cancels` needs a 2026-era twin.
5. **Handlers aborted on transport close.** `ctx.mcpReq.signal` now fires when the transport closes (v1 let handlers finish). Good for us; stdio tests may change.
6. **Low-level `Server` keeps our "unknown tool returns `isError`" behaviour.** The new reject-with-`-32602` behaviour is for `McpServer`. Using `McpServer.registerTool` would change the uniform-`NOT_FOUND` contract; we should stay on `Server`.
7. **Eager capability install and `listChanged`** apply to `McpServer`; low-level `Server` advertises capabilities verbatim, so `{ tools: { listChanged: false } }` stays.
8. **Errors**: `McpError`/`ErrorCode` become `ProtocolError`/`ProtocolErrorCode`; the `MCP error -32602:` message prefix is gone. We import neither today; tests that match error text may differ.
9. **Experimental 2025 tasks API removed.** We do not use it.
10. **`ReadBuffer` skips non-JSON stdout lines; stdio buffer capped at 10 MB.** Harmless, helps the stdio demo.
11. **Node 20+** required (we already require it). ESM and CJS both ship, so `check:publish` should still pass.
12. **Codemod**: `npx @modelcontextprotocol/codemod@latest v1-to-v2 .` handles imports and `extra`→`ctx`. It will mark the `Server` handler sites; run it at the repo root and review `@mcp-codemod-error` markers.

## 6. Design proposal

### 6.1 Flow

```
tools/call (client declared extension, tool has meta.mcp.task)
  1. registry: tool exists and policy(ctx) allows   -> else normal NOT_FOUND tool result, no task
  2. principal = options.taskPrincipal(ctx)         -> JSON-only, size-capped
  3. store.create({ tool, input, principal, ttl })  -> durable
  4. executor.submit(taskId)                        -> only the id is queued
  5. return CreateTaskResult (resultType "task")

worker (any process)
  6. store.claim(taskId, lease)                     -> atomic; refuses if already claimed
  7. ctx = createTaskContext(principal, { taskId, tool })
  8. registry.call(tool, input, ctx, { signal, onProgress })   -> policy + tRPC middleware run again
  9. store.settle(taskId, lease, outcome)           -> compare-and-set, never overwrites a terminal state
```

Step 1 needs a policy-aware lookup the registry does not have. Proposed addition: `registry.resolve(name, ctx): Promise<ToolDefinition | undefined>`. This is an API.md change.

### 6.2 `TaskStore` and `TaskExecutor` (core, zero dependencies)

```ts
/** Wire-independent. Statuses mirror the extension. */
export type TaskStatus = "working" | "input_required" | "completed" | "failed" | "cancelled";

/**
 * Serializable identity stored with a task. Never a token, cookie, header or Request.
 * Used for ownership checks and to rebuild a worker context.
 */
export interface TaskPrincipal {
  readonly id: string;                       // stable subject
  readonly tenantId?: string;                // part of the ownership key
  readonly claims?: Readonly<Record<string, string | number | boolean | readonly string[]>>;
}

export interface CreateTaskParams {
  tool: string;                              // tool name, resolved again at execution
  input: unknown;                            // JSON-serializable, size-capped
  principal: TaskPrincipal;
  ttlMs: number;                             // finite; never null
  pollIntervalMs?: number;
}

/** What a client may see. */
export interface TaskView {
  taskId: string;
  status: TaskStatus;
  statusMessage?: string;
  createdAt: string;                         // ISO 8601
  lastUpdatedAt: string;
  ttlMs: number;
  pollIntervalMs?: number;
  result?: ToolCallResult;                   // status "completed"; sanitized, protocol-agnostic
  failure?: { code: number; message: string }; // status "failed"; JSON-RPC error
}

export interface WorkerLease { workerId: string; leaseMs: number }

export interface ClaimedTask {
  taskId: string; tool: string; input: unknown; principal: TaskPrincipal;
  attempt: number;                           // 1 on first claim
}

export type TaskOutcome =
  | { kind: "completed"; result: ToolCallResult }   // includes tool errors (isError)
  | { kind: "failed"; code: number; message: string }; // infrastructure only

export interface TaskStore {
  /** Must not resolve before get(taskId) would succeed. Task ids from crypto.randomUUID() or 128 random bits. */
  create(params: CreateTaskParams): Promise<TaskView>;
  /** undefined for unknown, expired or foreign task: callers cannot tell which. */
  get(taskId: string, principal: TaskPrincipal): Promise<TaskView | undefined>;
  /** Records intent. false for unknown or foreign. Idempotent on terminal tasks. */
  cancel(taskId: string, principal: TaskPrincipal): Promise<boolean>;

  // Execution side. Called by the runner only; never reachable from a protocol handler.
  claim(taskId: string, lease: WorkerLease): Promise<ClaimedTask | undefined>;
  /** Extends the lease and optionally sets statusMessage. */
  heartbeat(taskId: string, lease: WorkerLease, patch?: { statusMessage?: string }):
    Promise<"ok" | "cancelled" | "lost">;
  /** Compare-and-set from "working" with a matching lease. false if already terminal or lease lost. */
  settle(taskId: string, lease: WorkerLease, outcome: TaskOutcome): Promise<boolean>;
  /** Delete expired records, inputs and results. Stores with native expiry may no-op. */
  sweep(nowMs?: number): Promise<number>;
}

export interface TaskExecutor {
  /** Resolves once the work is durably queued. Must not run the tool inside the caller's request. */
  submit(taskId: string): Promise<void>;
  start(run: TaskRunner): Promise<void>;
  stop(opts?: { drain?: boolean }): Promise<void>;
}
export type TaskRunner = (taskId: string) => Promise<void>;

/** Core-provided runner: steps 6-9 above. */
export function createTaskRunner<Ctx>(opts: {
  store: TaskStore;
  registry: ToolRegistry<AnyRouter, Ctx>;
  createTaskContext: (principal: TaskPrincipal, info: { taskId: string; tool: string }) => Ctx | Promise<Ctx>;
  workerId: string; leaseMs: number; heartbeatMs: number;
}): TaskRunner;
```

Notes:

- The four client-facing methods (`create`, `get`, `cancel`, plus a no-op `update`) line up with the SDK's `TaskStore`. A thin adapter can later hand our store to `TasksExtension`. I did not make `update` part of ours because `input_required` is out of scope; the protocol handler still has to acknowledge `tasks/update` (section 6.4).
- Store `ToolCallResult`, not MCP `CallToolResult`, so core stays protocol-agnostic. The mcp package maps it at read time (`ok: false` becomes `isError: true`).
- In-memory: `Map`, `setTimeout`-free expiry checked on read plus `sweep`, `crypto.randomUUID()` (global in Node 20, no dependency). In-process executor: a bounded concurrency queue that runs `run(taskId)` from a fresh macrotask. Documented as lost on restart.
- Redis/BullMQ (T3): queue payload is `{ taskId }` only, `jobId = taskId` for dedupe, `attempts: 1`. Expiry uses Redis `EXPIRE` plus store-side time, not the web server's clock.

### 6.3 How a worker rebuilds context safely

1. **Persist an identity, not a context.** `taskPrincipal(ctx)` is a new optional registry option. It must return JSON with `id`, optional `tenantId`, and small claims. The library rejects non-JSON values, a size over a cap (propose 4 KB), and `Request`/function values. It cannot detect a token someone puts in a string, so the docs say: store the subject, not credentials.
2. **Rebuild with a different hook.** `createTaskContext(principal, info)` is separate from `createContext`. Reusing `createContext` is unsafe because `TransportInfo` carries a `Request` the worker does not have, and HTTP-oriented factories read headers. A new `TransportInfo` variant would also break exhaustive `switch`es in user code, so I propose the separate hook, plus `CallOptions.transport: "task"` for tracing.
3. **Rebuild from fresh state.** The hook should reload the user, roles and org from your database by `principal.id`. A user disabled after task creation then fails at execution. If the hook throws or returns nothing, the task settles `completed` with an `UNAUTHORIZED` tool result.
4. **Call through the registry.** `registry.call(tool, input, ctx, ...)` re-runs policy and the whole tRPC middleware chain. The runner never touches `createCaller` or a procedure directly (`AGENTS.md` hard rule).
5. **No bearer pass-through.** If the procedure needs a downstream token, the worker hook must obtain its own (token exchange or service credential). The caller's token is never stored. State this limit in the docs.
6. **One context per job.** Not cached across jobs, no shared `process.env` reference.
7. **Tool and schema drift.** If a deploy removed or renamed the tool, `registry.call` returns `NOT_FOUND`. Optionally store a registry fingerprint (names + input-schema hash) and fail clearly on mismatch.
8. **Fix the context spread first.** `{ ...ctx, mcp }` (`registry.ts:217-221`) breaks class-instance contexts. That already affects HTTP users; it matters more when contexts come from a rebuild hook. Worth a separate fix, outside T0.

### 6.4 Problems and risks in `DURABLE_TASKS.md`

Ordered by importance. "Spec" refers to `tasks.md` 2026-07-28.

1. **Section 3 is stale on SDK support.** PR #2782 merged today (section 4). The instruction "Check for … an open SDK pull request" now has a definite answer, and the design should aim to adopt `TasksExtension` rather than write handlers.
2. **Task failures map the wrong way.** Spec: `failed` is only for JSON-RPC errors and "MUST NOT be used" for a tool result with `isError: true`, which must be `completed`. Our `ToolCallResult` errors (validation, auth, `TIMEOUT`, `CANCELLED`, `INTERNAL`) must therefore become `completed` + `isError: true`. `failed` is for infrastructure failure only (worker lost, TTL elapsed while working). Rule 4 should say this.
3. **Progress does not carry over.** Spec: `notifications/progress` and `notifications/message` "are not supported on tasks in general". `Task` has no progress field, only `statusMessage`. `ctx.mcp.progress` in task mode can only update `statusMessage` and `lastUpdatedAt`. The numeric `progress/total` is lost on this path. The doc claims progress as part of the starting point but never says what happens to it.
4. **Missing `-32021` behaviour.** Spec: a server "MUST NOT" return a task to a client that did not declare the extension, and if it cannot serve that client without one it "MUST" return `-32021`. `tasks/get|update|cancel` from a non-declaring client also MUST return `-32021`. `DURABLE_TASKS.md` covers only the first half. A `meta.mcp.task` tool that is task-only (hours-long) needs a `required` mode that returns `-32021` instead of silently holding a request open. Proposed values: `"optional" | "required"` (absent means off).
5. **Rule 1 should name the protocol error.** For `tasks/*`, unknown, expired and foreign tasks return JSON-RPC `-32602`, not a tool-level `NOT_FOUND` result (spec; `get` MUST). The uniform-denial idea is right; the error shape differs.
6. **Rule 5 (cancel) is stricter than the spec and has a hazard.** Spec: cancel is cooperative; terminal states never change; a task can end `completed` after an acknowledged cancel. Our compare-and-set `working -> cancelled` is allowed. But a mutation that already ran can be reported `cancelled`. Document it, and set `statusMessage` accordingly. Also: `notifications/cancelled` "MUST NOT" be used for tasks.
7. **Rule 6 versus BullMQ defaults.** BullMQ moves a stalled job back to waiting and re-processes it, up to `maxStalledCount` times, default 1 ([BullMQ docs: Stalled](https://docs.bullmq.io/guide/jobs/stalled), [Stalled Jobs](https://docs.bullmq.io/guide/workers/stalled-jobs)). So "mutations are not retried automatically" is false unless the runner's `claim` refuses a second claim and the worker is configured with `attempts: 1`. A job re-delivered after a crash must settle `failed` ("interrupted") for mutations. Retrying is only defensible for queries. This should be a rule, not a note, and T3's exit test must cover it.
8. **TTL semantics.** Spec: `ttlMs` is measured from creation and the server may fail and delete the task after it. A task that runs longer than its TTL loses its result before the client can read it. Define `execution timeout` (existing `timeoutMs`) separately from retention, and on settle extend `ttlMs` (the spec allows changes) so the result stays readable for a retention window. Rule 7 should say TTL is finite by our choice (the spec allows `null`).
9. **`tasks/update` must exist.** Section 7 puts `tasks/update` flows out of scope, but the spec requires an empty acknowledgement, `-32602` for unknown tasks, and ignoring unknown keys. Scope should say "acknowledge only".
10. **T1 exit is underspecified and mixes two jobs.** "All existing tests pass on server 2.x" can be met by a 2025-era-only server, which cannot serve Tasks. Split it: (a) package swap and codemod; (b) serve 2026-07-28 via `createMcpHandler` and `serveStdio`, with tests driven through `handler.fetch`. Also state whether 1.x is dropped. Nothing is published, so a hard switch is cheap now; dual support is not.
11. **T3 exit is ambiguous.** "Client gets a correct final status" after killing server and worker has different right answers for a queued task (completes after restart), a running query (may retry), and a running mutation (`failed`, per item 7). Specify each. Redis must run with persistence for the test to mean anything.
12. **Demand check comes too late.** Section 8 asks before T3, after T1 and T2 are built. T1 alone is a large migration. Move the check before T1, or make T1 stand on its own merit (SDK 2.x is the supported line either way).
13. **The pitch claim is unverified.** "`trpc-to-mcp` already does [basic conversion]" is plausible (npm shows `trpc-to-mcp` 2.0.0, last modified 2026-09-24, "Turn tRPC procedures into MCP tools") but I did not read its source or check whether it supports tasks. Section 8's "check whether `trpc-to-mcp` … has added it" is still open.
14. **Conflicts with other docs that section 1 asks to raise first:**
    - `AGENTS.md` section 2 lists four published packages; `@trpc-mcp/tasks-bullmq` is a fifth.
    - `AGENTS.md` section 2/3 and `ARCHITECTURE.md` section 2 name `@modelcontextprotocol/sdk` as the peer dependency; this changes with T1.
    - `PHASES.md` has no T0-T4. `AGENTS.md` section 1 says to work the next unchecked phase task.
    - `ARCHITECTURE.md` section 5, `API.md` "Long-running tools contract" and `PRD.md` non-goal "no hosted service" are unaffected, but section 5 needs a tasks section.
15. **Risk: HTTP handler leaks a server per request.** `http.ts` never closes `mcpServer` after `handleRequest`. Not a tasks blocker, but a durable-task polling client multiplies the request count. `createMcpHandler` may make this moot.
16. **Risk: no standalone stream.** The HTTP handler answers GET with 405, so `subscriptions/listen` and `notifications/tasks` are unavailable. Polling is the spec default, so this is acceptable. Say it.
17. **Unverified assumption in the doc's own table.** "Protocol handlers | mcp | Map the extension to core" assumes handlers are ours. If we adopt `TasksExtension`, the mcp package becomes an adapter from our store to the SDK's, and the "one deletable file" rule changes shape.

## 7. Decisions needed from you

| # | Decision | My recommendation |
|---|---|---|
| D1 | Handlers: hand-write now, wait for the SDK release containing `ext/tasks`, or pin a snapshot | Do T1 first. At T2, use the SDK extension if a release exists; otherwise one deletable file with an SDK-shaped `TaskStore` |
| D2 | T1: hard switch to server 2.x, or dual 1.x/2.x | Hard switch (nothing is published), serve both eras with `createMcpHandler` (`legacy: "stateless"`) and `serveStdio` |
| D3 | `meta.mcp.task` name and values | `task: "optional" \| "required"` |
| D4 | Failure mapping | Tool errors become `completed` + `isError`; `failed` only for infrastructure |
| D5 | Cancel semantics for a running mutation | Compare-and-set to `cancelled`, signal the worker, document that side effects may have happened |
| D6 | Retry policy | No automatic retry of mutations. Queries retried at most once, off by default |
| D7 | Demand check timing | Before T1 |
| D8 | Doc fixes: apply section 2 items 1-5 and 11-12 and add T0-T4 to `PHASES.md` | Yes, in the same change as T1, per `AGENTS.md` |

## 8. Method and limits

- Checks: commands above, run locally on Windows, Node 24.2.0. CI uses Node 20/22; I did not run those.
- Spec and SDK facts were fetched from the URLs shown on 2026-12-17. The GitHub PR page's rendered timeline was contradictory (Draft, Merged, Closed, Open), so I used the GitHub REST API for the PR state.
- 2.5.0 API facts come from its packed `.d.mts` files (exports, `setRequestHandler` overloads, `McpServerFactory`). Nothing was compiled against it.
- The `TaskStore` and `TaskExecutor` interfaces are proposals. No code was written to test them.
- I did not audit `packages/otel` beyond its tests, `apps/landing`, or `packages/test-utils`.
- Temporary files (an npm tarball extract and a test log) were created under `%TEMP%` and deleted.
