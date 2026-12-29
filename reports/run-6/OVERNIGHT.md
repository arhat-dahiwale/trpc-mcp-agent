# OVERNIGHT.md (run 6)

Unattended run on 2026-12-29: pre-release fixes. Branch `overnight/release-prep`, which this run fast-forwarded from `81a92ec` to the run-5 reports (`0896cf8`) and then built on.

- **Pushed:** `81a92ec..29894c4` and this report's commit, all on `overnight/release-prep`, all fast-forwards.
- **Not done, as the brief requires:**
  - [PR #2](https://github.com/arhat-dahiwale/trpc-mcp-agent/pull/2) is still a draft and not merged, and `main` is unchanged at `217dca8`;
  - nothing was published (only `--dry-run`), tagged or released;
  - the npm names were not re-checked, no npm account or token was touched, and no token was printed or stored;
  - no branch was deleted, and no repository setting or secret was changed.
- **Blocked:** nothing. No task failed three times, and CI needed no fix cycle.

## Where the brief and the repository differ

- **Changesets.** AGENTS.md asks for a changeset with every public change, and run 6 adds two options (`allowedHosts`, `allowedOrigins`) and changes behaviour. There is still no changeset, because any changeset would move the first release past 0.1.0; Sessions 19 and 21 made the same call. The changes ship in 0.1.0 and API.md records each one with "since run 6".
- **N1: "settle it as failed, or make it resubmittable".** I made it resubmittable. DURABLE_TASKS.md (open problem A) makes the reconciler's re-submission of never-claimed tasks the designed recovery, safe because a claim happens once per task. The bug was that BullMQ silently ignored that re-submission.
- **The runbook's prompt called itself run 6.** It wrote `reports/run-6/RELEASE.md` on `overnight/run-6-reports`. This run is run 6, so the prompt now says run 7, and its `REHEARSED_HEAD` is 29894c4. See [RELEASE_RUNBOOK.md](../run-5/RELEASE_RUNBOOK.md), whose run-5 state table is otherwise kept as the record.
- **Local Redis and Postgres.** The brief asks to start them before the E2E run. The compose stack brings its own; the local test containers (`trpc-mcp-redis` on 6399, `trpc-mcp-postgres` on 5439) were started at the beginning for the unit tests and stopped at the end.
- **Name.** The brief calls the monorepo trpc-mcp; the README's title is `trpc-agent`, the repository is `trpc-mcp-agent` and the scope `@trpc-mcp`. Nothing was renamed.

## Tasks

| Task | Status | Commit | Verified |
|---|---|---|---|
| 1. Fast-forward `overnight/release-prep` to `overnight/run-5-reports`, push | done | 0896cf8 | `git merge-base --is-ancestor`, then `--ff-only`; `git ls-remote` shows both branches at 0896cf8; CI push run 52539264924 and PR run 52539273767 green. Nothing deleted |
| 2. N1: a BullMQ job that fails before its claim | fixed | 3b41e2e | Three tests with real Redis and real BullMQ workers, all failing first (the task stayed `working`); they pass five times in a row, and with bullmq 6.9.3 |
| 3. N5: `allowedHosts` and `allowedOrigins` on `createHttpHandler` | done | 09aa539, 313db07 | Spec and SDK read first ([below](#3-n5-host-and-origin)). Six tests, five failing first against the old handler; on the compose stack, MCP through the proxy in both eras and a rebinding `Origin` refused |
| 4. Positioning | done | 1f1288e, 29894c4 | The READMEs of the three projects read first; landing test checks the headline against the README and that durable tasks say experimental |
| 5. The other review findings | 11 fixed, 2 listed | b9a60d9, dbcf921, adda0ef, 4375146, d0399d6 | Every fix has a test that failed first. N13 and N15 (by design) are in the README's "Known limitations" |
| 6. Rerun everything, push, CI, PR #2 | all pass | d0399d6 (local), 29894c4 (CI) | [below](#6-checks). PR #2's description replaced through `PATCH .../pulls/2` before this commit ([below](#pr-2-description)) |
| FINISH | done | this commit | Containers and processes stopped, temp files deleted, this report, `reports/README.md`, PHASES.md, LOGS.md |

Tests: 338, all passing and none skipped, locally, in the three Linux containers and in each CI Checks job (313 before this run). The new 25:

| Package | Before | After | New tests |
|---|---|---|---|
| core | 127 | 135 | N2, N3, N4, N6, N9 (memory), N11, N12 (2) |
| mcp | 81 | 92 | N5 (6), N7, N14 (4) |
| tasks-bullmq | 23 | 29 | N1 (3), N8, N9 (Redis), N10 |

## 2. N1: a failed job no longer strands its task

- **Cause, confirmed:** BullMQ ignores `add` while a job with the same id exists, and failed jobs are kept (`removeOnFail: { count: 1000 }`), so the reconciler's re-submission of an unclaimed task did nothing.
- **Fix:** `BullMqTaskExecutor.submit` removes a job whose state is `failed` before adding (`Queue.getJobState`, `Queue.remove`). The runner is unchanged: a rejected claim still fails the job, so the failure stays visible in BullMQ until the re-submission.
- **Why it keeps the no-retry rule:** only unclaimed tasks are re-submitted, and `claim` succeeds once per task. A task that was claimed before its job failed is refused again whatever the queue does.
- **Tests** (`packages/tasks-bullmq/test/bullmq-executor.test.ts`, real Redis, real workers):
  1. A claim that rejects once: the job fails, the task stays `working`, then one reconcile pass runs it. The mutation ran exactly once.
  2. A worker that dies after BullMQ activated the job and before the claim. A real stall: a worker with a 300 ms lock is closed by force, BullMQ's own stall check (`maxStalledCount: 0`) gives the job a deferred failure, and the executor's worker fails it without running the runner. Then one reconcile pass runs it once.
  3. The no-retry guard: a task claimed by a dead worker whose job then failed is submitted again by hand. The new job runs and its claim is refused. The task settles `failed` "Task interrupted", and the mutation never ran.
- **Before the fix:** 1 and 2 ended with `status: "working"`, and 3 with the job still `failed`.
- **BullMQ behaviour this relies on** (6.5.4): `moveStalledJobsToWait-9.lua` sets `defa` ("job stalled more than allowable limit") and moves the job back to wait; `worker.js` `processJob` then fails it through `moveToFailed` without calling the processor.

## 3. N5: Host and Origin

**Verified first:**
- **The spec:** [MCP 2026-07-28, Streamable HTTP, "Security & Endpoint"](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http). Servers must validate `Origin` on all incoming connections against DNS rebinding, and must answer a present, invalid `Origin` with 403; the body may be a JSON-RPC error without an id. Local servers should bind to localhost, and servers should authenticate.
- **The installed SDK,** `@modelcontextprotocol/server` 2.6.0, `dist/index.mjs`:
  - `validateHostHeader` refuses a missing Host, parses with `new URL`, ignores the port and compares case-insensitively;
  - `validateOriginHeader` lets a missing `Origin` pass and refuses `null` or unparsable values; `<scheme>://*` allows a non-web scheme;
  - `localhostAllowedHostnames()` and `localhostAllowedOrigins()` both return `localhost`, `127.0.0.1` and `[::1]`;
  - the two `*ValidationResponse` helpers answer 403 with code -32000 and a message that echoes the header.
- **Node 24.2:** a `Request` built with `new Request(url)` has no `host` header, and one given a `host` header keeps it.

**Design:**
- Both options take hostnames or `"any"`, and both default to loopback.
- The check runs before anything else, the 405 for `GET` included. It uses the SDK's validators, but answers its own 403 with fixed text: "Forbidden: the Host header is not in allowedHosts." and "Forbidden: the Origin header is not in allowedOrigins.", never echoing the value.
- A request without a Host header (built in-process, as in this repository's tests) is not Host-checked, because browsers always send one. The Origin check still applies.
- Entries that could never match (`"https://x"`, `"x:443"`, `"*.x"`, `"::1"`, `""`) throw a `TypeError` when the handler is created.
- **Behaviour change:** a deployment on any name other than loopback must now list it. The demo backend lists `"backend"`, the name its proxy sends, and the hostname of `PUBLIC_URL`.

**Tests** (`packages/mcp/src/http.test.ts`), five of six failing against the old handler, which answered 200:
- rebinding-style Hosts (`rebind.attacker.example:3000`, `127.0.0.1.nip.io:3000`, `localhost.attacker.example`) get the fixed 403, and `createContext` never runs;
- foreign, `null` and unparsable Origins get 403, `GET` included;
- the defaults let loopback through;
- a list replaces the default, and `"any"` turns a check off;
- bad entries throw at creation;
- over a real socket, a raw request to 127.0.0.1 with the attacker's Host and Origin gets 403, while the SDK client works.

**On the compose stack:**
- Signed in as the demo admin, the SDK client reached `http://localhost:3000/mcp` through the playground's rewrites: in the 2025 era and in 2026-07-28, 6 tools each, and `notes_search` worked.
- A request with `Origin: http://rebind.attacker.example:3000` got the 403; with a loopback `Origin`, 200.
- A request with `Host: rebind.attacker.example:3000` and no Origin got 200, because the Next.js rewrite gives the backend its own name as Host. Behind such a proxy the Origin check is what refuses a rebinding page; API.md and the docs recipe now say so (313db07).

**Documented in:** API.md, ARCHITECTURE.md (decision 11), SECURITY.md, the root and `@trpc-mcp/mcp` READMEs, and the docs site (quickstart and a recipe).

## 4. Positioning

- **The headline:** "Expose your existing tRPC router to agents, with the same auth and middleware", followed by experimental durable tasks on the standard MCP Tasks extension. It now leads:
  - the root README and all five package READMEs;
  - the landing hero and page metadata, which reuse the hero constants;
  - the docs site home page;
  - `docs/ANNOUNCE.md`, rewritten. It no longer says "New: durable tasks", and gives core's size as about 7 KB, after `pnpm size` measured 6.94 KB min+gzip (limit 15 KB).
- **"How this differs",** in the README, from each project's own README (npm registry, 2026-12-29):
  - `trpc-to-mcp` 2.1.0: chosen procedures as MCP tools with your middleware, output transforms and Standard JSON Schema validators. It describes no per-caller policy, error sanitization or tasks.
  - `@upstash/mcp-toolkit` 0.3.1: hand-registered tools as durable tasks on Upstash Redis with QStash or Workflow. It has a tool-based fallback for clients without the extension and elicitation from tasks, and QStash re-runs a failed task.
  - `mcp-durable-tasks` 0.6.1: the server side of the extension with state in a write-ahead log or `node:sqlite`. The work runs in-process, and transport and auth are left to the user.
  - The section also says what this project lacks: content transforms, other validators, a fallback for clients without the extension, and `input_required`.
- **The landing test** now checks that the headline is the README's opening sentence, that the tagline marks durable tasks experimental, and that neither says "new".

## 5. The other findings of the run-5 review

| ID | Outcome | Commit | What changed |
|---|---|---|---|
| N2 | fixed | b9a60d9 | `meta.mcp.timeoutMs` outside 1 to 2^31-1 ms throws a `ToolRegistryError` at creation |
| N3 | fixed | dbcf921 | `createTaskRunner`: `RangeError` unless the lease is 1 to 2^31-1 ms and the heartbeat is 1 ms or more and shorter than the lease |
| N4 | fixed | b9a60d9 | A call whose signal is aborted before the procedure starts answers `CANCELLED` and never starts it. Before, with `awaitProcedure`, the mutation ran and was reported as done |
| N6 | fixed | dbcf921 | `InMemoryTaskStore`: `RangeError` for a `retentionMs` that is not finite and from 0 to `MAX_SAFE_INTEGER` |
| N7 | fixed | adda0ef | `tasks.ttlMs` and `tasks.pollIntervalMs` are checked when `createHttpHandler`, `serveStdio` or `createMcpServer` is called |
| N8 | fixed | 4375146 | `RedisTaskStore.create`: `RangeError` for a TTL under 1 ms, before writing |
| N9 | fixed | dbcf921, 4375146 | A result a store cannot keep (memory: no `structuredClone`; Redis: no JSON) is stored as the tool error "The tool result could not be serialized." instead of ending "Task interrupted" |
| N10 | fixed | 4375146 | Integer task ids ("123", "0", "-5") are refused, because BullMQ refuses them as job ids; the test checks BullMQ itself |
| N11 | fixed | dbcf921 | A claim named `__proto__` throws `TaskPrincipalError` instead of vanishing |
| N12 | fixed | b9a60d9 | `registry.call` no longer throws for a throwing `errorFormatter` (falls back to `sanitizeError`) or context getter (`INTERNAL`) |
| N13 | listed | d0399d6 | By design; in "Known limitations" |
| N14 | fixed | adda0ef | With tasks, a failing `createContext` runs once per HTTP request, not twice |
| N15 | listed | d0399d6 | By design (D5); in "Known limitations" |
| N16 | unchanged | - | S12, S13, the global task cap and `maxRequestBodySize` were already in "Known limitations" |

N4 had one side effect, now fixed. The stdio cancellation test in `packages/mcp/src/eras.test.ts` aborted after a fixed 300 ms, and passed under load only because the old code started a cancelled procedure anyway. It failed once under turbo's parallel load, so it now waits until the procedure runs before aborting, like the HTTP test next to it. That change was folded into the N4 commit before the push.

## 6. Checks

Windows, Node 24.2.0, pnpm 12.31.0, `CI=true`, local Redis 8 (6399) and Postgres 17 (5439):

| Check | Result |
|---|---|
| `turbo run typecheck --force --continue` | 21/21, 0 cached (34 s) |
| `turbo run lint --force --continue`, then `prettier --check .` | 16/16, 0 cached (14 s); prettier clean |
| `turbo run test --force --continue` | 19/19, 0 cached (49 s); 338 passed, 0 failed, 0 skipped |
| `turbo run build --force --continue` | 8/8, 0 cached (73 s) |
| `turbo run check:publish --force --continue` | 13/13, 0 cached (59 s); publint "All good!" and attw "No problems found" for all five |
| `pnpm smoke:tarballs` | 14/14 (31 s); resolved bullmq 6.9.3, MCP SDK 2.6.0, tRPC 11.37.2, ai 7.1.21, zod 4.6.7 |
| `pnpm peer-matrix bullmq-latest` (extra) | bullmq 6.9.3: 278 passed, 0 skipped; workspace and lockfile restored |
| `pnpm ci:linux` | 303 files from d0399d6; node 22.24.0, 24.24.0 and 26.15.1 with pnpm 12.31.0: all six steps pass on each, 338 tests on each (496 s) |
| `docker compose up --build -d` | both images rebuilt (184 s) |
| Playwright E2E against the stack | 6 passed, 0 failed, 0 skipped (1.3 min) |
| MCP through the playground proxy | see section 3 |
| `docker compose down` | containers and network removed; volumes kept |
| gitleaks 8.30.1, history | `--log-opts="--all -m"`: 12 refs, 95 commits with content (96 in all), no leaks |
| gitleaks 8.30.1, tree | a copy of the 303 tracked and untracked files: no leaks; each push's new commits scanned first, no leaks |
| The release's publish command, `--dry-run` (extra) | exit 0 for all five, run from 313db07's tree with no credential. The package contents are the same at 29894c4, which changes only `docs/ANNOUNCE.md`, a file no package ships. Sizes: core 93,102 B, ai-sdk 6,512 B, mcp 41,477 B, otel 5,203 B, tasks-bullmq 20,653 B |
| `release.yml`, `ci.yml`, `.changeset/`, root and package manifests | unchanged since 81a92ec; the five packages at 0.1.0 |

**CI on GitHub Actions**, workflow "CI", read through the REST API:

| Head | Push run | Pull request run | Result |
|---|---|---|---|
| 0896cf8 | 52539264924 | 52539273767 | success |
| 09aa539 | 52545589847 | 52545603090 | success |
| d0399d6 | 52552848230 | 52552860935 | success, 12 jobs |
| 313db07 | 52559911266 | 52559921825 | success |
| 29894c4 | 52561230307 | 52561244162 | success, 12 jobs, every step |

The job logs of the d0399d6 and 29894c4 push runs show:
- **Checks** on Node 22.24.0, 24.24.0 and 26.15.0: 14 packages and 338 tests each, smoke 14/14, pnpm 12.31.0;
- **Tests with zod 3:** 13 packages and 323 tests each.

The logs were fetched through the API's redirect, without sending the token to the log host, then deleted. There were no fix cycles. This report's own commit changes only `reports/`, `LOGS.md` and `PHASES.md`; its CI runs after the push, so its result is not in this file.

### PR #2 description

The changes warranted it: a new HTTP default, eleven fixes and new check results. PR #2's body was replaced through `PATCH /repos/arhat-dahiwale/trpc-mcp-agent/pulls/2`, with a body that holds `body` only, through a helper that refuses any other write. The result is recorded in LOGS.md, Session 22. The old text stays in the description's edit history on GitHub.

## Left on this machine

- **Docker images:** `trpc-mcp-demo-backend` and `trpc-mcp-demo-playground`, rebuilt from d0399d6, so their previous builds are dangling. Nothing was pruned, because pruning could touch other projects' images. `node:22`, `node:24`, `node:26` and the gitleaks image were already there.
- **Docker volumes:** as before (`trpc-mcp-ci-pnpm-store`, `trpc-mcp-demo_pgdata`, `trpc-mcp-demo_redisdata`).
- **Containers:** `trpc-mcp-redis` and `trpc-mcp-postgres` were stopped when the run began. It started them, then stopped them. No other project's container was touched.
- **Deleted at the end:**
  - this run's temp folder `%TEMP%\run6`: the API helper and other scripts, the npm READMEs, logs, the tree copy and the dry-run's empty npmrc;
  - `ci:linux`'s log folder `%TEMP%\trpc-mcp-ci-bNxO1y`.
  
  Seven older `trpc-mcp-ci-*` folders from earlier runs were left as they were. No process is left running.

## What a human must still do

1. **Review the new HTTP default** before releasing. `createHttpHandler` now answers 403 unless `Host`, and a browser's `Origin`, name loopback, or whatever `allowedHosts` and `allowedOrigins` list. Every deployment on a real hostname must set `allowedHosts` (or `"any"`). That is the safe default the brief asked for, and it is a visible change for anyone using the code from git.
2. **Release** with [RELEASE_RUNBOOK.md](../run-5/RELEASE_RUNBOOK.md), whose note at the top describes run 6's changes:
   - create the `trpc-mcp` npm organisation and a granular token, and add it as the `NPM_TOKEN` secret;
   - in the prompt, set `EXPECTED_HEAD` to the PR head; `REHEARSED_HEAD` is 29894c4;
   - the run-5 reports are already in the PR.
3. **Changesets:** none were added, so the first release stays 0.1.0. If you want a changelog entry for the run-6 changes, add one knowing it moves the release to 0.1.1 or 0.2.0.
4. **Decide on what is still open:**
   - N13 and N15, by design;
   - S6's remainder (no global task cap), S12, S13 and `maxRequestBodySize`;
   - a fallback for clients without the Tasks extension (`task_status`-style tools, as `@upstash/mcp-toolkit` has), which this project lacks.
5. **Demand:** review and send the [DEMAND_CHECK.md](../run-5/DEMAND_CHECK.md) drafts, or not, and review the rewritten `docs/ANNOUNCE.md` before posting it.
6. **Still open from runs 4 and 5:**
   - the freeze list in [API_REVIEW.md](../run-1/API_REVIEW.md), which now has the two new HTTP options to consider;
   - a branch protection rule for `main`;
   - the copyright holder;
   - Dependabot security updates;
   - the knip candidates;
   - a chat test with a real key;
   - an MCP Inspector session;
   - widening the MCP SDK range when the Tasks extension stabilises;
   - the merged branches `overnight/phases-0-6`, and now `overnight/run-5-reports`;
   - the "@trpc/server skills" approval;
   - `publishConfig.provenance`.
7. **This machine:** the dangling demo images, the older `%TEMP%\trpc-mcp-ci-*` folders, and the unused pnpm 12.8.1 folder that run 5 noted.
