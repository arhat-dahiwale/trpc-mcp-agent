# API review (Phase 9, pre-freeze)

Written during the unattended run on 2026-12-19. Updated in run 2 (hardening, 2026-12-19): findings 1 to 4, 6 and 7 are fixed, finding 9 is deferred, and the freeze list below is rewritten to match the exports after those fixes. Updated in run 4 (release preparation, 2026-12-20): the task-quota exports from run 3 joined the experimental list. Nothing here is frozen yet: a human must approve the freeze list. Sizes come from `node scripts/bundle-size.mjs` (built ESM, minified, peers external).

## Proposed freeze list (stable for 1.0)

Every export of the five packages is in exactly one of the three lists below (stable, experimental, not proposed). Checked against each package's `src/index.ts` after run 2 task 1f, and again in run 4 with the TypeScript compiler's export list: 95 exports (core 73, mcp 11, tasks-bullmq 6, ai-sdk 3, otel 2), each in exactly one list.

| Package | Stable exports |
|---|---|
| `@trpc-mcp/core` | `createToolRegistry`, `resolveToolRegistry`, `ToolRegistry` (`definitions`, `list`, `resolve`, `call`, `router`), `ToolSource`, `RegistryOptions`, `McpMeta` (except `mcp.task`), `ToolDefinition` (except `task`), `ToolInfo`, `ToolAnnotations`, `ToolCallResult`, `ToolCallSuccess`, `ToolCallFailure`, `ToolCallError`, `ToolErrorCode`, `ToolPolicy`, `TransportInfo`, `CallOptions` (except `awaitProcedure`), `McpToolContext`, `McpProgressEvent`, `JsonSchema`, `ProcedureType`, `sanitizeError`, `ToolRegistryError`, `zodToJsonSchema`, `SchemaConversionOptions`, `mcpProcedure`, `callTool`, `ExposedToolNames`, `ToolInputForName`, `ToolPathForName`, `DotToUnderscore`, `defaultNameStrategy`, `MAX_TOOL_NAME_LENGTH`, `TOOL_NAME_PATTERN` |
| `@trpc-mcp/mcp` | `createMcpServer`, `serveStdio`, `createHttpHandler`, `McpServerOptions`, `McpServerIdentity` (except `tasks`), `HttpHandlerOptions`, `HttpAuthMode`, `TrpcMcpServer` |
| `@trpc-mcp/ai-sdk` | `toAiSdkTools`, `AiSdkToolsOptions` (including `createCallContext`), `AiSdkToolCall` |
| `@trpc-mcp/otel` | `withTracing`, `TracingOptions`, the span name `trpc-mcp.tool.call` and the attribute names listed in API.md |

Removed since run 1 (breaking, each with a changeset): `introspectRouter` (no longer exported), `meta.mcp.longRunning` and `ToolDefinition.longRunning`, `HttpHandlerOptions.suppressAuthWarning`. `McpServerOptions`, `HttpHandlerOptions` and `AiSdkToolsOptions` became type aliases (unions through `ToolSource`), so they can no longer be extended with `interface ... extends`.

Changed in run 3 (with a changeset): `ToolErrorCode` gained `"TOO_MANY_REQUESTS"`, the code of a reached task quota. Freezing `ToolErrorCode` freezes its members too: adding a code after 1.0 breaks exhaustive `switch`es, so a later code would need a major release.

## Experimental (tagged `@experimental` in TSDoc, may change in a minor)

Everything durable-task related. Run 2 added the `@experimental` tag to each of these in the source, and API.md and the README say so. The task quota from run 3 belongs here too: its four core exports are listed below (run 4 tagged `taskQuotaMessage`, the one that lacked the tag), and its options (`maxActiveTasksPerPrincipal` in `InMemoryTaskStoreOptions` and `RedisTaskStoreOptions`, `reconcileBatchSize` in `RedisTaskStoreOptions`) are fields of types already in this list.

