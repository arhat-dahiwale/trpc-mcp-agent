# ARCHITECTURE.md

## 1. Overview

`trpc-mcp` sits between a user's existing tRPC router and any agent runtime. It never reimplements business logic or auth. It translates protocol shapes and delegates execution to tRPC.

```
                 ┌─────────────────────────────┐
 MCP client ───► │  @trpc-mcp/mcp              │
 (Claude, IDE)   │  stdio | Streamable HTTP    │──┐
                 └─────────────────────────────┘  │
                                                  ▼
                 ┌─────────────────────────────┐  ┌────────────────────────┐
 AI SDK app ───► │  @trpc-mcp/ai-sdk           │─►│  @trpc-mcp/core        │
 (streamText)    │  toAiSdkTools()             │  │  ToolRegistry          │
                 └─────────────────────────────┘  │  - introspect          │
                                                  │  - schema convert      │
                 ┌─────────────────────────────┐  │  - policy              │
                 │  @trpc-mcp/otel (wrapper)   │─►│  - call (createCaller) │
                 └─────────────────────────────┘  └───────────┬────────────┘
                                                              ▼
                                                  ┌────────────────────────┐
                                                  │ User's tRPC router     │
                                                  │ middleware → procedure │
                                                  └────────────────────────┘
```

## 2. Package responsibilities

| Package | Depends on | Responsibility |
|---|---|---|
| core | peer: `@trpc/server`, `zod` | Introspection, schema conversion, registry, policy, invocation, error mapping |
| mcp | core; peer: MCP SDK | Protocol adapters and transports |
| ai-sdk | core; peer: `ai` | `ToolSet` generation |
| otel | core; peer: `@opentelemetry/api` | Tracing wrapper |
| tasks-bullmq | core; peer: `bullmq` | Redis `TaskStore` and BullMQ `TaskExecutor` for durable tasks (experimental) |

Rules: adapters depend on core, never on each other. Core imports no adapter. Every adapter takes registry options or a prebuilt `registry` (`ToolSource`), so one wrapped registry (for example `withTracing`) can serve MCP, the AI SDK and task workers.

## 3. Core flow

### Registry creation (startup)
1. Read all procedures from the router (isolated in `introspect.ts`).
2. Filter to `meta.mcp.expose === true`, then apply `include` and `exclude`.
3. Derive tool names, detect collisions, and fail fast.
4. Convert input parsers to JSON Schema (Zod v3 or v4 adapter; v4 via `z.toJSONSchema` from the `zod` peer, v3 via the optional peer `zod-to-json-schema` loaded with `createRequire`). Output parsers are converted too when `.output()` is defined.
5. Derive annotations: query is read-only; mutation defaults to non-read-only; meta overrides.
6. Freeze the definitions.

Verified tRPC 11.23.0 internals: `router._def.procedures` is a flat record keyed by dotted path; procedures are async functions with `_def` (`type`, `inputs[]`, `output?`, `meta`) attached as own properties; the caller is a recursive proxy (a function), so path resolution must treat it as one.

### Tool call (runtime)
1. The transport builds a context via `createContext(transportInfo)`: stdio once per connection (cached), HTTP once per request, AI SDK once per `toAiSdkTools()` call (or a fixed `context` option) and shared by that toolset's calls, unless `createCallContext` builds one per tool call. The AI SDK tool list always comes from the toolset's context.
2. `policy(ctx, tool)` runs. Failure returns `NOT_FOUND`.
3. `router.createCaller(ctx)` is resolved (with an injected `mcp: { progress, signal }` fragment), and the procedure is called by path with the input.
4. tRPC runs its middleware chain and Zod validation.
5. The result or error is normalized to `ToolCallResult`.
6. The transport serializes it (MCP content or AI SDK result).

Note: the `mcp` fragment is injected on every call (progress is a no-op sink when no listener) — simpler and lets any procedure opt into progress dynamically.

## 4. Security model

- **Single source of truth:** all authz lives in tRPC middleware. Policy is an extra visibility filter, never a replacement.
- **Opt-in exposure:** nothing is visible by default.
- **List is not security:** `call` always re-runs policy.
- **Uniform denial:** denied and unknown both return `NOT_FOUND`.
- **Error sanitization:** only a mapped code and a safe message leave the process. Stacks and context never do. This covers tool results and the protocol level: a throwing `createContext`, a failing task store and a refused task principal all answer with fixed messages (see reports/run-2/SECURITY_REVIEW.md).
- **Tracing privacy:** inputs and outputs not recorded unless enabled.
- **HTTP transport:** requires the user to supply authentication in `createContext`. `createHttpHandler` requires an explicit `auth: "custom" | "none"` and throws without it, so an open endpoint is a visible choice in code. The library does not inspect the factory or authenticate anything itself.
- **DNS rebinding:** before anything else, `createHttpHandler` answers HTTP 403 when the `Host` header, or a browser's `Origin`, names a host outside `allowedHosts` or `allowedOrigins`. Both default to loopback, so a deployment on another name lists it (or passes `"any"`). This follows the MCP spec's Streamable HTTP security rules; the parsing is the SDK's `validateHostHeader` and `validateOriginHeader`.

