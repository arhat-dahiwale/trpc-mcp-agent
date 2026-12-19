# OVERNIGHT.md

Unattended run on branch `overnight/durable-tasks-demo` (from `t1/sdk-v2`). Nothing was pushed, merged, tagged or published.

## Summary

_(written at the end of the run)_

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
| Phase 9 Release preparation | done (prep only) | (phase 9 commit) | API_REVIEW.md (freeze proposal + 10 findings); core 6.23 KB min+gzip (< 15 KB); peer matrix 5/5 cells pass (182 tests each); release workflow with provenance written; pack + publish --dry-run pass for all 5 packages; LICENSE/README were missing from tarballs, fixed; ANNOUNCE draft. | Approve the freeze list; confirm the LICENSE copyright holder; create the @trpc-mcp npm scope + NPM_TOKEN or trusted publishing; publish; post the announcement. |