| Package | Experimental exports |
|---|---|
| `@trpc-mcp/core` | `McpMeta.mcp.task`, `ToolTaskMode`, `ToolDefinition.task`, `CallOptions.awaitProcedure`, `TaskStore`, `TaskExecutor`, `TaskRunner`, `TaskPrincipal`, `TaskClaimValue`, `TaskView`, `TaskStatus`, `TaskOutcome`, `CreateTaskParams`, `CreateTaskContext`, `ClaimedTask`, `WorkerLease`, `HeartbeatResult`, `ReconcileResult`, `InMemoryTaskStore`, `InMemoryTaskStoreOptions`, `InProcessTaskExecutor`, `InProcessTaskExecutorOptions`, `createTaskRunner`, `TaskRunnerOptions`, `startTaskReconciler`, `ReconcilerOptions`, `TaskReconciler`, `normalizePrincipal`, `principalKey`, `MAX_PRINCIPAL_SIZE`, `TaskPrincipalError`, `assertValidTtl`, `DEFAULT_RETENTION_MS`, `INTERRUPTED_FAILURE`, `TaskQuotaExceededError`, `taskQuotaMessage`, `assertValidTaskQuota`, `DEFAULT_MAX_ACTIVE_TASKS_PER_PRINCIPAL` |
| `@trpc-mcp/mcp` | `McpServerIdentity.tasks`, `McpTasksOptions`, `DEFAULT_TASK_TTL_MS`, `DEFAULT_TASK_POLL_INTERVAL_MS` |
| `@trpc-mcp/tasks-bullmq` | the whole package: `RedisTaskStore`, `RedisTaskStoreOptions`, `RedisLike`, `BullMqTaskExecutor`, `BullMqTaskExecutorOptions`, `TaskJobData` |

Reason: the wire side is the SDK's `@modelcontextprotocol/server/ext/tasks`, itself marked experimental in 2.6.0 ("may change in a minor release while the extensions SEPs settle"). Run 2 (task 2) pinned the peer and dev ranges of `@modelcontextprotocol/server` and `/client` to `~2.6.0` (2.6.x patches only) so an SDK minor cannot change task behavior under a published release. Widen the range again once the SDK drops the experimental tag, after re-running the peer matrix against the new minor.

## Exported but not proposed for freeze (human decision before 1.0)

`pathMatchesGlob`, `pathMatchesGlobs`, `deriveAnnotations` and `isZodV4Schema` (core). Only core itself and its tests use them. Recommendation: stop exporting them before 1.0, as was done for `introspectRouter`, or freeze them on purpose. Run 2 left them exported: removing them is breaking and no task asked for it.

## Findings

Ordered by importance. "Breaking" means a change to a published signature. Each finding ends with its status after run 2.

1. **No way to pass a prebuilt registry to the adapters.** `createMcpServer`, `createHttpHandler`, `serveStdio` and `toAiSdkTools` each build their own registry from options. A registry wrapped with `withTracing` therefore cannot be used for MCP or AI SDK calls; the demo backend traces only playground and task-worker calls. Proposal (additive): accept `registry?: ToolRegistry<TRouter, Ctx>` in those options, used instead of building one.
   **Fixed** (`aa46451`): every adapter takes `registry` (exclusive with router options at the type level, through `ToolSource`); `createHttpHandler` and `serveStdio` build the registry once instead of per request; the demo traces MCP and chat calls.
2. **`ToolCallResult` is not a discriminated union.** `{ ok: boolean; data?; error? }` makes every consumer check `result.error?.code ?? "INTERNAL"`. Proposal (breaking, types only): `{ ok: true; data: unknown; durationMs } | { ok: false; error: { code; message }; durationMs }`. Do it before 1.0 or never.
   **Fixed** (`5a9d641`): `ToolCallSuccess | ToolCallFailure`; the other branch's field is typed `never`.
3. **`meta.mcp.longRunning` does nothing.** It is copied into `ToolDefinition` and read nowhere (T0 finding). Proposal: deprecate it in favour of `task`, or remove before 1.0.
   **Fixed** (`196890b`): removed from `McpMeta` and `ToolDefinition`.
4. **`introspectRouter` is public.** It exposes tRPC internals through our API, which makes a tRPC internals change a breaking change for us. Proposal: move it to an `/internal` subpath or stop exporting it.
   **Fixed** (`b02aaaf`): no longer exported. No `/internal` subpath, because nothing outside core used it.
5. **2025-era cancellation over stateless HTTP is not delivered** (same in SDK 1.x). Document prominently; a sessionful mode would fix it but is out of scope.
   **Open, documented**: API.md (protocol mapping, "cancellation") and the docs site concepts page. Sessionful HTTP is still out of scope.