## 5. Long-running tools

- Every call receives the `ctx.mcp` capability (injected by the registry, merged with user context).
- `ctx.mcp.progress(value, total?, message?)` emits MCP `notifications/progress` when the client supplied a progress token, and calls `onProgress` for the AI SDK path.
- `ctx.mcp.signal` is an `AbortSignal` linked to MCP cancellation and `timeoutMs`.
- In the example backend, `reports_generate` is a durable task (`meta.mcp.task: "optional"`) on `RedisTaskStore` and `BullMqTaskExecutor`; in task mode its progress becomes the task's `statusMessage`.

### Durable tasks (T2)

```
tools/call (2026-07-28, client declared io.modelcontextprotocol/tasks, tool has meta.mcp.task)
  1. registry.resolve(name, ctx)            policy; hidden/unknown -> normal NOT_FOUND result
  2. principal = tasks.principal(ctx)       JSON only, <= 4096 bytes; anonymous -> no task
  3. TasksExtension.create -> store.create  durable before the response; quota reached -> TOO_MANY_REQUESTS; other failure -> sanitized tool error
  4. executor.submit(taskId)                only the id travels; failure is repaired by the reconciler
  5. CreateTaskResult (resultType: "task")

runner (same or another process)
  6. store.claim(taskId, lease)             once-only (no retries)
  7. ctx = createTaskContext(principal)     never createContext; reload identity
  8. registry.call(..., { awaitProcedure }) policy + tRPC middleware again; heartbeat carries progress and cancel
  9. store.settle(taskId, lease, outcome)   compare-and-set from working
reconciler: re-submit never-claimed tasks; settle expired leases failed "Task interrupted"; delete expired tasks
            (Redis: one short script per ZSCAN batch of the working set)
```

```mermaid
sequenceDiagram
    participant C as MCP client
    participant S as MCP server
    participant T as TaskStore (Redis)
    participant W as Worker (BullMQ)
    C->>S: tools/call (+ tasks extension)
    S->>T: create(owner, input)
    S-->>W: submit { taskId }
    S-->>C: CreateTaskResult (taskId)
    W->>T: claim (once, lease)
    W->>W: createTaskContext(principal), registry.call
    W->>T: heartbeat (statusMessage, cancel)
    W->>T: settle (compare-and-set)
    C->>S: tasks/get taskId (later, any instance)
    S->>T: get(owner)
    S-->>C: completed + result
```

- Wire handling (`tasks/get|update|cancel`, `-32021`, `-32602`, era gating) is the SDK's `TasksExtension`; `packages/mcp/src/tasks.ts` adapts our `TaskStore` to the SDK store and is the only file that imports `ext/tasks`.
- With tasks on, each serving unit is an SDK `McpServer` (required by the extension API) whose low-level `server` carries our `tools/*` handlers. The context is built before the server, because the extension reads the principal synchronously.
- Core stays protocol-agnostic and dependency-free: stores `ToolCallResult`; mcp renders `CallToolResult` at read time.

## 6. Type inference strategy

- Phase 1 to 5: runtime-correct with loose types.
- Phase 6: `ExposedToolNames<TRouter>` derives the union of tool names from the router type, plus `ToolInputForName` (procedure input types) and a typed `callTool()` helper.
- **Verified constraint (@trpc/server 11.23.0):** a finalized procedure's `_def["meta"]` is typed `unknown` - meta literals do NOT survive into the router type, so `expose: true` cannot be read at the type level from plain procedures.
- **Chosen fallback (ARCHITECTURE.md section 6 option): `mcpProcedure()`** - an identity function at runtime that brands the procedure's type (`__mcpExposed`, and `__mcpName` when called with `{ name }`). Tool names are derived from the (flat, dotted) procedure record keys via a template-literal type mirroring the default naming strategy; `mcpProcedure(p, { name: "x" })` encodes `meta.mcp.name` overrides. Tradeoff: exposure must be declared twice (brand for types, `meta.mcp.expose` for runtime); mismatches are visible (branded-but-unexposed tools are missing from listings; exposed-but-unbranded tools lack type inference). Custom `nameStrategy` and `include`/`exclude` are invisible at the type level by design.
- No-input procedures infer `void` input (tRPC v11 behavior); `callTool` requires an explicit `undefined` argument for them.

