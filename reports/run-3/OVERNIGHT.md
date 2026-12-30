# OVERNIGHT.md (run-3)

Unattended final run, 2026-12-19 to 2026-12-20. Branch `overnight/final`, created from `overnight/hardening` at `ee32039`; 5 commits, the last one adding this report. Nothing pushed, merged, tagged or published. The decisions made without asking are listed in LOGS.md, Session 16. No task failed three times, so none is marked blocked.

## Tasks

| Task | Status | Commit | Verified |
|---|---|---|---|
| 1. `docker compose up --build`, Playwright E2E, fix regressions from run 2, tear down | done; no regression found; a first-load flake fixed in the test setup | bb4e1fd | 5/5 in three more runs (rerun, cold `down`/`up`, with the warm-up); `/mcp` on the stack driven with the MCP SDK client |
| 2. Per-principal task quota in both stores; non-blocking Redis expiry sweep; README "Known limitations" | done | e3f7dcd | 18 new tests (core 9, tasks-bullmq 8, mcp 1); a 20,000-task benchmark |
| 3. Node `>=22`; Node 20 out of CI and `ci:linux`; docs, landing page and peer-matrix text | done | bd4a1c1 | `ci:linux` on Node 22 and 24; a landing test compares the requirement line with the README and the `engines` fields |
| 4. PHASES.md, API.md and the docs site match the code | done | 3776213 | API.md names all 95 exports of the five packages (checked with a throwaway script against each `src/index.ts`) |
| FINISH | done; one new demo finding (S16) recorded, not fixed | this commit | [Final checks](#final-checks-on-3776213) |

### 1. Compose stack and E2E

- The first E2E run right after `docker compose up --build` failed 1 of 5 tests. Its trace showed the HTML arriving in 41 ms and three static chunks hanging for 30 s before `net::ERR_CONNECTION_RESET`, so the page never hydrated. A rerun, a run after a cold `docker compose down` and `up`, and a run with the warm-up below all passed 5/5.
- No backend, auth, chat or task regression from run 2, so no application code changed.
- Fix: `apps/playground/e2e/global-setup.ts`, a Playwright `globalSetup` that loads the page until the demo sign-in card or the signed-in user is visible (for up to 120 s) and fails with a clear message otherwise. The tests keep `retries: 0`. Not chosen: `retries: 1`, which would also hide real failures.
- The compose `/mcp` endpoint, driven with the MCP SDK client: the 2026-07-28 era was negotiated, an admin got the admin's tool list, a durable task ran to `completed`, an anonymous caller got `NOT_FOUND`, and `GET` answered 405.

### 2. Task quota and the Redis sweep

- `InMemoryTaskStore` and `RedisTaskStore` take `maxActiveTasksPerPrincipal`: default 10 (`DEFAULT_MAX_ACTIVE_TASKS_PER_PRINCIPAL`), `Infinity` turns it off, other values throw a `RangeError`. Only working, unexpired tasks count. A running mutation whose cancellation was requested still counts, because it is still running.
- Over the limit, `create` throws `TaskQuotaExceededError` and stores nothing. MCP answers with the tool error `{ code: "TOO_MANY_REQUESTS", message: "Task quota reached: at most 10 active tasks per caller. Wait for one to finish or cancel one, then try again." }`, and the demo's `POST /api/tasks` answers 429. `TOO_MANY_REQUESTS` is a new `ToolErrorCode`, and a tRPC `TOO_MANY_REQUESTS` error now keeps its message (it used to become `INTERNAL`).
- The quota sits in the stores rather than in the MCP layer, so every caller of `TaskStore.create` is bounded, the demo's REST path included.
- Redis: the CREATE script checks the quota and inserts the task in one step, against a per-principal sorted set (`{prefix}owner:{sha1(ownerKey)}`) scored by task deadline. The quota therefore holds across server instances, and expired tasks drop out without a sweep. Not chosen: INCR/DECR counters, which drift when Redis expires a task hash on its own, because no script runs then. CREATE also returns the stored hash, which removed a "Task was not stored." race seen in tests with a 300 ms TTL under load.
- Sweep: `RedisTaskStore.reconcile` used to run one Lua script over the whole working set (`ZRANGE 0 -1`). It now loops on the client, running one short script per `ZSCAN` batch (`reconcileBatchSize`, default 100), so Redis serves other clients between batches. No code path uses `KEYS`; the test cleanups that did now use `SCAN` and `UNLINK`.
- Benchmark (throwaway script, local Redis 8.10.2, 20,000 working tasks): the old single script ran for 135 ms, during which Redis answers nobody else. The new pass ran 199 scripts in 1,071 ms; the longest took 12.2 ms.
- Tests: `packages/core/src/tasks/quota.test.ts` (7), `packages/core/src/errors.test.ts` (2), `packages/tasks-bullmq/test/quota.test.ts` (8, including a reconcile over 3,000 tasks of 300 principals that checks the batch bound), and one MCP test in `packages/mcp/src/security.test.ts`. Not tested end to end: the demo's 429, because filling 11 tasks races the in-process worker that finishes them.
- README "Known limitations" lists what stays open: no global task cap, timing (S12), request size, stateless HTTP, no Redis Cluster, the experimental task API, the AI SDK tool list, and the demo-only items. Changeset: `.changeset/task-quota.md` (core, mcp and tasks-bullmq, minor).

### 3. Node 22

- `engines.node` is `>=22` in the root and the five packages. Node 20 has been end-of-life since 2026-04-30, and `ai` 7 and vitest 5 already required 22.
- CI's test matrix and `pnpm ci:linux` run Node 22 and 24 instead of 20 and 22. 22 is the floor; 24 is the Node this machine develops on. Found during FINISH: Node 26 has been the Active LTS since 2026-10-28, and 22 and 24 now get maintenance fixes only ([endoflife.date](https://endoflife.date/nodejs)). CI does not test 26 yet.
- `smoke:tarballs` stops with a message below Node 22 instead of skipping its AI SDK check.
- README, CONTRIBUTING (22.12 or later, for vitest), ARCHITECTURE, PRD, the docs site and the API review's peer-matrix text say Node 22. The landing page shows the README's requirement sentence, and its test compares that sentence with the README and the `engines` fields.
- Changeset: `.changeset/node-22.md` (all five packages, minor). The commit is marked `chore!`.

### 4. Docs match the code

- API.md names every export of the five packages (95), among them `ToolRegistry.resolve`, `McpServerIdentity`, `McpTasksOptions` and the task defaults, `TracingOptions`, the task runner and reconciler options, `TaskPrincipalError`, `assertValidTtl`, `DEFAULT_RETENTION_MS`, `INTERRUPTED_FAILURE`, and `RedisTaskStoreOptions` and `BullMqTaskExecutorOptions` with their defaults. The demo procedure inputs were corrected.
- PHASES.md: stale notes fixed (`resolve`, per-call AI SDK context, Next tested, backend test count, real chat model, bundle size) and three garbled check marks restored. In the backlog, "Output schema support" (it exists) gave way to a global task cap.
- Docs site: the durable-tasks page tells the worker to use the server's registry options, policy included.
- Landing page: lists the fifth package (`@trpc-mcp/tasks-bullmq`); its test compares the rows with the README's package table.

## Final checks (on 3776213)

| Check | Where | Result |
|---|---|---|
| `turbo run typecheck --force --continue` | Windows, Node 24.2.0, `CI=true` | 21/21 tasks, 0 cached |
| `turbo run lint --force --continue` and `prettier --check .` | same | 16/16 tasks; prettier clean |
| `turbo run test --force --continue` | same, Redis on 6399 and Postgres on 5439 | 19/19 tasks; 301 passed, 0 failed, 0 skipped; type tests: no errors |
| `turbo run build --force --continue` | same | 8/8 tasks |
| `turbo run check:publish --force --continue` | same | 13/13 tasks; publint "All good!" and attw "No problems found" for all 5 packages |
| `pnpm ci:linux` | `node:22` (22.24.0) and `node:24` (24.24.0), Linux x86_64, fresh `redis:8-alpine` and `postgres:17-alpine` | install, typecheck, lint, test, build and check:publish pass on both; 301 passed, 0 skipped on each |
| `pnpm smoke:tarballs` | Windows, Node 24.2.0, clean project in the temp directory | 14/14 checks (resolved @trpc/server 11.37.1, ai 7.1.15, bullmq 6.7.16, ioredis 5.11.1, zod 4.6.7, MCP SDK 2.6.0) |
| `docker compose up --build -d` | Docker Desktop, Windows | both images rebuilt from 3776213 in 223 s; migrations done, seed skipped (kept volume); backend chat model `demo (scripted-tools)` |
| Playwright E2E (`pnpm --filter @trpc-mcp/playground test:e2e`) | Chromium, against the compose stack on :3000 | 5 passed, 0 failed, 0 skipped (15.7 s), `retries: 0` |
| `docker compose down` | | containers and network removed; volumes kept |
| `pnpm size` | Windows | min+gzip: core 6.60 KB (limit 15 KB; 6.31 KB in run 2), mcp 3.00 KB, tasks-bullmq 3.09 KB, otel 0.64 KB, ai-sdk 0.50 KB |
| `pnpm audit --prod` | | 56 advisories (5 critical, 22 high, 25 moderate, 4 low), the same as in run 2: next 45, postcss 4, cross-spawn 3, sharp 3, semver 1. All are in the demo apps, examples and test utilities; none in the five published packages |

The E2E ran at 07:05 on 2026-12-20, about 7 hours after the stack came up (23:41); the service logs from that time show no errors. The backend and playground logs after the suite held two warnings, both explained below.

Tests per package; the counts are identical on Windows/Node 24 and in both Linux containers:

| Package | Tests | Package | Tests |
|---|---|---|---|
| core | 127 | examples-backend | 15 |
| mcp | 78 | examples-http-hono | 5 |
| ai-sdk | 17 | examples-http-express | 4 |
| tasks-bullmq | 20 | examples-http-next | 4 |
| otel | 5 | examples-bullmq-jobs | 3 |
| docs | 10 | examples-quickstart | 1 |
| landing | 10 | playground | 2 |

Total 301 (282 in run 2: core +9, tasks-bullmq +8, mcp +1, landing +1). Skipped: none in any of the three runs. The suites that skip without services ran every time: tasks-bullmq (20, Redis), examples-bullmq-jobs (3, Redis), examples-backend (12 of 15, Redis and Postgres).

## Found during FINISH

### S16. The demo's sign-in rate limit trusts a header the client sets (Low, demo only, not fixed)

After the E2E run the backend had logged, once: `WARN [Better Auth]: Rate limiting could not determine a client IP and is falling back to a single shared per-path bucket.`

- `examples/backend/src/auth.ts` reads the client IP from `x-forwarded-for` only (`advanced.ipAddress.ipAddressHeaders`), and its comment says Next rewrites set that header. They do not. In Next 16.1.1, rewrites to the backend go through `next/dist/server/lib/router-utils/proxy-request.js`, which adds only `x-forwarded-host` and passes the client's own headers through unchanged. Next sets `x-forwarded-for` only for requests it handles itself (`next/dist/server/base-server.js`).
- All 43 sessions in the compose database (every sign-in on the compose stack since run 1) have an empty `ipAddress`.
- Probe on the compose stack (brought up again without a rebuild, then torn down): a sign-in sent with `X-Forwarded-For: 203.0.113.7` stored that address as the session's IP. 35 wrong-password sign-ins without the header got 29 × 401 and then 429 from the 30th on (a sign-in without the header just before had used the first of the 30 slots). 35 more right after, each with a different `X-Forwarded-For`, got 35 × 401 and no 429.

Effect: clients that send no such header share one bucket per path (sign-in: 30 per minute for everyone), so one client can lock everyone else out of sign-in for a minute. A client that sends a different header value on each request is never rate-limited. The seeded users' password is public anyway, so this matters for accounts created on a demo instance and for anyone who copies this configuration. Not a regression: the Next and Better Auth versions are the same as in run 1. Not fixed, because FINISH only verifies and the fix needs a choice: put a reverse proxy in front of the playground that overwrites `X-Forwarded-For` with the peer address (and keep the playground reachable only through it), or rate-limit sign-in at such a proxy. Either way, the comment in `auth.ts` has to change. Recorded in the README under "Known limitations" and in the security review's run-3 update.

### Other log lines

The playground (Node 22.24.0) prints `[DEP0060] DeprecationWarning: The util._extend API is deprecated` once. It comes from the copy of `http-proxy` bundled in Next 16.1.1 (`next/dist/compiled/http-proxy`), which serves the rewrites. It is harmless, and there is nothing to change in this repo.

## Not run in this run

- `pnpm peer-matrix`: not part of FINISH. Its last run (run 2, 5/5 cells) predates the run-3 changes to core, mcp and tasks-bullmq.
- The chat against a real model: no `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` on this machine, so only the scripted model ran.
- GitHub Actions: nothing pushed, so the new Node 22/24 matrix has only run locally through `ci:linux`.
- A manual MCP Inspector session, and the observability profile (`docker compose --profile observability up`).

## Left on this machine

- Docker images: `trpc-mcp-demo-backend` (1.89 GB) and `trpc-mcp-demo-playground` (1.91 GB), built from 3776213; `node:24` (1.65 GB, pulled for `ci:linux` in this run), `node:22` (1.64 GB) and `node:20` (1.59 GB, from run 2 and no longer used).
- Volumes: `trpc-mcp-ci-pnpm-store` (853 MB, the pnpm cache `ci:linux` reuses), and `trpc-mcp-demo_pgdata` (49 MB) and `trpc-mcp-demo_redisdata` (0.2 MB), which `docker compose down` keeps on purpose.
- `trpc-mcp-redis` (6399) and `trpc-mcp-postgres` (5439) are still running, as they were before the run.
- Logs in the temp directory (`run3-*`, and the `ci:linux` logs in `trpc-mcp-ci-7JIoDK`). The benchmark script and the smoke projects were deleted. No background processes; the working tree is clean.

## What a human must still do

This list replaces the one in [run 2's report](../run-2/OVERNIGHT.md#what-a-human-must-still-do).

1. Review and push. Nothing from runs 1 to 3 is on the remote: `overnight/final` is 42 commits ahead of `origin/main` and contains `t1/sdk-v2`, `overnight/durable-tasks-demo` and `overnight/hardening`. GitHub Actions has not run on any of it.
2. Accept the breaking changes for the first release (pre-1.0 minors, each with a changeset). Run 3: `engines.node` is `>=22`; `ToolErrorCode` gained `"TOO_MANY_REQUESTS"`, so an exhaustive `switch` over it stops compiling; task creation fails beyond 10 working tasks per caller unless `maxActiveTasksPerPrincipal` is raised or set to `Infinity`. Run 2: `auth` required in `createHttpHandler`, the `ToolCallResult` union, `longRunning` removed, `introspectRouter` not exported, options types became aliases.
3. Approve or change the freeze list in [API_REVIEW.md](../run-1/API_REVIEW.md). It predates run 3: `TaskQuotaExceededError`, `taskQuotaMessage`, `assertValidTaskQuota` and `DEFAULT_MAX_ACTIVE_TASKS_PER_PRINCIPAL` (core) are in none of its lists, and `taskQuotaMessage` lacks the `@experimental` tag the other three carry. Also decide whether `pathMatchesGlob`, `pathMatchesGlobs`, `deriveAnnotations` and `isZodV4Schema` stay public before 1.0.
4. Decide the open security findings ([SECURITY_REVIEW.md](../run-2/SECURITY_REVIEW.md), README "Known limitations"): a global cap on stored tasks; S12 (timing) and S13 (demo call log); S15, upgrading Next.js to 16.4.5 or later in `apps/*` and `examples/http-next` and then re-running the E2E; whether `createHttpHandler` should expose `maxRequestBodySize`; and S16 above, how the demo should learn the client IP.
5. Add Node 26 (Active LTS since 2026-10-28) to the test matrix in `.github/workflows/ci.yml` and to the `ci:linux` default. `pnpm ci:linux --node 26` tries it locally first.
6. Replace the contact placeholder in SECURITY.md (or enable GitHub private vulnerability reporting) and set response times. Confirm the LICENSE copyright holder ("trpc-mcp contributors" is a placeholder).
7. Before the first publish: create the `@trpc-mcp` npm scope; add `repository` (`url` and `directory`) to the five `package.json` files once the repository's final location is known, because npm rejects a provenance publish whose `repository.url` does not match; add `NPM_TOKEN` or trusted publishing; then merge the Changesets PR.
8. Try the chat with a real key (`ANTHROPIC_API_KEY` or `OPENAI_API_KEY`), and run an MCP Inspector session against `/mcp`.
9. Still open from PHASES.md: the demand check (D7), publishing, the announcement (draft in `docs/ANNOUNCE.md`) and the README GIF.
10. When the MCP SDK drops the experimental tag on Tasks or ships 2.7: re-run `pnpm peer-matrix`, then widen `~2.6.0`.
11. Free the disk space if you do not need it: `docker volume rm trpc-mcp-ci-pnpm-store`, `docker image rm node:20`, `docker image rm trpc-mcp-demo-backend trpc-mcp-demo-playground`, and, to delete the demo data as well, `docker volume rm trpc-mcp-demo_pgdata trpc-mcp-demo_redisdata`.
