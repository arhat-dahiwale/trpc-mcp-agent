# Phases

Each phase has a goal, tasks, and exit criteria. Do not start a phase until the previous exit criteria are met. Update the checkboxes and write an entry in LOGS.md after each session.

## Phase 0: Foundation
**Goal:** Working monorepo with CI.
- [x] Check npm for `trpc-mcp` and `@trpc-mcp` scope availability; decide final names (trpc-mcp taken; keeping @trpc-mcp/* working names — see LOGS.md)
- [x] pnpm workspace + Turborepo + shared tsconfig
- [x] ESLint, Prettier, Vitest base config
- [x] tsup config template (ESM + CJS + dts)
- [x] Changesets initialized
- [x] GitHub Actions: lint, typecheck, test, build (Node 20/22 until run 3, 22/24 in run 3, 22/24/26 since run 4)
- [x] `publint` and `attw` scripts

**Exit:** `pnpm build && pnpm test` green locally and in CI.

## Phase 1: Core
**Goal:** Router to tool registry.
- [x] Router introspection module (isolates tRPC `_def` access)
- [x] Zod v3/v4 to JSON Schema adapter
- [x] `McpMeta` type and `.meta()` integration
- [x] Naming strategy (`user.get` to `user_get`), collision detection
- [x] `createToolRegistry()`: `definitions`, `list`, include/exclude filters (there is no `get`; the policy-aware `resolve` was added in T2)
- [x] Invocation via `createCaller` (`registry.call`; there is no separate `invokeTool`)
- [x] Error mapping (TRPCError to safe tool error)
- [x] Unit tests + snapshot tests of JSON Schemas

**Exit:** A test router produces correct tool definitions, and invocation runs middleware. ✓ (55 tests pass under both zod 3.25.76 and zod 4.6.7)

## Phase 2: MCP adapter
**Goal:** Real MCP clients can call tools.
- [x] `createMcpServer()` using the MCP SDK
- [x] `serveStdio()`
- [x] `tools/list` and `tools/call` handlers backed by the registry
- [x] Annotations from procedure type
- [x] Contract test using an MCP SDK client over in-memory transport
- [x] Manual verification with MCP Inspector (automated instead: stdio demo spawned as a child process and driven by the SDK stdio client; Inspector is interactive and left for the human - see examples/stdio-demo/README.md)

**Exit:** Inspector lists and calls tools; contract tests pass. ✓ (13 contract tests + real stdio child-process round trip)

## Phase 3: AI SDK adapter
**Goal:** Same router as AI SDK tools.
- [x] `toAiSdkTools()` returning a `ToolSet`
- [x] Context creation: once per `toAiSdkTools()` call (or a fixed `context` option), shared by that toolset's tool calls. Per-request context means building the toolset per request; since run 2, `createCallContext` builds one per tool call.
- [x] Tests with a mock model in `generateText`

**Exit:** `streamText` calls a tool and gets a typed result. ✓ (9 tests incl. a real `generateText` tool loop with `MockLanguageModelV4`; streamText shares the same tool/execute path)

## Phase 4: Policy, HTTP transport, tracing
**Goal:** Production-shaped features.
- [x] Registry-level `policy(ctx, toolInfo)` filtering for list and call (built in Phase 1; HTTP/AI SDK adapters apply it)
- [x] Streamable HTTP handler (`(Request) => Promise<Response>`) with per-request context
- [x] Express, Hono, and Next.js route examples (all three tested with a 2026-07-28 client since run 2)
- [x] `@trpc-mcp/otel` spans and attributes
- [x] Security tests: hidden tools cannot be called, errors do not leak

**Exit:** HTTP example works with auth headers; spans visible in a local collector. ✓ (HTTP tested directly + via real SDK HTTP client over node:http; spans verified with InMemorySpanExporter; live collector left for the human - see examples)

## Phase 5: Long-running tools
**Goal:** Progress reporting for slow work.
- [x] Define the progress contract (`ctx.mcp.progress`)
- [x] MCP `notifications/progress` wiring
- [x] Cancellation via abort signal
- [x] BullMQ example procedure with progress (Docker Redis available: examples/bullmq-jobs tested against redis:8-alpine; contract stays BullMQ-independent)
- [x] Timeout configuration

**Exit:** Inspector shows progress for a 10s job; cancel works. ✓ (progress verified over real MCP stdio + in-memory transports, AI SDK onProgress, and BullMQ polling; cancellation verified at all three layers; the interactive Inspector run is left for the human - see examples/bullmq-jobs/README.md)

## Phase 6: Type inference
**Goal:** Typed tool names and inputs.
- [x] Infer a union of exposed tool names from the router type (via mcpProcedure brand fallback; meta literals are typed unknown in tRPC v11 - verified)
- [x] Typed `callTool(name, input)` helper for tests and clients
- [x] `expectTypeOf` test suite (typing.test-d.ts + @ts-expect-error negative tests in call-tool.test.ts)
- [x] Verify declarations (`attw`) after inference work (all 4 packages green on all resolution modes)

**Exit:** Typos in tool names fail at compile time. ✓ (callTool rejects unknown/hidden names and wrong inputs at compile time; README quickstart compiled and executed as examples/quickstart)

## Phase T0-T4: Durable tasks
See [DURABLE_TASKS.md](./DURABLE_TASKS.md). These run before Phase 7 so the demo shows durable tasks. Protocol: MCP Tasks extension `io.modelcontextprotocol/tasks` (spec 2026-07-28).

### T0: Audit and design
- [x] Run all checks, audit Phases 0-6 against code, read the spec, check SDK support ([`reports/run-0/T0_REPORT.md`](./reports/run-0/T0_REPORT.md))
- [x] Design approved (decisions D1-D8, 2026-12-17)

**Exit:** spec read, SDK support confirmed, docs checked against code, design approved. ✓

### T1: SDK v2 migration
- [x] Docs commit: T0-T4 in PHASES.md, DURABLE_TASKS.md corrected, T0 doc fixes
- [x] Test commit: Redis tests report skipped when Redis is down; http-express test in `pnpm test`
- [x] T1a: swap to `@modelcontextprotocol/server` 2.x (+ `client` dev dependency), update packages, examples, docs
- [x] T1b: serve 2026-07-28 via `createMcpHandler` and `serveStdio`; tests for both eras over HTTP and stdio, including cancellation
- [x] Changeset
- [ ] Demand check (D7, human). Run 5 did the desk research ([`reports/run-5/DEMAND_CHECK.md`](./reports/run-5/DEMAND_CHECK.md)): the general problem is well documented, demand from tRPC users is unproven, and two TypeScript libraries already make MCP Tasks durable. The two posts asking developers are drafted, not sent.

**Exit:** all existing tests pass on 2.x; both protocol eras tested over HTTP and stdio including cancellation; tool and error results unchanged.

### T2: Tasks in memory
- [x] Re-check SDK Tasks support (D1)
- [x] `TaskStore`, `TaskExecutor`, runner, in-memory store, in-process executor, `registry.resolve`
- [x] `meta.mcp.task: "optional" | "required"`, protocol handlers
- [x] Answer open design problems A and B

**Exit:** contract tests cover create, poll, complete, fail, cancel (queued, running query, running mutation), expiry, wrong-principal access, `-32021`, and a client without the extension. ✓ (core `tasks.test.ts` 27, mcp `tasks.test.ts` 17 over HTTP both eras + stdio)

### T3: Redis and BullMQ
- [x] `@trpc-mcp/tasks-bullmq` (Redis store with Lua scripts, BullMQ executor, restart test)

**Exit:** after killing and restarting server and worker: queued task completes with the same ID; running query is not retried; interrupted mutation settles `failed`. ✓ (`restart.test.ts`: SIGKILL server + worker, Redis container restarted with AOF, same ids; query and mutation `failed` "Task interrupted", run counters stay at 1)

### T4: Examples, docs, demo and release
- [x] examples/bullmq-jobs rewritten as a durable task example (polling pattern removed)
- [x] README "Durable tasks" section
- [ ] Demo and release fold into Phases 7 to 9

## Phase 7: Example backend and playground
**Goal:** Demo app.
- [x] Example backend (Express + tRPC + Drizzle + Postgres + Redis/BullMQ) - examples/backend, 15 tests (12 integration, 3 chat model selection)
- [x] Better Auth with orgs and roles (owner/admin/member/viewer, DATA.md visibility matrix)
- [x] Playground Next.js app: tool browser, form-based invocation, call log (apps/playground)
- [x] Chat panel using `useChat` with `toAiSdkTools` (scripted demo model by default; a real model when `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` is set, since run 2)
- [x] Socket.IO progress streaming (durable task progress + live call log)
- [x] ECharts latency and usage charts
- [x] Docker Compose for the whole thing (docker-compose.yml + docker/demo.Dockerfile)
- [x] Playwright E2E for core flows (5 tests: role visibility, form call + log, durable task over Socket.IO, chat, charts)

**Exit:** `docker compose up` gives a working demo with role-based tool visibility. ✓ (Playwright 5/5 against the compose stack on :3000)

## Phase 8: Docs and observability demo
- [x] Marketing landing page (apps/landing) — static Next.js export, cream/red/black theme, glassmorphism, Framer Motion, WebGL hero shader, 3D logo, favicon
- [x] Docs site (quickstart, concepts, recipes, API reference) - apps/docs, static export; API and architecture pages render API.md / ARCHITECTURE.md
- [x] OpenTelemetry + Prometheus + Grafana demo dashboards (compose profile `observability`, spanmetrics, provisioned dashboard)
- [x] Diagrams: architecture SVG in the README and docs site, Mermaid sequence diagram in ARCHITECTURE.md. No GIF (needs a human recording; the README's placeholder comment was removed in run 4)

## Phase 9: Release
- [ ] API review and freeze (review written: [`reports/run-1/API_REVIEW.md`](./reports/run-1/API_REVIEW.md) with a proposed freeze list; the freeze itself needs human approval)
- [x] Bundle size and treeshaking check (core 6.60 KB min+gzip after run 3, 6.23 KB in run 1, vs 15 KB limit; `pnpm size`)
- [x] Peer dependency range verification matrix (`pnpm peer-matrix`: zod 3/4, tRPC 11.37, ai 7.1, bullmq 6.7; all pass)
- [x] Changesets release PR flow (.github/workflows/release.yml; first run in run 7, [52674116790](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/52674116790))
- [x] Publish with provenance (run 7, 2026-12-30: PR #2 merged as `0963db3`, and the Release workflow published all five at 0.1.0; `npm view` shows SLSA v1 provenance from `release.yml` on `main` at `0963db3` for each. npm staged the publish, so each package also has a `0.0.0-stage` placeholder. See [`reports/run-7/RELEASE.md`](./reports/run-7/RELEASE.md). Runs 5 and 6 rehearsed it with [`reports/run-5/RELEASE_RUNBOOK.md`](./reports/run-5/RELEASE_RUNBOOK.md))
- [ ] Announce (GitHub release, MCP and tRPC communities) - draft in docs/ANNOUNCE.md; human posts

## Hardening (run 2, before release)
Report: [`reports/run-2/OVERNIGHT.md`](./reports/run-2/OVERNIGHT.md), security: [`reports/run-2/SECURITY_REVIEW.md`](./reports/run-2/SECURITY_REVIEW.md).
- [x] 1a. Adapters accept a prebuilt `registry` (API review finding 1); demo traces MCP and chat calls
- [x] 1b. `ToolCallResult` discriminated on `ok` (finding 2)
- [x] 1c. Remove `meta.mcp.longRunning` (finding 3)
- [x] 1d. `introspectRouter` off the package root (finding 4)
- [x] 1e. `createHttpHandler` explicit `auth` option, regex warning removed (finding 6)
- [x] 1f. Per-call context for `toAiSdkTools` + warnings (finding 7)
- [x] 1g. Finding 9 deferred; freeze list rewritten; durable-task exports tagged `@experimental`
- [x] 2. MCP SDK pinned to `~2.6.0`; peer matrix re-run (5/5 cells pass, 201 tests each)
- [x] 3. `pnpm ci:linux`: Node 20 and 22 on Linux with real Redis and Postgres (all steps pass on both; fixed: turbo dropped `REDIS_URL`/`DATABASE_URL`)
- [x] 4. `pnpm smoke:tarballs`: clean-room install of the packed packages (14/14 checks; README install lines and the durable-task snippet fixed)
- [x] 5. 2026-07-28 client and cross-user task tests for the Hono, Express and Next examples (in-memory `report` task in each; Next gets vitest)
- [x] 6. Security review with negative tests (28 new tests; S1-S4 fixed, S6, S12, S13, S15 open: see the review)
- [x] 7. Docs match the code; optional real chat model; CONTRIBUTING, SECURITY, issue templates (no API key on this machine: only the scripted model ran)

## Final run (run 3, before release)
Report: [`reports/run-3/OVERNIGHT.md`](./reports/run-3/OVERNIGHT.md).
- [x] 1. `docker compose up --build` and the Playwright E2E suite: no regression from run 2 (5/5; MCP endpoint checked with the SDK client); a first-load flake fixed with a warm-up step
- [x] 2. Per-principal task quota in both stores (default 10, `TOO_MANY_REQUESTS`); Redis reconcile in bounded ZSCAN batches (20,000 tasks: longest script 12 ms, was 135 ms); README "Known limitations"
- [x] 3. Node 22+ (engines `>=22` in the root and all 5 packages; CI and `ci:linux` run 22 and 24; docs, landing page, peer-matrix text)
- [x] 4. PHASES.md, API.md and the docs site match the code (all 95 package exports documented; stale PHASES items and three garbled ✓ marks fixed; landing lists all 5 packages)

## Release preparation (run 4)
Report: [`reports/run-4/OVERNIGHT.md`](./reports/run-4/OVERNIGHT.md).
- [x] 1a. S16: the playground server sets `X-Forwarded-For` from the connection and drops the client's value; E2E test that a spoofed header no longer bypasses the sign-in rate limit
- [x] 1b. Freeze list covers the task-quota exports; `taskQuotaMessage` tagged `@experimental` (95 exports, each in exactly one list)
- [x] 1c. `pnpm ci:linux --node 26` passed (Node 26.15.1, all six steps, 307 tests, 0 skipped), so CI and `ci:linux` now run 22, 24 and 26
- [x] 2. Secret scan of the history and working tree (gitleaks 8.30.1 over all refs and the tree: no leaks); no tracked env files, build output or files over 5 MB
- [x] 3. Repository hygiene: 10 unused dependency entries and 5 dead test aliases removed (knip, reviewed by hand); no file needed deleting (every knip "unused file" is spawned by a test or named in a doc)
- [x] 4. Repository files: LICENSE holder, SECURITY.md, CODE_OF_CONDUCT.md, SUPPORT.md, templates, CODEOWNERS, Dependabot, `.gitattributes`, `.editorconfig`, package metadata for provenance, README badge
- [x] 5. Private vulnerability reporting enabled (`PUT .../private-vulnerability-reporting` 204; `GET` returns `{"enabled":true}`)
- [x] 6. CI on every branch and on pull requests (Redis and Postgres services, smoke test, Node 22/24/26, Zod 3 tests); release workflow on `main` only, skipping cleanly without npm credentials; actions pinned to commit SHAs
- [x] 7. Pushed `overnight/release-prep`, draft PR [#2](https://github.com/arhat-dahiwale/trpc-mcp-agent/pull/2) to `main`, CI green after one fix cycle (zod 3 job excluded the demo backend, whose Better Auth needs zod 4)
- [x] 8. Final push with the report

## Release preparation, follow-up (run 4, 2026-12-27/28)
Report: [`reports/run-4/OVERNIGHT.md`](./reports/run-4/OVERNIGHT.md#follow-up-run).
- [x] 1. Next.js 16.5.3 in the playground, landing page and docs site (S15 fixed there; `examples/http-next` still pins 16.1.1); the S16 fix re-checked on 16.5.3
- [x] 2. First release as 0.1.0: the 16 pending changesets deleted, `@trpc-mcp/tasks-bullmq` at 0.1.0, a first-release section in the root and package READMEs; a merge to `main` with no pending changesets publishes the five packages (changesets action and CLI sources, `changeset publish-plan`; `release.yml` changed in its header comment only)
- [x] 3. All checks uncached (307 tests, 0 skipped), smoke:tarballs 14/14, Playwright 6/6 on the rebuilt compose stack, gitleaks clean, pushed, CI green on the first try (12 jobs)

## Release preparation, second follow-up (run 4, 2026-12-28)
Report: [`reports/run-4/OVERNIGHT.md`](./reports/run-4/OVERNIGHT.md#second-follow-up-run).
- [x] 1. Provenance: `release.yml` sets `PNPM_CONFIG_PROVENANCE`, which pnpm 12 reads (docs, installed help, source at v12.31.0); `NPM_CONFIG_PROVENANCE` and `publishConfig.provenance` were ignored. Local dry runs pass with it; a dry run never signs, so the first publish is the first test of signing
- [x] 2. pnpm 12.31.0 in `packageManager`, which CI, `ci:linux` and the Dockerfile read
- [x] 3. Next.js 16.5.3 in `examples/http-next` (S15 fixed), hono 4.13.28, cross-spawn 7.1.2; `pnpm audit --prod` down to 1 moderate (semver through bullmq)
- [x] 4. Landing footer fixed; corrected PR #2 description written into the report (no signed-in GitHub access to edit it)
- [x] 5. All checks uncached (307 tests, 0 skipped), smoke:tarballs 14/14, `ci:linux` on Node 22, 24 and 26, Playwright 6/6, gitleaks clean, pushed, CI green on the first try (12 jobs)

## Release preparation, run 5 (2026-12-29)
Report: [`reports/run-5/OVERNIGHT.md`](./reports/run-5/OVERNIGHT.md), on the branch `overnight/run-5-reports`.
- [x] 1. The machine's global pnpm is 12.31.0 (both installs were 12.8.1); the repository pin is unchanged
- [x] 2. Adversarial review of core, mcp and tasks-bullmq ([`CODE_REVIEW.md`](./reports/run-5/CODE_REVIEW.md)). Two BLOCKING findings fixed, each with a failing test first:
  - B1: a result `JSON.stringify` cannot serialize no longer leaks the serializer's message (235f579);
  - B2: `RedisTaskStore` refuses retention and TTL values Redis cannot use as an expiry (81a92ec).
  - 14 non-blocking and 2 informational findings are listed for the human.
- [x] 3. Demand check and npm names ([`DEMAND_CHECK.md`](./reports/run-5/DEMAND_CHECK.md)): all five names unclaimed; competitors flagged; drafts not posted
- [x] 4. PR #2 description replaced through the REST API (HTTP 200; still a draft)
- [x] 5. Release rehearsal on 81a92ec:
  - uncached checks (313 tests, 0 skipped), `smoke:tarballs` 14/14, `ci:linux` on Node 22, 24 and 26, and Playwright 6/6;
  - CI green on the first try (12 jobs);
  - gitleaks clean; five E404 on npm; `release.yml` checked and its skip path run;
  - `NPM_TOKEN` absent; the publish command passes as a dry run.
- [x] 6. Release runbook with a self-contained post-token prompt ([`RELEASE_RUNBOOK.md`](./reports/run-5/RELEASE_RUNBOOK.md))

## Pre-release fixes, run 6 (2026-12-29)
Report: [`reports/run-6/OVERNIGHT.md`](./reports/run-6/OVERNIGHT.md).
- [x] 1. `overnight/release-prep` fast-forwarded to `overnight/run-5-reports` (0896cf8) and pushed; the run-5 reports are part of PR #2
- [x] 2. N1: a task whose BullMQ job failed before its claim is re-submitted instead of staying `working` (3b41e2e; real Redis and BullMQ tests, failing first; no task is claimed twice)
- [x] 3. N5: `createHttpHandler` `allowedHosts` and `allowedOrigins`, loopback by default, 403 with a fixed message (09aa539); spec and SDK 2.6.0 verified first; documented in API.md, the READMEs and the docs site
- [x] 4. Positioning: the READMEs, the landing hero and `docs/ANNOUNCE.md` lead with the tRPC adapter, mark durable tasks experimental, and compare with `trpc-to-mcp`, `@upstash/mcp-toolkit` and `mcp-durable-tasks` (1f1288e)
- [x] 5. N2 to N4, N6 to N12 and N14 fixed with failing tests first; N13 and N15 listed in the README's "Known limitations"
- [x] 6. All checks uncached (338 tests, 0 skipped), `smoke:tarballs` 14/14, `ci:linux` on Node 22, 24 and 26, Playwright 6/6, gitleaks clean, CI green with no fix cycle (12 jobs), PR #2 description replaced; core 6.94 KB min+gzip

## First release, run 7 (2026-12-30)
Report: [`reports/run-7/RELEASE.md`](./reports/run-7/RELEASE.md), on the branch `overnight/run-7-reports`.
- [x] 1. Gate checks G1 to G10 on `4e0e684`: all pass (head, report-only diff since 29894c4, PR state, CI 52564144408 and 52564156591, `main` at 217dca8, no changesets, versions and five E404, `NPM_TOKEN` by name, `release.yml`, gitleaks)
- [x] 2. PR #2 already ready for review (the owner, 03:18 UTC); recheck clean
- [x] 3. Merged as a merge commit with `--match-head-commit`: `0963db3`, parents 217dca8 and 4e0e684
- [x] 4. Release run 52674116790 green (credentials found, five published, five tags); CI 52674116689 on `main` green
- [x] 5. Verified from npm: 0.1.0 and SLSA v1 provenance on all five, `@trpc-mcp/core` "0.1.0" in the dependents, tags on `0963db3`, clean install with ESM and CommonJS imports, `npm audit signatures` (120 signed, 57 attested), the quickstart over stdio in both eras
- [x] 6. Report, LOGS.md, this section

## Backlog
- tRPC subscriptions
- MCP resources and prompts helpers
- OAuth helper recipes for HTTP transport
- A global cap on stored tasks, and paged reads in custom stores (the per-principal quota landed in run 3)
- CLI: `npx trpc-mcp inspect ./router.ts`