## 7. Playground and example backend architecture

```
Browser
  ├─ REST: /api/tools, /api/tools/:name/call, /api/stats/*
  ├─ useChat → /api/chat (streamText + toAiSdkTools)
  └─ Socket.IO ◄── progress / live call log
              │ same origin
Playground server (Next.js custom server, apps/playground/server.ts)
  └─ rewrites /api/*, /mcp, /health, /socket.io/ to the backend; sets
     X-Forwarded-For from the connection and drops the client's value
              │
Express server
  ├─ /api/auth/* (Better Auth, orgs + roles)
  ├─ /trpc (app router, middleware: auth, org role; Better Auth rate-limits sign-in)
  ├─ /mcp (Streamable HTTP via createHttpHandler)
  ├─ Socket.IO + Redis adapter
  └─ BullMQ producer ──► Worker process (report generation)
              │
   PostgreSQL (Drizzle)     Redis     OTel Collector → Prometheus → Grafana
```

## 8. Build and release

- pnpm workspaces; Turborepo pipeline: `build → typecheck → test`.
- tsup per package: ESM + CJS + `.d.ts`; `exports` map with `types` first.
- Validate with `publint` and `@arethetypeswrong/cli` in CI.
- Changesets drive version PRs; publish job uses npm provenance.
- Supported runtime: Node 22 or later (`engines: >=22` in every package; Node 20 was dropped in run 3, it is end-of-life since 2026-04-30).
- CI (GitHub Actions, `ci.yml`), on every push and pull request: install with the frozen lockfile, typecheck, lint, test (Redis and Postgres service containers), build, check:publish and `pnpm smoke:tarballs` on Node 22, 24 and 26, plus `pnpm test:zod3` on each (all tests under Zod 3 except the demo backend's, whose Better Auth needs Zod 4). Publishing is `release.yml`, on `main` only, and it does nothing until npm credentials are configured.
- Local gates: `pnpm peer-matrix` (zod 3, latest tRPC, ai and BullMQ), `pnpm ci:linux` (all checks on Linux, Node 22, 24 and 26, real Redis and Postgres, in Docker), `pnpm smoke:tarballs` (the packed packages in a clean project, running the README).

## 9. Testing strategy

| Layer | Tool | What |
|---|---|---|
| Unit | Vitest | Naming, schema conversion, policy, error mapping |
| Type | Vitest `expectTypeOf` | Inference of tool names and inputs |
| Contract | Vitest + MCP SDK client | Full protocol round trips via in-memory transport |
| Integration | Vitest | Example router with middleware and auth contexts |
| Security | Vitest (`security.test.ts` in core, mcp, tasks-bullmq) | Negative tests: hidden tools, foreign and expired tasks, error leaks, oversized principals, tampered headers |
| Packaging | `pnpm smoke:tarballs` | The packed tarballs in a clean project, running the README |
| E2E | Playwright | Playground flows, role-based visibility, sign-in rate limit with a spoofed `X-Forwarded-For` |

## 10. Key decisions (ADR summary)

| # | Decision | Reason |
|---|---|---|
| 1 | Use `createCaller` for invocation | Reuses middleware; no duplicate authz |
| 2 | Opt-in exposure | Safer default for agent access |
| 3 | Peer deps for tRPC, Zod, MCP SDK, ai | Avoid duplicate installs and version skew |
| 4 | Fetch-style HTTP handler | Runs on Node, Bun, Deno, edge |
| 5 | `@opentelemetry/api` only | Users choose their exporter |
| 6 | No auth package | Context already carries identity |
| 7 | Isolate tRPC internals in one file | Contain breakage on tRPC changes |
| 8 | Serve both MCP protocol eras via the SDK's `createMcpHandler` / `serveStdio` (hard switch to `@modelcontextprotocol/server` 2.x) | 2026-07-28 is needed for the Tasks extension; nothing is published yet, so no 1.x compatibility is kept |
| 9 | Durable tasks are experimental; the MCP SDK peer is `~2.6.0` | The SDK's Tasks extension is experimental and may change in a minor |
| 10 | `createHttpHandler` requires `auth: "custom" \| "none"` | An open endpoint must be a visible decision, not the result of a guess about the context factory |
| 11 | `createHttpHandler` checks `Host` and `Origin` against loopback by default (run 6) | The MCP spec requires `Origin` validation against DNS rebinding; failing closed with a clear 403 is safer than a check that users must remember to add |
