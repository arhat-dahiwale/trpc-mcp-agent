# OVERNIGHT.md (run-2)

Branch `overnight/durable-tasks-demo`. Nothing pushed, merged, tagged or published.

## Summary

Run reports moved from the repo root into `reports/`, links fixed, and the convention recorded in AGENTS.md. No `SECURITY_REVIEW.md` yet: this run's brief named it but included no security-review task. (It was written later in run 2, in the hardening run: see [Hardening tasks](#hardening-tasks).)

## Tasks

| Task | Status | Commit | Verified | Human still needs to |
|---|---|---|---|---|
| Move reports with `git mv` (own commit) | done | 6255dde | `git show --stat`: three pure renames (0 lines changed): `OVERNIGHT.md` and `API_REVIEW.md` to `reports/run-1/`, `T0_REPORT.md` to `reports/run-0/` | - |
| Fix links and paths to the old locations | done | 1c4800e | grep for `OVERNIGHT.md`, `T0_REPORT`, `API_REVIEW` outside `reports/` and LOGS.md finds only new paths. Fixed: `.github/workflows/release.yml`, DURABLE_TASKS.md, PHASES.md, `examples/backend/src/infra.ts`, and links inside `reports/run-1/OVERNIGHT.md`. README, AGENTS.md, the docs site, docs/ANNOUNCE.md, scripts and tests had no references. LOGS.md past entries are left as written (append-only); Session 14 records the moves. | - |
| `reports/README.md` and the AGENTS.md rule | done | 1c4800e | one line per run with links; AGENTS.md section 1 step 5 | - |
| SECURITY_REVIEW.md | done later, in the hardening run (task 6) | 09ff5c6 | [SECURITY_REVIEW.md](./SECURITY_REVIEW.md) | see "What a human must still do" below |

## Hardening tasks

Unattended run on 2026-12-19. Branch `overnight/hardening`, created from `overnight/durable-tasks-demo` at `1c4800e`; 15 commits, the last one being the commit that adds this section. Nothing pushed, merged, tagged or published. The decisions made without asking are listed in LOGS.md, Session 15. No task failed three times, so none is marked blocked.

### Tasks

| Task | Status | Commit | Verified |
|---|---|---|---|
| Report gaps (commit hashes, LOGS Session 14) | done | f401440 | docs only |
| 1a. Adapters accept a prebuilt `registry` (finding 1) | done | aa46451 | `registry-option.test.ts`, ai-sdk prebuilt-registry test; the demo traces MCP, chat, playground and task calls (backend span test) |
| 1b. `ToolCallResult` discriminated on `ok` (finding 2) | done | 5a9d641 | `result.test-d.ts` |
| 1c. `meta.mcp.longRunning` removed (finding 3) | done | 196890b | `meta.test-d.ts` |
| 1d. `introspectRouter` off the package root (finding 4) | done | b02aaaf | `exports.test.ts` |
| 1e. `createHttpHandler` requires `auth: "custom" \| "none"`; regex warning removed (finding 6) | done | c5471bd | TypeError for missing or unknown mode, no `console.warn` for either mode, open endpoint still runs middleware |
| 1f. `toAiSdkTools` `createCallContext` + warnings in TSDoc, README, API.md, docs site (finding 7) | done | 06477f3 | 4 runtime tests (two callers through one toolset, `toolsContext` via `generateText`, failing factory, policy re-check) and 2 type tests |
| 1g. Finding 9 deferred; freeze list rewritten; durable tasks tagged `@experimental` | done | 20ee2d8 | freeze list checked against every package's `src/index.ts` |
| 2. MCP SDK pinned to `~2.6.0` (peer and dev); peer matrix | done | e93fd0e | peer matrix 5/5 cells (baseline, zod 3, tRPC 11.37.1, ai 7.1.14, bullmq 6.7.15), 201 tests each; npm latest is still 2.6.0 |
| 3. `pnpm ci:linux` | done | bb2fd85 | all steps pass on Node 20 and 22. Nothing failed only on Linux or Node 20. Found and fixed: turbo's strict env mode dropped `REDIS_URL` and `DATABASE_URL`, so a non-default Redis was silently ignored |
| 4. `pnpm smoke:tarballs` | done | 6844857 | 14/14. README gaps fixed: missing install lines (`@trpc/server`, `zod`, `tsx`, `@trpc-mcp/ai-sdk`, `ai`, `@trpc-mcp/tasks-bullmq`, `bullmq`, `ioredis`), unstated ESM requirement, durable-task snippet using an undefined `redis` and an unimported `createHttpHandler` |
| 5. Hono, Express and Next examples with a 2026-07-28 client, cross-user task tests | done | b97e109 | 3 new tests each for Hono and Express (era and call, task hidden from a second user before and after completion, no task for anonymous callers), 4 for Next (the same plus GET/DELETE 405 through the route handlers); Next gained vitest |
| 6. Security review with negative tests | done; 4 findings fixed, 4 open | 09ff5c6 | [SECURITY_REVIEW.md](./SECURITY_REVIEW.md); 28 negative tests. Fixed: `createContext` and task-store errors reached clients verbatim, the principal cap counted UTF-16 units, `InMemoryTaskStore` kept expired data. Open: task quota and Redis reconcile cost, timing differences, demo call log, Next.js advisories |
| 7. Docs match the code; optional real chat model; CONTRIBUTING, SECURITY, issue templates | done | f8487b3 | chat model selection unit-tested (3 tests). Neither API key is set on this machine, so only the scripted model ran |

