# OVERNIGHT.md

Unattended run on branch `overnight/durable-tasks-demo` (from `t1/sdk-v2`). Nothing was pushed, merged, tagged or published.

## Summary

Every task in the brief is done; none blocked or skipped. Publishing, the API freeze, the README GIF and the announcement are left for a human, as the brief says.

- **T2:** `@modelcontextprotocol/server` 2.6.0, published during the run (2026-12-17 18:55 UTC), exports `ext/tasks`. Durable tasks use the SDK's `TasksExtension` for the wire protocol, with our core `TaskStore` behind it. The adapter lives in one file, `packages/mcp/src/tasks.ts`.
- **T3:** the new `@trpc-mcp/tasks-bullmq` survives a hard kill of server and worker, plus a Redis restart. Tests: real processes, same task ids, nothing run twice.
- **T4:** `examples/bullmq-jobs` is now a durable-task example, and the README has a "Durable tasks" section.
- **Phase 7:** the demo app (Express + tRPC + Drizzle + Better Auth roles + durable tasks + Socket.IO + chat; Next.js playground with ECharts) works under `docker compose up`. Playwright passes 5/5 against it.
- **Phase 8:** docs site, OpenTelemetry to Prometheus to Grafana dashboard, diagrams.
- **Phase 9:** API review, bundle size, peer matrix, release workflow, pack and dry-run publish, announcement draft. Fixed missing LICENSE/README in the tarballs.

### Final checks (uncached, `turbo run <task> --force`, Node 24.2.0, Windows, Redis + Postgres up)

| Check | Result |
|---|---|
| typecheck | 21/21 tasks pass |
| lint | 16/16 tasks pass; `prettier --check .` clean |
| test | 18/18 tasks pass: 221 tests, 0 failed, 0 skipped (core 102, mcp 58, examples-backend 11, ai-sdk 10, docs 10, landing 9, tasks-bullmq 7, otel 5, bullmq-jobs 3, playground 2, http-hono 2, quickstart 1, http-express 1) |
| build | 8/8 tasks pass |
| check:publish | 13/13 tasks pass (publint + attw: "No problems found" for all 5 packages) |
| Playwright E2E | 5/5 against `docker compose up` (run before the final checks; needs the stack running) |

Without Redis/Postgres, the Redis- and Postgres-backed suites report **skipped**: tasks-bullmq, bullmq-jobs, and examples-backend. Start the local containers with `docker start trpc-mcp-redis trpc-mcp-postgres`; I stopped them at the end of the run.

### What a human must do

1. Review the branch `overnight/durable-tasks-demo` (nothing pushed). It contains T1 (`t1/sdk-v2`) plus this run.
2. Decide on the SDK risk: the Tasks extension in `@modelcontextprotocol/server` 2.6.0 is `@experimental` and was hours old at adoption. Consider pinning `~2.6.0` ([API_REVIEW.md](./API_REVIEW.md)).
3. Approve or adjust the API freeze list in [API_REVIEW.md](./API_REVIEW.md), especially finding 1 (adapters cannot take a prebuilt or traced registry) and finding 2 (`ToolCallResult` should become a discriminated union before 1.0).
4. Confirm the LICENSE copyright holder ("trpc-mcp contributors" is a placeholder).
5. Release: create the `@trpc-mcp` npm scope, add `NPM_TOKEN` (or npm trusted publishing), merge, and let `.github/workflows/release.yml` publish. Nothing was published; only `--dry-run` ran.
6. Run the interactive MCP Inspector against `examples/bullmq-jobs` and the demo `/mcp` (automated equivalents passed).
7. Record the README GIF (placeholder in README.md), and look over the playground UI and the Grafana dashboard.
8. Post the announcement (draft in docs/ANNOUNCE.md).
9. The demand check (D7) from T1 is still open.

### Environment notes

- Host ports 3001 and 9090 are used by other projects' containers on this machine, so I left them alone. The compose backend is not published (the playground on :3000 proxies `/api`, `/mcp`, `/socket.io`); Prometheus maps to :9091 and Grafana to :3300.
- Docker images built locally: `trpc-mcp-demo-backend`, `trpc-mcp-demo-playground`. Compose volumes `pgdata` and `redisdata` are kept. Playwright's Chromium is in the user cache.
- Unattended decisions are listed per session in LOGS.md (Sessions 6-12).

## Tasks

| Task | Status | Commit | Verified | Human still needs to |
|---|---|---|---|---|
| T2 Tasks in memory | done | 74b9538 | core 102 tests (27 task tests), mcp 58 tests (17 task contract tests: HTTP both eras + stdio child process), ai-sdk 10; typecheck + lint clean | Review the adoption of the experimental SDK `TasksExtension` (2.6.0, published hours before this run) |
| T3 Redis and BullMQ | done | 8de3baa | `@trpc-mcp/tasks-bullmq`: 6 Redis store tests + restart test with real processes (SIGKILL server and worker, Redis container restarted with AOF): queued task completes with the same id; running query and mutation settle failed "Task interrupted"; run counters stay at 1. Ran 3 times, stable. | CI now has a Redis service (written, not run on a remote). Review the Lua scripts. |
| T4 Examples and docs | done | 68d679d | examples/bullmq-jobs rewritten: 3 tests against real Redis + BullMQ (task path, cross-user -32602, extension-less client still gets progress); the real stdio server.ts driven by an SDK client with the tasks extension: task created and completed (Inspector-equivalent). README "Durable tasks" section. | Interactive MCP Inspector run of examples/bullmq-jobs (command in its README). |
| Phase 7.1-7.2 Backend + Better Auth | done | eb5d5d6 | examples/backend: 11 integration tests on real Postgres 17 + Redis 8 (role matrix x4, MCP bearer + durable task, REST task + Socket.IO, chat stream, audit log without tool I/O). | Swap the scripted demo chat model for a real provider if wanted. |
| Phase 7.3-7.6, 7.8 Playground, chat, Socket.IO, charts, E2E | done | 77c2605 | apps/playground: typecheck/lint/2 unit tests/next build; Playwright 5/5 against a live stack (role visibility for viewer/member/admin, form call + live call log, durable task progress over Socket.IO to completed, chat tool call + role refusal, both ECharts canvases). | Visual review of the UI (functional, minimal styling). |
| Phase 7.7 Docker Compose (Phase 7 exit) | done | 40500f4 | `docker compose up --build`: postgres, redis (AOF), migrate+seed, backend, worker, playground all healthy; Playwright 5/5 against http://localhost:3000 including role-based tool visibility. | Run `docker compose up --build` once yourself; set BETTER_AUTH_SECRET beyond a local demo. |
| Phase 8 Docs site, observability, diagrams | done | 55ccc2a | apps/docs: 10 tests + static build (8 pages, API/ARCHITECTURE rendered from the repo). `--profile observability`: spans -> collector spanmetrics -> Prometheus (:9091) -> Grafana (:3300); all 5 dashboard queries return data. SVG + Mermaid diagrams. | Record the README GIF (placeholder in README). Look at the Grafana dashboard. |
| Phase 9 Release preparation | done (prep only) | 9a12a55 | [API_REVIEW.md](./API_REVIEW.md) (freeze proposal + 10 findings); core 6.23 KB min+gzip (< 15 KB); peer matrix 5/5 cells pass (182 tests each); release workflow with provenance written; pack + publish --dry-run pass for all 5 packages; LICENSE/README were missing from tarballs, fixed; ANNOUNCE draft. | Approve the freeze list; confirm the LICENSE copyright holder; create the @trpc-mcp npm scope + NPM_TOKEN or trusted publishing; publish; post the announcement. |