6. **`createHttpHandler` auth warning is a source-code regex.** It fired on the demo backend, whose context does read auth (through Better Auth). Proposal: keep the warning, but say in the message how to silence it, or replace the heuristic with an explicit `auth: "none" | "custom"` option.
   **Fixed** (`c5471bd`): required `auth: "custom" | "none"`, checked at runtime (`TypeError`); the regex warning and `suppressAuthWarning` are gone.
7. **AI SDK context is per toolset, not per call.** Documented (T0), but easy to misuse in a server: one `toAiSdkTools` result shared across users would leak identity. Proposal: a `createContext`-per-`execute` option, or a louder TSDoc warning.
   **Fixed** (`06477f3`): both. `createCallContext(call)` builds the context once per `execute` (the tool list still comes from the toolset's context; a throwing factory fails closed with `UNAUTHORIZED`), and the TSDoc, README, API.md and docs site warn against sharing a toolset across users.
8. **`CallOptions.transport` is an open string.** Fine for tracing, but `"playground"` and `"task"` now appear in span attributes; document the known values.
   **Documented** (run 2, task 1g): API.md lists the values the packages set (`stdio`, `http`, `ai-sdk`, `task`) and says other strings come from the caller. The type stays open on purpose.
9. **`McpServerOptions.tasks.principal` is synchronous.** Fine for contexts that already hold the user; an async variant would need the SDK's principal hook to be async too (it is synchronous in 2.6.0).
   **Deferred** (run 2 decision): no change before 1.0. The SDK's hook is still synchronous in 2.6.0, and the handler already awaits `createContext` before the SDK asks for the principal, so async lookups belong in `createContext` and `principal(ctx)` only reads the result. Revisit if the SDK makes its hook async. Because `tasks` is experimental, this can change in a minor release.
10. **Package scope.** `@trpc-mcp/*` is unclaimed on npm (404 for `@trpc-mcp/core` and `@trpc-mcp/mcp` on 2026-12-17); the unscoped `trpc-mcp` is taken. The scope must be created before the first publish.
    **Open, needs a human**: create the npm scope.

## Bundle size (PRD: core < 15 KB min+gzip)

| Package | Entry | min | min+gzip |
|---|---|---|---|
| `@trpc-mcp/core` | everything | 17.06 KB | 6.23 KB |
| `@trpc-mcp/core` | `createToolRegistry` only | 9.41 KB | 3.69 KB |
| `@trpc-mcp/core` | `InMemoryTaskStore` only | 3.68 KB | 1.36 KB |
| `@trpc-mcp/mcp` | everything | 6.80 KB | 2.71 KB |
| `@trpc-mcp/ai-sdk` | everything | 0.63 KB | 0.40 KB |
| `@trpc-mcp/otel` | everything | 1.44 KB | 0.64 KB |
| `@trpc-mcp/tasks-bullmq` | everything | 7.85 KB | 2.44 KB |

Tree-shaking works (`sideEffects: false`, ESM): importing only the registry drops the task code and the Zod adapter paths that are not referenced.

Re-measured at the end of run 2 (after the hardening changes): core 17.26 KB / 6.31 KB min+gzip (`createToolRegistry` only 3.69 KB, `InMemoryTaskStore` only 1.44 KB), mcp 2.85 KB, ai-sdk 0.50 KB, otel and tasks-bullmq unchanged. Core stays under the 15 KB limit.

Re-measured in run 3 (task quota, batched reconcile): core 18.10 KB / 6.60 KB min+gzip (`createToolRegistry` only 3.71 KB, `InMemoryTaskStore` only 1.71 KB), mcp 3.00 KB, tasks-bullmq 3.09 KB, ai-sdk and otel unchanged.

## Peer-dependency matrix (local, 2026-12-19)

`node scripts/peer-matrix.mjs`: each cell pins one peer with a pnpm override, reinstalls, and runs typecheck + tests of the five published packages (Redis was up, so the Redis tests ran). Workspace files are restored afterwards.

| Cell | Resolved | Result | Tests |
|---|---|---|---|
| baseline | zod 4.6.7, @trpc/server 11.23.0, ai 7.0.161, MCP server/client 2.6.0, bullmq 6.5.4 | pass | 182 passed |
| zod-3 | zod 3.25.76 | pass | 182 passed |
| trpc-latest | @trpc/server 11.37.1 | pass | 182 passed |
| ai-latest | ai 7.1.14 | pass | 182 passed |
| bullmq-latest | bullmq 6.7.15 | pass | 182 passed |

Caveats: "latest" resolved one patch below the true latest for tRPC (11.37.2), ai (7.1.15) and BullMQ (6.7.16) because pnpm's minimum release age skips versions under a day old. The MCP SDK floor and latest are both 2.6.0 (the first release with `ext/tasks`), so there is no older MCP cell. Node 20 was not run locally (CI matrix covers it).

### Re-run in run 2 (2026-12-19, after pinning the MCP SDK to `~2.6.0`)

Same script, same cells, Redis up, on the run-2 code (tasks 1a to 1g). The test count grew from 182 to 201 with the new tests of task 1.

| Cell | Resolved | Result | Tests |
|---|---|---|---|
| baseline | zod 4.6.7, @trpc/server 11.23.0, ai 7.0.161, MCP server/client 2.6.0 (range `~2.6.0`), bullmq 6.5.4 | pass | 201 passed, 0 skipped, 0 failed |
| zod-3 | zod 3.25.76 | pass | 201 passed, 0 skipped, 0 failed |
| trpc-latest | @trpc/server 11.37.1 | pass | 201 passed, 0 skipped, 0 failed |
| ai-latest | ai 7.1.14 | pass | 201 passed, 0 skipped, 0 failed |
| bullmq-latest | bullmq 6.7.15 | pass | 201 passed, 0 skipped, 0 failed |

npm on 2026-12-19: `@modelcontextprotocol/server` and `/client` latest are still 2.6.0 (no 2.6.x patch, no 2.7), so `~2.6.0` and `^2.6.0` resolve to the same version today. The "latest" caveat above still applies (true latest: tRPC 11.37.2, ai 7.1.15, BullMQ 6.7.16). In run 2, Node 20 and Linux were covered by `pnpm ci:linux`.

**Node versions (run 3).** The packages now declare `engines: { node: ">=22" }`: Node 20 is end-of-life since 2026-04-30, and `ai` 7 and vitest 5 already required 22. The matrix cells above run on the host Node (24); Node 22 and 24 on Linux are covered by `pnpm ci:linux` and the GitHub Actions test matrix (22 and 24 × zod 3 and 4). Node 20 is no longer tested. Run 4 added Node 26 (the active LTS since 2026-10-28) to both, after `pnpm ci:linux --node 26` passed every step.

## Pack and publish dry run

`pnpm pack` and `pnpm publish --dry-run --no-git-checks` for every package: all exit 0. `workspace:*` is rewritten to `0.1.0`; `@trpc-mcp/core` has no `dependencies`. **Finding:** the tarballs held only `dist/` and `package.json`, with no README and no LICENSE (the repo had no LICENSE file although every package declares MIT). Fixed: root `LICENSE` (MIT, "trpc-mcp contributors"; the copyright holder needs human confirmation) copied into each package, plus a short README per package; a repacked `@trpc-mcp/mcp` now contains `LICENSE` and `README.md`. Sizes below are from before that fix (a few KB smaller).

| Tarball | Size |
|---|---|
| @trpc-mcp/core 0.1.0 | 78.6 KB (ESM + CJS + d.ts + source maps) |
| @trpc-mcp/mcp 0.1.0 | 24.8 KB |
| @trpc-mcp/otel 0.1.0 | 3.9 KB |
| @trpc-mcp/ai-sdk 0.1.0 | 3.8 KB |
| @trpc-mcp/tasks-bullmq 0.0.0 | 12.1 KB (the pending changeset bumps it to 0.1.0) |

## Release flow

- `.github/workflows/release.yml` (written, not run): Changesets action opens a "Version packages" PR; merging it runs `pnpm release` (`pnpm build && changeset publish`) with `NPM_CONFIG_PROVENANCE=true` and `id-token: write`.
- `.changeset/config.json`: `access` changed from `restricted` to `public` (scoped packages would otherwise publish as private) and `baseBranch` from the stale `overnight/phases-0-6` to `main`.
- Needs a human: create the `@trpc-mcp` npm scope, add `NPM_TOKEN` (or npm trusted publishing), approve the freeze list, then merge.