### Final checks (on f8487b3)

| Check | Where | Result |
|---|---|---|
| `turbo run typecheck --force` | Windows, Node 24.2.0, `CI=true` | 21/21 tasks |
| `turbo run lint --force` and `prettier --check .` | same | 16/16 tasks; prettier clean |
| `turbo run test --force` | same, Redis on 6399 and Postgres on 5439 | 19/19 tasks; 282 passed, 0 failed, 0 skipped; type tests: no errors |
| `turbo run build --force` | same | 8/8 tasks |
| `turbo run check:publish --force` | same | 13/13 tasks; publint "All good" and attw "No problems found" for all 5 packages |
| `pnpm ci:linux` | `node:20` (20.20.2) and `node:22` (22.24.0), Linux x86_64, fresh `redis:8-alpine` and `postgres:17-alpine` | install, typecheck, lint, test, build and check:publish pass on both; 282 passed, 0 skipped on each |
| `pnpm smoke:tarballs` | Windows, Node 24.2.0, clean project in the temp directory | 14/14 checks (resolved @trpc/server 11.37.1, ai 7.1.14, bullmq 6.7.16, MCP SDK 2.6.0) |
| `pnpm size` | Windows | core 6.31 KB min+gzip (limit 15 KB; was 6.23 KB) |

Tests per package; the counts are identical on Windows/Node 24 and in both Linux containers:

| Package | Tests | Package | Tests |
|---|---|---|---|
| core | 118 | examples-backend | 15 |
| mcp | 77 | examples-http-hono | 5 |
| ai-sdk | 17 | examples-http-express | 4 |
| tasks-bullmq | 12 | examples-http-next | 4 |
| otel | 5 | examples-bullmq-jobs | 3 |
| docs | 10 | examples-quickstart | 1 |
| landing | 9 | playground | 2 |

Total 282 (221 at the end of run 1). Skipped: none in any of the three runs. The suites that skip without services ran every time: tasks-bullmq (12, Redis), examples-bullmq-jobs (3, Redis), examples-backend (12 of 15, Redis and Postgres).

Not run in this run: the Playwright E2E (`pnpm test:e2e`, needs the dev stack), `docker compose build` and `up`, the chat against a real model (no key), a manual MCP Inspector session, and GitHub Actions (nothing pushed).

### Left on this machine

- Docker images `node:20` and `node:22` (pulled for `ci:linux`) and the volume `trpc-mcp-ci-pnpm-store` (853 MB pnpm cache that `ci:linux` reuses; `docker volume rm trpc-mcp-ci-pnpm-store` removes it). The `ci:linux` network and containers were removed.
- `trpc-mcp-redis` (6399) and `trpc-mcp-postgres` (5439) are still running, as they were before this run.
- Logs in the temp directory (`ci:linux` logs in `trpc-mcp-ci-*`). The smoke projects were deleted. No background processes.

### What a human must still do

1. Review and push. Nothing is on the remote: `overnight/hardening` is 37 commits ahead of it (it contains `t1/sdk-v2` and `overnight/durable-tasks-demo`). GitHub Actions has not run on any of it.
2. Approve or change the freeze list in [API_REVIEW.md](../run-1/API_REVIEW.md), and decide whether `pathMatchesGlob`, `pathMatchesGlobs`, `deriveAnnotations` and `isZodV4Schema` stay public before 1.0.
3. Accept the breaking changes of this run for the first release (pre-1.0 minors, each with a changeset): `auth` required in `createHttpHandler`, `ToolCallResult` union, `longRunning` removed, `introspectRouter` not exported, options types became aliases.
4. Decide the open security findings in [SECURITY_REVIEW.md](./SECURITY_REVIEW.md): a task quota and a paged `RedisTaskStore.reconcile` (S6), upgrading Next.js to 16.4.5 or later in `apps/*` and `examples/http-next` (S15, 56 advisories in the demo apps, none in the published packages), the timing and demo call-log findings (S12, S13), and whether `createHttpHandler` should expose the SDK's `maxRequestBodySize`.
5. Replace the contact placeholder in SECURITY.md (or enable GitHub private vulnerability reporting) and set response times.
6. Confirm the LICENSE copyright holder ("trpc-mcp contributors" is a placeholder).
7. Before the first publish: create the `@trpc-mcp` npm scope; add `repository` (`url` and `directory`) to the five `package.json` files once the repository's final location is known, because npm rejects a provenance publish whose `repository.url` does not match; add `NPM_TOKEN` or trusted publishing; then merge the Changesets PR.
8. Decide Node support: Node 20 has been end-of-life since 2026-04-30. The packages declare `>=20` and CI tests 20, but vitest 5 and `ai` 7 declare Node 22 or later.
9. Run `pnpm test:e2e` against `pnpm dev`, and try the chat with a real key. The backend changed in this run (`auth` option, traced registries, model selection).
10. Still open from PHASES.md: the demand check (D7), publishing, the announcement (draft in `docs/ANNOUNCE.md`), the README GIF, an MCP Inspector session.
11. When the MCP SDK drops the experimental tag on Tasks or ships 2.7: re-run `pnpm peer-matrix`, then widen `~2.6.0`.
