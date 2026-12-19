# API review (Phase 9, pre-freeze)

Written during the unattended run on 2026-12-19. Nothing here is frozen yet: a human must approve the freeze list. Sizes come from `node scripts/bundle-size.mjs` (built ESM, minified, peers external).

## Proposed freeze list (stable for 1.0)

| Package | Exports |
|---|---|
| `@trpc-mcp/core` | `createToolRegistry`, `ToolRegistry` (`definitions`, `list`, `resolve`, `call`, `router`), `RegistryOptions`, `McpMeta` (except `task`), `ToolDefinition`, `ToolInfo`, `ToolAnnotations`, `ToolCallResult`, `ToolErrorCode`, `ToolPolicy`, `TransportInfo`, `CallOptions` (except `awaitProcedure`), `McpToolContext`, `McpProgressEvent`, `JsonSchema`, `ProcedureType`, `sanitizeError`, `ToolRegistryError`, `zodToJsonSchema`, `SchemaConversionOptions`, `mcpProcedure`, `callTool`, `ExposedToolNames`, `ToolInputForName`, `ToolPathForName`, `DotToUnderscore`, `defaultNameStrategy`, `MAX_TOOL_NAME_LENGTH`, `TOOL_NAME_PATTERN` |
| `@trpc-mcp/mcp` | `createMcpServer`, `serveStdio`, `createHttpHandler`, `McpServerOptions` (except `tasks`), `HttpHandlerOptions`, `TrpcMcpServer` |
| `@trpc-mcp/ai-sdk` | `toAiSdkTools`, `AiSdkToolsOptions` |
| `@trpc-mcp/otel` | `withTracing` and its options, span name and attribute names |

## Experimental (ship as `@experimental`, may change in a minor)

Everything durable-task related: `meta.mcp.task`, `ToolDefinition.task`, `CallOptions.awaitProcedure`, `TaskStore`, `TaskExecutor`, `TaskPrincipal`, `TaskView`, `TaskOutcome`, `InMemoryTaskStore`, `InProcessTaskExecutor`, `createTaskRunner`, `startTaskReconciler`, `normalizePrincipal`, `principalKey`, `McpServerOptions.tasks`, and all of `@trpc-mcp/tasks-bullmq`.

Reason: the wire side is the SDK's `@modelcontextprotocol/server/ext/tasks`, itself marked experimental in 2.6.0 ("may change in a minor release while the extensions SEPs settle"). Our peer range `^2.6.0` accepts those minors; consider `~2.6.0` until the SDK drops the experimental tag.

## Findings

Ordered by importance. "Breaking" means a change to a published signature.

1. **No way to pass a prebuilt registry to the adapters.** `createMcpServer`, `createHttpHandler`, `serveStdio` and `toAiSdkTools` each build their own registry from options. A registry wrapped with `withTracing` therefore cannot be used for MCP or AI SDK calls; the demo backend traces only playground and task-worker calls. Proposal (additive): accept `registry?: ToolRegistry<TRouter, Ctx>` in those options, used instead of building one.
2. **`ToolCallResult` is not a discriminated union.** `{ ok: boolean; data?; error? }` makes every consumer check `result.error?.code ?? "INTERNAL"`. Proposal (breaking, types only): `{ ok: true; data: unknown; durationMs } | { ok: false; error: { code; message }; durationMs }`. Do it before 1.0 or never.
3. **`meta.mcp.longRunning` does nothing.** It is copied into `ToolDefinition` and read nowhere (T0 finding). Proposal: deprecate it in favour of `task`, or remove before 1.0.
4. **`introspectRouter` is public.** It exposes tRPC internals through our API, which makes a tRPC internals change a breaking change for us. Proposal: move it to an `/internal` subpath or stop exporting it.
5. **2025-era cancellation over stateless HTTP is not delivered** (same in SDK 1.x). Document prominently; a sessionful mode would fix it but is out of scope.
6. **`createHttpHandler` auth warning is a source-code regex.** It fired on the demo backend, whose context does read auth (through Better Auth). Proposal: keep the warning, but say in the message how to silence it, or replace the heuristic with an explicit `auth: "none" | "custom"` option.
7. **AI SDK context is per toolset, not per call.** Documented (T0), but easy to misuse in a server: one `toAiSdkTools` result shared across users would leak identity. Proposal: a `createContext`-per-`execute` option, or a louder TSDoc warning.
8. **`CallOptions.transport` is an open string.** Fine for tracing, but `"playground"` and `"task"` now appear in span attributes; document the known values.
9. **`McpServerOptions.tasks.principal` is synchronous.** Fine for contexts that already hold the user; an async variant would need the SDK's principal hook to be async too (it is synchronous in 2.6.0).
10. **Package scope.** `@trpc-mcp/*` is unclaimed on npm (404 for `@trpc-mcp/core` and `@trpc-mcp/mcp` on 2026-12-17); the unscoped `trpc-mcp` is taken. The scope must be created before the first publish.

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
