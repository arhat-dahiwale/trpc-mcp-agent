# OVERNIGHT.md (run-4)

Unattended release-preparation run, 2026-12-22. Branch `overnight/release-prep`, created from `overnight/final` at `581a5a3`. This run pushed only that branch to origin and opened the draft pull request [#2](https://github.com/arhat-dahiwale/trpc-mcp-agent/pull/2) to `main`, which is not merged. `main` is unchanged at `217dca8`. Nothing was published, tagged or released, and `release.yml` never ran (it is not on the default branch). The decisions made without asking are listed in LOGS.md, Session 17. No task failed three times, so none is marked blocked.

> Two follow-up runs on 2026-12-27/28. The [first](#follow-up-run) moved the three Next.js apps to 16.5.3 and set up the first release as 0.1.0 with no pending changesets. The [second](#second-follow-up-run) made `release.yml` request provenance the way pnpm 12 reads it, pinned pnpm 12.31.0, cleared the remaining Next, hono and cross-spawn advisories and fixed the landing footer. The second run's [list of what a human must still do](#what-a-human-must-still-do-after-the-second-follow-up) replaces the earlier lists.

- Branch: https://github.com/arhat-dahiwale/trpc-mcp-agent/tree/overnight/release-prep
- Pull request: https://github.com/arhat-dahiwale/trpc-mcp-agent/pull/2 (draft, open, base `main`)
- Last CI runs before this report's commit, both on `8eb338c` and both successful: push [50960401996](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/50960401996), pull request [50960409908](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/50960409908). The commit that adds this report starts one more pair of runs, which this file cannot record.

## Tasks

| Task | Status | Commit | Verified |
|---|---|---|---|
| 1a. S16: the playground sets `X-Forwarded-For` from the connection | done | 666310d | 6 unit tests; a new Playwright test passes against the compose stack and fails against the old proxy (plain `next start`) |
| 1b. Freeze list covers the task-quota exports; `taskQuotaMessage` tagged `@experimental` | done | 6291911 | A TypeScript-compiler script lists all 95 exports: each is in exactly one list (4 were in none) |
| 1c. `pnpm ci:linux --node 26` | passed, so Node 26 was added | 4d01e43 | Node 26.15.1: all six steps, 307 passed, 0 skipped |
| 2. Secret scan before the push | done, nothing found | d71e50d (record only) | gitleaks 8.30.1 over all 72 commits and the working tree: no leaks; no env files, build output or large files tracked |
| 3. Repository hygiene | done | 308c33e | knip 6.57.0, reviewed by hand: 10 dependency entries and 5 aliases removed, no file deleted; all checks rerun |
| 4. Repository files and package metadata | done | bee5104 | publint and attw clean; smoke:tarballs 14/14; each tarball holds LICENSE, README and the new metadata |
| 5. Private vulnerability reporting | enabled | 071b4b1 (record only) | `PUT` 204; `GET` returns `{"enabled":true}` |
| 6. CI and release workflows | done | 418d191 | actionlint: no findings; smoke:tarballs in Linux containers on Node 22, 24 and 26 |
| FINISH, local, before the push | done | 93cd5ee (record) | [Final checks](#final-checks) |
| 7. Push, draft PR, CI | done, green after 1 fix cycle | 8eb338c (the fix) | [CI on GitHub Actions](#ci-on-github-actions) |
| 8. Final push with this report | done | this commit | The branch is pushed and the working tree is clean |

### 1a. S16, the sign-in rate limit

- Cause (run 3): Next's rewrites forward the client's request headers unchanged, and the demo backend's Better Auth rate limit reads the client address from `X-Forwarded-For`. A client that sent a new value with every request was never limited, and clients that sent none shared one limit.
- Fix: the playground now runs a small custom Next server, `apps/playground/server.ts` with `lib/playground-server.ts` and `lib/client-address.ts`. It deletes any client-sent `X-Forwarded-For`, `Forwarded` or `X-Real-IP` and sets `X-Forwarded-For` to the connection's address, for every request and every WebSocket upgrade, before Next's rewrites run. `pnpm start` and `pnpm dev` both use it, so `tsx` joins the playground's dependencies (the version every other package uses). Next 16 middleware cannot do this, because `NextRequest` has no peer address.
- Tests: `lib/playground-server.test.ts` has 6 unit tests:
  - spoofed values are replaced;
  - a missing header is set;
  - client values are dropped when the connection has no address;
  - four requests with rotated headers all reach Next with one address;
  - an upgrade is rewritten before Next's own listener sees it;
  - a failing handler answers 500 with an empty body.
- E2E test: `e2e/sign-in-rate-limit.spec.ts` sends 31 wrong-password sign-ins through the stack, each with a new `X-Forwarded-For`, and expects a 429. It then waits out the window (`X-Retry-After`), so a rerun is not throttled. It skips itself when rate limiting is off (development mode) and fails when only the spoofed requests escape the limit.
- Negative check: I started the same image with plain `next start` (the old proxy) on port 3000. The test failed there with "the limit holds without the header, so the spoofed header bypassed it".
- After the fix, the sessions on the compose stack record `172.26.0.1`, the Docker gateway (the real peer), as their address. The backend no longer logs Better Auth's shared-bucket warning.
- Docs updated: the `auth.ts` comment, ARCHITECTURE section 7, the README's "Known limitations", and "Update after run 4" in SECURITY_REVIEW.md.

### 1b. Freeze list

`TaskQuotaExceededError`, `taskQuotaMessage`, `assertValidTaskQuota` and `DEFAULT_MAX_ACTIVE_TASKS_PER_PRINCIPAL` joined the experimental list in `reports/run-1/API_REVIEW.md`. The review also notes the quota options, which are fields of types already in that list, and that `ToolErrorCode` gained `TOO_MANY_REQUESTS` in run 3. `taskQuotaMessage` is now tagged `@experimental` (TSDoc only), and the `task-quota` changeset says so.

### 1c. Node 26

`pnpm ci:linux --node 26` passed every step: install 49 s, typecheck 44 s, lint 16 s, test 27 s, build 40 s, check:publish 7 s. Node 26 therefore joined the CI matrix and the `ci:linux` default. Found along the way: the `node:26` image has no corepack (Node 25 and later stopped shipping it), so CONTRIBUTING now names `npm install -g pnpm@<version>` as the fallback to `corepack enable`.

### 2. Safety scan

- gitleaks 8.30.1 (Docker image `zricethezav/gitleaks`, `--redact`, so no value can appear in the output) found no leaks:
  - `git --log-opts=--all` over all 9 refs: 64 commits with content;
  - the one merge commit, `114d9b3`, scanned again with `-m`;
  - one rename-only commit, `6255dde`, which adds no content;
  - `dir` over a copy of the 305 tracked and untracked, non-ignored files;
  - the history again right before the push: 70 commits with content of 72.
- A broad pattern pass (private keys, credentialed URLs, password, secret and token assignments, provider key shapes; values never printed) found 35 lines. All were demo placeholders, test fixtures or code. `.env.example` holds `USER:PASSWORD`, "replace with a long random string" and empty keys.
- Tracked files: `.env.example` is the only env file. No `node_modules`, `dist`, `.next`, `coverage`, `.turbo`, log or key file is tracked or was ever committed. Nothing is over 5 MB; the largest file and the largest blob in history are both `pnpm-lock.yaml` (258 KB). There is no ignored `.env` or key file on disk either.

### 3. Repository hygiene

- Remote: `origin` is https://github.com/arhat-dahiwale/trpc-mcp-agent.git, a public repository with default branch `main` and no token in the URL. `gh api user` returns `arhat-dahiwale`. There was nothing to create.
- Removed, each found by knip and confirmed with a grep for imports:

| Removed | Where | Reason |
|---|---|---|
| devDependency `vitest` | root `package.json` | Every package declares its own; nothing runs vitest from the root |
| `@trpc-mcp/ai-sdk`, `@trpc-mcp/test-utils` | `examples/quickstart` | Never imported (the quickstart covers the README's router and stdio server only) |
| devDependency `@trpc-mcp/test-utils` | `examples/bullmq-jobs`, `http-hono`, `http-next`, `stdio-demo` | Never imported |
| duplicate devDependency `@trpc-mcp/core` | `packages/ai-sdk`, `mcp`, `otel`, `tasks-bullmq` | Already in `dependencies`; tsup keeps it external either way |
| `resolve.alias` entries for `@trpc-mcp/test-utils` and `@trpc-mcp/ai-sdk` | the vitest configs of `examples/quickstart`, `bullmq-jobs`, `http-hono`, `http-express` | Aliases for packages these examples never import |

- No file was deleted. knip's five "unused files" are fixtures that tests spawn by path (`packages/mcp/src/fixtures/stdio-server.ts`, `tasks-stdio-server.ts`, `packages/tasks-bullmq/test/fixtures/app.ts`) and two landing scripts named in LOGS.md. Its remaining dependency findings are false positives: `zod-to-json-schema` is an optional peer loaded at run time, and `tsx`, `@trpc-mcp/mcp` and `@modelcontextprotocol/server` are used by those spawned fixtures.
- After the cleanup: typecheck 21/21, lint 16/16, test 19/19 (307 passed), build 8/8, check:publish 13/13.

### Candidates for human review

- `apps/landing/scripts/make-favicon.mjs` (regenerates `app/favicon.ico`) and `apps/landing/scripts/serve-static.mjs` (serves the static export). No package script uses them; only LOGS.md names them. Either wire them into `apps/landing/package.json` or delete them.
- knip reports 8 unused exports and 6 unused exported types, all left as they are:
  - `listProcedurePaths` and `readProcedure` in `packages/core/src/introspect.ts`, and `toSdkTaskStore` in `packages/mcp/src/tasks.ts`, are used inside their own modules;
  - the rest are in the examples and the playground.
- `.prettierignore` repeats patterns that `*.md` and `.gitignore` already cover (for example `packages/*/README.md` and `dist/`). They are harmless, and I left them.
- Naming: the README title is "trpc-agent", the repository is `trpc-mcp-agent`, and the packages are `@trpc-mcp/*`.

### 4. Repository files and package metadata

- LICENSE (MIT, 2026) names `arhat-dahiwale` in the root and in each of the five packages; the copies are byte-identical. The effective `git config user.name` is the repo-local `Agent`, an identity set for automated commits, so I used the fallback, the GitHub account name, which is also the global `user.name`. The landing page footer no longer says "trpc-mcp contributors".
- SECURITY.md:
  - only the latest 0.x minor is supported;
  - reports go through GitHub private vulnerability reporting (https://github.com/arhat-dahiwale/trpc-mcp-agent/security/advisories/new);
  - if that form is unavailable, the fallback is a public issue titled "Security contact request" with no details;
  - it lists what to include and promises best-effort handling with no response-time guarantee;
  - the published packages are in scope and the demo app is not;
  - durable tasks are experimental;
  - there is no email address.
- New files:
  - CODE_OF_CONDUCT.md: Contributor Covenant 2.1, the official text with attribution; reports go through the same private route.
  - SUPPORT.md.
  - `.changeset/README.md`.
  - `.github/PULL_REQUEST_TEMPLATE.md`.
  - `.github/CODEOWNERS`: `* @arhat-dahiwale`.
  - `.github/dependabot.yml`: npm and github-actions, weekly, grouped, at most 5 open pull requests each; the pinned MCP SDK gets its own group.
  - `.editorconfig`.
- Checked and kept: the issue templates (blank issues allowed, a link to the security policy), `.changeset/config.json`, `.nvmrc` (22).
- `.gitattributes` already had `* text=auto eol=lf`. No file has CRLF in the index or the working tree, and a renormalize in a temporary index changed nothing. It gains `*.woff2 binary`.
- `.gitignore` now ignores `.env.*`, except `.env.example`.
- Package metadata for all five packages: keywords, `author` (name and GitHub URL), `homepage`, `bugs`, `repository` (`git+https://github.com/arhat-dahiwale/trpc-mcp-agent.git` with `directory`), and `publishConfig` with `access: "public"` and `provenance: true`. My script checked that names, versions, exports, files, `sideEffects` and dependencies are unchanged. Changeset: `package-metadata` (patch).
- README: a CI badge, a "Contributing and security" section, and `[MIT](./LICENSE)`. The GIF placeholder comment is gone. The architecture SVG stays, because it renders on GitHub, and the package READMEs that ship to npm have no images.
- Leftover search: the remaining hits are form-field `placeholder` attributes, the demo's `todo` task status, AGENTS.md's rule about `.env.example`, and the landing test that forbids placeholders.
- Checks: publint "All good!" and attw "No problems found" for all five packages, and `smoke:tarballs` 14/14. Each tarball holds LICENSE with the new holder, README, and the new `repository` and `publishConfig` fields, and `workspace:*` is rewritten to `0.1.0`. `pnpm --filter @trpc-mcp/otel publish --dry-run` exits 0 with `provenance: true` ("Skip publishing ... (dry run)").

### 5. Private vulnerability reporting

`gh api -X PUT repos/arhat-dahiwale/trpc-mcp-agent/private-vulnerability-reporting` answered `HTTP/2.0 204 No Content`. `GET` now returns `{"enabled":true}`; it returned `{"enabled":false}` at the start of the run. No other repository setting was changed.

### 6. CI workflows

- `ci.yml` runs on pushes to every branch and on pull requests, with `contents: read` and one concurrency group per event and ref.
  - Job `checks`, on Node 22, 24 and 26 with Redis 8 and Postgres 17 service containers: install with the frozen lockfile, typecheck, lint, test, build, check:publish and smoke:tarballs.
  - Job `zod3`, on the same Node versions: `pnpm test:zod3`.
  - The pnpm store is cached by `setup-node`.
  - Before this run, the CI Postgres tests always skipped for lack of a service, and smoke:tarballs did not run in CI.
- `release.yml` still runs only for pushes to `main`. Its `credentials` job runs only for `main` in this repository. It checks the `NPM_TOKEN` secret and the `NPM_TRUSTED_PUBLISHING` variable; with neither set, it prints a `::notice` titled "Release skipped" and the release job is skipped. The release job uses Node 24, for npm 11, and the input names of changesets/action v2.
- Every action is pinned to a commit SHA with a version comment: actions/checkout v7.0.1, actions/setup-node v7.2.0, pnpm/action-setup v6.1.1, changesets/action v2.2.0. The old v4 pins ran on the deprecated node20 action runtime.

### 7. CI on GitHub Actions

| Cycle | Commit | Runs | Result | Cause and fix |
|---|---|---|---|---|
| 1 | 93cd5ee | [push](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/50958905560), [PR](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/50958945972) | failure | The three Checks jobs passed. The three zod 3 jobs failed: `examples/backend/test/backend.test.ts` imports Better Auth, which needs zod 4 (`TypeError: sessionSchema.loose is not a function` under zod 3). This is not a Linux problem; the old CI never reached that test because it had no Postgres. The packages' zod 3 support is what the job checks, so `pnpm test:zod3` now excludes `examples-backend`, which still runs under zod 4 in the Checks jobs. Locally under zod 3.25.76: 13 packages, 292 passed |
| 2 | 8eb338c | [push](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/50960401996), [PR](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/50960409908) | success | All 12 jobs green |

Results of cycle 2, read from the job logs of the push run (the pull request run matched):

| Job | Time | Tests | Skipped | smoke:tarballs |
|---|---|---|---|---|
| Checks (node 22) | 146 s | 307 passed in 14 packages | 0 | 14/14 |
| Checks (node 24) | 128 s | 307 passed | 0 | 14/14 |
| Checks (node 26) | 136 s | 307 passed | 0 | 14/14 |
| Tests with zod 3 (node 22, 24, 26) | 64, 76, 62 s | 292 passed in 13 packages, each | 0 | - |

## Final checks

Local checks, on `418d191` (the last code change before the push), with `CI=true` and Redis on 6399 and Postgres on 5439:

| Check | Where | Result |
|---|---|---|
| `turbo run typecheck --force --continue` | Windows, Node 24.2.0 | 21/21 tasks, 0 cached |
| `turbo run lint --force --continue` and `prettier --check .` | same | 16/16; prettier clean |
| `turbo run test --force --continue` | same | 19/19; 307 passed, 0 failed, 0 skipped; type tests: no errors |
| `turbo run build --force --continue` | same | 8/8 |
| `turbo run check:publish --force --continue` | same | 13/13; publint and attw clean for all five packages |
| `pnpm ci:linux` (default now 22, 24, 26) | node:22 22.24.0, node:24 24.24.0, node:26 26.15.1, fresh redis:8-alpine and postgres:17-alpine | all six steps pass on each; 307 passed, 0 skipped on each (535 s) |
| `pnpm smoke:tarballs` | Windows, Node 24.2.0 | 14/14 (@trpc/server 11.37.2, ai 7.1.15, bullmq 6.9.0, ioredis 5.11.1, zod 4.6.7, MCP SDK 2.6.0) |
| `smoke:tarballs` in Linux containers | node:22, node:24, node:26 | 14/14 each |
| `docker compose up --build -d` | Docker Desktop | both images rebuilt (233 s); backend chat model `demo (scripted-tools)`; playground "[playground] ready ... (production)" |
| Playwright E2E | Chromium against the compose stack | 6 passed, 0 failed, 0 skipped (1.3 min), `retries: 0` |
| `docker compose down` | | containers and network removed; volumes kept |
| `pnpm test:zod3` | Windows, zod 3.25.76 | 13 packages, 292 passed, 0 skipped (workspace restored to zod 4 afterwards) |
| `pnpm size` | Windows | min+gzip: core 6.60 KB (limit 15 KB), mcp 3.00 KB, tasks-bullmq 3.09 KB, otel 0.64 KB, ai-sdk 0.50 KB |

Tests per package, identical on Windows, in the three Linux containers and in the three GitHub Actions Checks jobs:

| Package | Tests | Package | Tests |
|---|---|---|---|
| core | 127 | examples-backend | 15 |
| mcp | 78 | examples-http-hono | 5 |
| ai-sdk | 17 | examples-http-express | 4 |
| tasks-bullmq | 20 | examples-http-next | 4 |
| otel | 5 | examples-bullmq-jobs | 3 |
| docs | 10 | examples-quickstart | 1 |
| landing | 10 | playground | 8 |

The total is 307 (301 in run 3; the playground gained 6). No test was skipped in any run: local, the three Linux containers, the six GitHub Actions jobs, and the E2E suite. The suites that skip without services ran every time: tasks-bullmq (20 tests, Redis), examples-bullmq-jobs (3, Redis) and examples-backend (12 of 15, Redis and Postgres). The new rate-limit E2E test would skip itself against `pnpm dev`; against compose it ran and passed.

## Not run in this run

- `pnpm peer-matrix`: not part of this brief. Its last run was in run 2.
- `pnpm audit`: not part of this brief. Run 3 counted 56 advisories, all in the demo apps (S15).
- The chat against a real model (no API key on this machine), an MCP Inspector session, and the observability compose profile.
- `release.yml`: by design. It is not on the default branch, so it cannot run until the PR is merged.

## Left on this machine

- Docker images:
  - `trpc-mcp-demo-backend` (1.91 GB) and `trpc-mcp-demo-playground` (1.93 GB), built from this branch;
  - `node:26` (1.81 GB, pulled for task 1c), `node:24`, `node:22` and `node:20` (from earlier runs; `node:20` is no longer used);
  - `zricethezav/gitleaks:latest` and `:v8.30.1` (77 MB) and `rhysd/actionlint:latest` (102 MB), pulled in this run.
- Volumes: `trpc-mcp-ci-pnpm-store` (853 MB, the `ci:linux` cache), `trpc-mcp-demo_pgdata` (49 MB) and `trpc-mcp-demo_redisdata` (0.3 MB). `docker compose down` keeps the last two on purpose.
- The local test containers `trpc-mcp-redis` (6399) and `trpc-mcp-postgres` (5439) had stopped before the run. This run started them and stopped them again at the end.
- Logs in the temp directory (`run4-*`, and the `ci:linux` logs in `trpc-mcp-ci-*`). The portable GitHub CLI and its helper scripts in `%TEMP%\run4-gh` were deleted at the end; they never stored a token. No background processes are left.

## What a human must still do

1. **Review draft PR #2 and merge it when you are satisfied.** It holds 53 commits from runs 1 to 4, and CI is green on it. Dependabot and `release.yml` only take effect from `main`, so both start after the merge. Consider a branch protection rule for `main` that requires the CI checks; this run was not allowed to change repository settings, and `main` is unprotected.
2. **Set up npm publishing:**
   - Create the `@trpc-mcp` npm scope.
   - For the first publish, add an `NPM_TOKEN` repository secret (an automation token). Trusted publishing can only be configured for packages that already exist.
   - Then, optionally, configure trusted publishing for the five packages, set the repository variable `NPM_TRUSTED_PUBLISHING=true`, and delete the token. First check that the publish path (pnpm 12 through `changeset publish`) supports npm's OIDC flow; this run did not verify that.
3. **Approve or change the freeze list** in [API_REVIEW.md](../run-1/API_REVIEW.md). That includes the four core exports in the "not proposed for freeze" list (`pathMatchesGlob`, `pathMatchesGlobs`, `deriveAnnotations`, `isZodV4Schema`).
4. **Accept the breaking changes** for the first release (pre-1.0 minors, each with a changeset):
   - `engines.node >=22`;
   - the required `auth` option in `createHttpHandler`;
   - the `ToolCallResult` union;
   - `ToolErrorCode` gaining `TOO_MANY_REQUESTS`;
   - `longRunning` removed;
   - `introspectRouter` no longer exported;
   - the default quota of 10 working tasks per caller.
5. **Decide the open security findings** ([SECURITY_REVIEW.md](../run-2/SECURITY_REVIEW.md), README "Known limitations"):
   - a global cap on stored tasks;
   - S12 (timing) and S13 (the demo call log);
   - S15: upgrade Next.js to 16.4.5 or later in `apps/*` and `examples/http-next`, then rerun the E2E suite;
   - whether `createHttpHandler` should expose `maxRequestBodySize`.
6. **Confirm the copyright holder.** LICENSE now says `arhat-dahiwale`, the GitHub account name, because the repo-local `git config user.name` is `Agent`. If you want your legal name there, change the six LICENSE files and the landing footer.
7. **Review the repository's security settings.** Dependabot security updates are disabled, while secret scanning and push protection are on. This run enabled only private vulnerability reporting.
8. **Check the items under [Candidates for human review](#candidates-for-human-review).**
9. **Remaining manual items:**
   - try the chat with a real key;
   - run an MCP Inspector session against `/mcp`;
   - the demand check (D7);
   - the announcement (draft in `docs/ANNOUNCE.md`);
   - record a README GIF if you want one.
10. **Widen the MCP SDK range** when the SDK drops the experimental tag on Tasks or ships 2.7: rerun `pnpm peer-matrix`, then widen `~2.6.0`. Dependabot's `mcp-sdk` group will open that pull request.
11. **Old remote branch:** `overnight/phases-0-6` was merged in PR #1 and can be deleted. This run was not allowed to delete remote branches.
12. **Free the disk space** if you do not need it:
    - `docker volume rm trpc-mcp-ci-pnpm-store`;
    - `docker image rm node:20 zricethezav/gitleaks:latest zricethezav/gitleaks:v8.30.1 rhysd/actionlint:latest`;
    - `docker image rm trpc-mcp-demo-backend trpc-mcp-demo-playground`;
    - to delete the demo data too, `docker volume rm trpc-mcp-demo_pgdata trpc-mcp-demo_redisdata`.

## Follow-up run

Unattended, 2026-12-27/28, on `overnight/release-prep` from `2b9724d`. The brief kept run 4's autonomy rules and hard limits and added one permission: delete the pending changesets and edit package versions. It also said never to publish, tag or merge. This run pushed four commits to the branch and nothing else. PR #2 is still a draft, `main` is unchanged at `217dca8`, and nothing was published, tagged or released. The decisions made without asking are in LOGS.md, Session 19. No task failed, so none is marked blocked.

| Task | Status | Commit | Verified |
|---|---|---|---|
| 0. Commit the session-18 readiness check | done | 84ac034 | LOGS.md only |
| 1. Next.js 16.5.3 in the playground, landing page and docs site | done | afdaee7 | The three apps' typecheck, lint, tests and builds; a header probe against an echo backend; Playwright 6/6 on the rebuilt compose stack |
| 2a. First release as 0.1.0: 16 changesets deleted, tasks-bullmq 0.0.0 to 0.1.0 | done | 783e9da | `pnpm changeset publish-plan`: the five packages at 0.1.0 under `latest` |
| 2b. A first-release section in the root README and the five package READMEs | done | 8301ce3 | Landing tests, which read the README, 10/10; smoke:tarballs 14/14 |
| 2c. Does a merge to `main` with no pending changesets publish? | yes; no functional change to the workflow | 783e9da (header comment only) | [The release path](#the-release-path) |
| 3. All checks, E2E, push, CI | done, CI green on the first try | this commit records it | [Checks in the follow-up](#checks-in-the-follow-up) |

### 1. Next.js 16.5.3

- Version: 16.5.3, the latest 16.x on npm (published 2026-12-17). 16.6 exists only as a canary and there is no 17.x. The GitHub advisory database lists 45 advisories for `next@16.1.1` and none for 16.4.5 or 16.5.3.
- No breakage to fix. `next build` (Turbopack) passes for all three apps without warnings, and their typecheck, lint and tests pass. Two comments that name the verified Next version changed (`apps/playground/server.ts`, `lib/playground-server.ts`).
- The S16 fix still works. Next 16.5 proxies rewrites with `httpxy` instead of its bundled `http-proxy`, with the same options as before: `changeOrigin`, `ignorePath`, `ws`, and only `x-forwarded-host` added. `xfwd` stays off and request headers are copied, so the playground server's value is the only `X-Forwarded-For` the backend sees. Checked three ways:
  - An echo backend behind the production server and the development server. With no header, a spoofed value, a spoofed list plus `Forwarded` and `X-Real-IP`, and three rotated values, the backend received `x-forwarded-for: ::ffff:127.0.0.1` every time and never `Forwarded` or `X-Real-IP`.
  - The Playwright rate-limit test on the rebuilt compose stack passed.
  - The five sessions the E2E run created recorded `172.26.0.1`, the compose network's gateway and so the real peer. The backend logged no client-IP warning.
- The playground no longer prints run 3's `DEP0060` warning, which came from the `http-proxy` copy that 16.5 no longer bundles.
- Not changed, because the brief names the three apps only: `examples/http-next` still pins `next@16.1.1`. pnpm also resolves that copy as the optional `next` peer of `@trpc/server` and Better Auth in the other workspace packages. So `pnpm audit --prod` still reports the same 45 Next advisories, plus `postcss` 8.4.31 and `sharp` 0.34.5, which come with that Next. None of their paths go through `apps/*`. Upgrading `examples/http-next` is a one-line change that would clear them.
- `pnpm audit --prod` also reports these, all outside this brief:
  - `cross-spawn` 7.0.6 (critical: command injection on Windows when spawning batch files), via `@react-three/drei` and `cross-env` in the landing page, and via `@ai-sdk/react` and `@ai-sdk/mcp` in the playground;
  - `hono` 4.13.16 (low) in `examples/http-hono`;
  - `semver` 7.8.5 (moderate), via `bullmq` in the demo backend and via Next's `sharp`;
  - `pnpm` 12.8.1 itself (critical: a path traversal out of the global virtual store, fixed in 12.10.0). That is the version `packageManager` pins and CI uses.
  - Totals: 6 critical, 22 high, 25 moderate, 5 low.

### 2. First release as 0.1.0

- All 16 pending changesets are deleted; `.changeset/README.md` and `config.json` stay. `@trpc-mcp/tasks-bullmq` is now 0.1.0, like the other four. The lockfile did not change, and `pnpm install --frozen-lockfile` passes.
- `pnpm changeset publish-plan` uses Changesets CLI 3.0.3 and pnpm 12.8.1, the versions CI uses. It found none of the five packages on npm. It plans `@trpc-mcp/core@0.1.0` first, then `ai-sdk`, `mcp`, `otel` and `tasks-bullmq`, all at 0.1.0 under `latest`.
- `pnpm changeset status` now exits 1 with "Some packages have been changed but no changesets were found". That is expected without changesets, and no workflow runs it. Changes after 0.1.0 need changesets again.
- The root README and each package README have a "First release: 0.1.0" section. It says what 0.1.0 includes and marks the durable-task APIs and all of `@trpc-mcp/tasks-bullmq` experimental. The sections are prose only, because `smoke:tarballs` and the landing tests read the root README's code blocks, packages table and quickstart.
- No changeset was added for the README changes, although AGENTS.md asks for one for public changes: any changeset would bump the first release past 0.1.0.
- No package has a `CHANGELOG.md`, so 0.1.0 ships without one. The root README section is its release note. The changelogs start with the next release.

### The release path

Merging PR #2 into `main` publishes the five packages at 0.1.0, as soon as an `NPM_TOKEN` secret exists. Each step was read in the source at the pinned version:

1. **Trigger.** `release.yml` runs on pushes to `main` only. Its `credentials` job runs only for `refs/heads/main` in this repository and sets `configured=true` when `NPM_TOKEN` is set or `NPM_TRUSTED_PUBLISHING` is `true`. The release job checks the ref again. There is no `pull_request`, tag or `workflow_dispatch` trigger, so no other branch can publish. The release job runs lint, typecheck, build, check:publish and the bundle-size check before it publishes.
2. **No version pull request.** In changesets/action v2.2.0 (`src/index.ts` at the pinned SHA `8e7ff653`), no changesets plus a `publish-script` means: log "No changesets found. Attempting to publish any unpublished packages to npm" and run the script. `.changeset/README.md` is not a changeset: `@changesets/read` skips it, and reading the folder returns 0 changesets.
3. **Publish.** `publish-script` is `pnpm release`, which runs `pnpm build && changeset publish`. Changesets CLI 3.0.3 publishes every non-private package whose version is not on the registry. It runs `pnpm publish --json --access public --tag latest --no-git-checks` in dependency order, and pnpm rewrites `workspace:*` to `0.1.0`.
4. **Authentication.** setup-node v7.2.0 (`src/authutil.ts`) writes `$RUNNER_TEMP/.npmrc` with `//registry.npmjs.org/:_authToken=${NODE_AUTH_TOKEN}` and exports `NPM_CONFIG_USERCONFIG`. The release step sets `NODE_AUTH_TOKEN` from the secret. The v2 action writes no `.npmrc` of its own (v1 did). pnpm 12.8.1 reads that file: with a dummy token in such a file, `pnpm whoami` failed with "401 Unauthorized", which is an authenticated attempt, instead of "You must be logged in".
5. **Tags and releases.** After publishing, the CLI creates annotated tags such as `@trpc-mcp/core@0.1.0`, and the action pushes them through the GitHub API. It creates no GitHub releases, because the action skips a package that has no `CHANGELOG.md`. A release can be written by hand from a tag; `docs/ANNOUNCE.md` has a draft.

Changed: only the header comment of `release.yml` (the no-changeset path, the granular token npm now requires, the 2027-02-28 cutoff for such tokens) and the release bullet of `.changeset/README.md`. actionlint 1.7.12: no findings.

What this means for the human: **the merge is the release.** No version pull request stands between merging PR #2 and npm. If the secret is added after the merge, re-running the skipped Release run, or the next push to `main`, publishes.

Not verifiable without publishing:

- **Provenance.** The workflow asks for it with `NPM_CONFIG_PROVENANCE` and each package's `publishConfig.provenance`. pnpm 12's documentation names only `--provenance`, the `provenance` setting and `PNPM_CONFIG_PROVENANCE`. A dry run outside CI exits 0 even with `--provenance`, so it shows nothing. 0.1.0 may therefore go out without a provenance statement; the npm package page shows whether it has one. Adding `PNPM_CONFIG_PROVENANCE: "true"` to the release step would request it the documented way. I did not add it: publishing does not need it, and only a real publish can test it.
- **Trusted publishing.** Without `NPM_TOKEN`, `NODE_AUTH_TOKEN` is empty. Whether pnpm then falls back to OIDC is untested. This matters only after the first release.

### Checks in the follow-up

Local checks on the four commits (8301ce3), Windows, Node 24.2.0, `CI=true`, Redis on 6399 and Postgres on 5439:

| Check | Result |
|---|---|
| `turbo run typecheck --force --continue` | 21/21, 0 cached |
| `turbo run lint --force --continue` and `prettier --check .` | 16/16, 0 cached; prettier clean |
| `turbo run test --force --continue` | 19/19, 0 cached; 307 passed, 0 failed, 0 skipped; type tests: no errors. The per-package counts match run 4's table |
| `turbo run build --force --continue` | 8/8, 0 cached |
| `turbo run check:publish --force --continue` | 13/13; publint "All good!" and attw "No problems found" for all five packages |
| `pnpm smoke:tarballs` | 14/14, including `pack @trpc-mcp/tasks-bullmq@0.1.0` (resolved @trpc/server 11.37.2, ai 7.1.20, bullmq 6.9.2, ioredis 5.11.1, zod 4.6.7, MCP SDK 2.6.0) |
| `docker compose up --build -d` | Both images rebuilt (255 s); the playground image has Next 16.5.3 |
| Playwright E2E | 6 passed, 0 failed, 0 skipped (1.3 min), `retries: 0` |
| `docker compose down` | Containers and network removed; volumes kept |
| gitleaks 8.30.1, before the push | No leaks in all refs (76 commits), in the 4 new commits, or in the 298 tracked and untracked files |

CI on GitHub Actions for 8301ce3: push run [52158602885](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/52158602885) and pull-request run [52158608184](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/52158608184), both `success` on the first try, with no fix cycle. All 12 jobs passed and every step succeeded:

- Checks on Node 22, 24 and 26: install, typecheck, lint, test, build, check:publish and smoke:tarballs, in 117 to 158 s.
- Tests with zod 3 on the same versions, in 64 to 74 s.

The job logs were not read, so per-job test counts are not recorded here. Reading them needs a signed-in request, and using the stored GitHub credential for that was blocked in this session. The commit that adds this section starts one more pair of runs, which this file cannot record.

### Left on this machine after the follow-up

- The images `trpc-mcp-demo-backend` and `trpc-mcp-demo-playground`, rebuilt from this branch; they replace run 4's. The volumes `trpc-mcp-demo_pgdata` and `trpc-mcp-demo_redisdata` are kept, as before.
- The local test containers `trpc-mcp-redis` and `trpc-mcp-postgres`, stopped again.
- Logs in the temp directory (`run4b-*.log`). The probe folders are deleted, and no background processes are left.

### What a human must still do now

This list replaced the one at the end of the original report; the [second follow-up's list](#what-a-human-must-still-do-after-the-second-follow-up) replaces both.

1. **Review PR #2 and decide when to release.** Merging it publishes 0.1.0 as soon as `NPM_TOKEN` exists; no version pull request comes first. PR #2 is still a draft. Its description is out of date: the section "Breaking changes for the first release (pre-1.0 minors, each with a changeset)" no longer applies, and this run had no signed-in GitHub access to edit it. Consider a branch protection rule for `main` that requires the CI checks.
2. **Set up npm:**
   - Create the `@trpc-mcp` org.
   - Create a granular access token with read and write access to the `@trpc-mcp` scope and "Bypass 2FA" on. Access to the organization alone cannot publish.
   - Add the token as the `NPM_TOKEN` repository secret.
   - npm plans to expire such tokens on 2027-02-28. After the first release, set up trusted publishing for each package and allow `npm publish` there; the first publish through it must happen within 2 days. Then set `NPM_TRUSTED_PUBLISHING=true`, check that a release works without the token, and delete the token.
3. **After the release:**
   - install the packages in an empty folder and run the README quickstart;
   - check the npm pages for provenance;
   - write GitHub releases from the tags if you want them.
4. **Approve or change the freeze list** in [API_REVIEW.md](../run-1/API_REVIEW.md), as before. Item 4 of the old list, accepting the breaking changes, is moot: 0.1.0 is the first version on npm, so nothing breaks for anyone.
5. **Security:**
   - upgrade `next` in `examples/http-next`, the rest of S15;
   - move `packageManager` to pnpm 12.10.0 or later;
   - decide on `cross-spawn` (landing page, playground) and `hono` (`examples/http-hono`);
   - still open from before: the global task cap, S12, S13 and `maxRequestBodySize`.
6. **Landing page:** its footer says "pre-alpha — the API may change before 0.1.0". Change it once 0.1.0 is out.
7. **Still open from the old list:** the copyright holder (item 6), the repository's security settings (item 7), the candidates for human review (item 8), the manual items (item 9), widening the MCP SDK range (item 10), the old remote branch (item 11) and disk space (item 12).

## Second follow-up run

Unattended, 2026-12-28, on `overnight/release-prep` from `c4b5574`, under the same rules and hard limits; never publish, tag or merge. This run pushed four commits, then this report. PR #2 is still a draft, `main` is unchanged at `217dca8`, and nothing was published, tagged or released. The decisions made without asking are in LOGS.md, Session 20. No task failed.

| Task | Status | Commit | Verified |
|---|---|---|---|
| 1. Provenance: use the setting pnpm honours | done: `PNPM_CONFIG_PROVENANCE: "true"` replaces `NPM_CONFIG_PROVENANCE` | 6a3346f | pnpm docs, installed help and changelog, pnpm's source at v12.31.0, local dry runs ([details](#1-provenance)) |
| 2. pnpm 12.31.0 | done | e00f7e8 | Every check below ran on 12.31.0, including `ci:linux` and the Docker build |
| 3. Next in `examples/http-next`, hono, cross-spawn | done | d236754 | `pnpm audit --prod`: 1 moderate advisory left, down from 58 |
| 4a. Landing page footer | done | 027d0a4 | The built page shows the new line; landing tests 10/10 |
| 4b. PR #2 description | text below, to paste | this commit | Not edited: no signed-in GitHub access |
| 5. All checks, E2E, push, CI | done, CI green on the first try | this commit records it | [Checks in the second follow-up](#checks-in-the-second-follow-up) |

### 1. Provenance

What pnpm 12 reads, from four sources:

- **Docs.** pnpm.io/cli/publish names three ways to ask for provenance: the `--provenance` flag; the `provenance` setting in `pnpm-workspace.yaml` or the global `config.yaml`; and `PNPM_CONFIG_PROVENANCE`, which overrides the config files. The flag overrides both. When nothing is set, trusted publishing decides, and under trusted publishing pnpm adds provenance to a public package from a public repository. pnpm.io/settings: settings come from the command line, environment variables and `pnpm-workspace.yaml`; `.npmrc` is read only for auth, registry, TLS, proxy and local-address settings.
- **Installed help.** `pnpm publish --help` (12.8.1 and 12.31.0) lists only `--provenance`: "Generate a provenance attestation for the published package". It says nothing about `publishConfig` or environment variables.
- **Installed changelog** (12.31.0). 12.11.0 added `--no-provenance`, `--provenance=false` and `provenance: false` in `pnpm-workspace.yaml`. No entry mentions `NPM_CONFIG_PROVENANCE` or `publishConfig.provenance`.
- **Source at v12.31.0.** `pnpm/crates/config/src/env_overlay.rs` reads `PNPM_CONFIG_*` and `pnpm_config_*` only. Its header says pnpm does not read `npm_config_*` or `NPM_CONFIG_*`, except `NPM_CONFIG_WORKSPACE_DIR` and `userconfig`. It reads `provenance` from `PNPM_CONFIG_PROVENANCE` as JSON. In `pnpm/crates/cli/src/cli_args/publish/options.rs`, `--provenance` gives true, `--no-provenance` gives false, and otherwise the `provenance` setting decides; unset "leaves the decision to the OIDC flow". Nothing reads `publishConfig.provenance`.

So the old `NPM_CONFIG_PROVENANCE` in `release.yml` and the packages' `publishConfig.provenance` asked for nothing. Publishing with `NPM_TOKEN` is not trusted publishing, so 0.1.0 would have gone out without provenance. `release.yml` now sets `PNPM_CONFIG_PROVENANCE: "true"` in the publish step and keeps `id-token: write`. Its setup-node comment no longer says npm publishes. The flag could not be used, because Changesets builds the `pnpm publish` command itself. `provenance: true` in `pnpm-workspace.yaml` was not used either, because then every local publish would try to sign.

The local dry runs used pnpm 12.31.0 (`pnpm publish --dry-run`). Exactly what they show:

1. **The release step's publish command works with the setting.** In each of the five package directories, I ran the command Changesets runs (`pnpm publish --dry-run --json --access public --tag latest --no-git-checks`). The environment had `PNPM_CONFIG_PROVENANCE=true` and a token in an `.npmrc` named by `NPM_CONFIG_USERCONFIG`, as setup-node writes it. All five exited 0, each with JSON for `@trpc-mcp/<name>@0.1.0` and 9 files.
2. **The release job's credential path.** I repeated that inside a simulated GitHub Actions job with `id-token: write`. `GITHUB_ACTIONS` was set, and `ACTIONS_ID_TOKEN_REQUEST_URL` pointed at a local fake server. The registry was local too, so nothing could reach npm or Sigstore. pnpm first asked the OIDC endpoint for a trusted-publishing token (`audience=npm:<registry host>`). The fake server refused, pnpm logged "Skipped OIDC: ERR_PNPM_ID_TOKEN_GITHUB_INVALID_RESPONSE", fell back to the token and skipped the upload ("Skip publishing ... (dry run)"). That is the path the release job takes with `NPM_TOKEN`.
3. **A dry run never signs provenance.** I published a throwaway package five ways: with no setting, with `--provenance`, with `PNPM_CONFIG_PROVENANCE=true`, with `NPM_CONFIG_PROVENANCE=true`, and with `publishConfig.provenance: true`. The output and the requests were the same every time: one trusted-publishing token request, no `audience=sigstore` request, exit 0. So no dry run can show which setting pnpm honours.
4. **A dry run does show whether pnpm parses a setting.** `provenance: not-a-boolean` in `pnpm-workspace.yaml` fails with `ERR_PNPM_INVALID_SETTING` ("invalid boolean"), and the same value in `publishConfig.provenance` passes silently, because nothing reads it. For environment variables the test proves nothing: `json_field!` drops a value that is not JSON, so `PNPM_CONFIG_PROVENANCE=not-a-boolean` and `NPM_CONFIG_PROVENANCE=not-a-boolean` both pass. That `PNPM_CONFIG_PROVENANCE` is read rests on the docs and the source above.

Still untested: signing itself. The first real publish tests it, and each npm package page then shows whether a provenance statement exists. If signing fails, the publish step fails. Re-running the Release run is safe, because Changesets skips versions already on npm.

### 2. pnpm 12.31.0

- 12.31.0 is the latest 12.x (published 2026-12-25). The GitHub advisory database lists two entries for 12.8.1 (the critical GHSA-jg5c-8mvg-5wph and a duplicate of it) and none for 12.10.0, 12.30.1 or 12.31.0.
- Only `packageManager` holds the version. These read it:
  - `pnpm/action-setup` in both workflows;
  - `scripts/ci-linux.mjs`, which runs `npm install -g pnpm@<that version>`;
  - `docker/demo.Dockerfile`, through corepack;
  - pnpm on this machine, which switched to 12.31.0 inside the repo, while the global install outside it stays 12.8.1.
- The docs name no version (CONTRIBUTING says "the version in `packageManager`"), so no doc changed.
- Seen in use:
  - the local checks: pnpm 12.31.0;
  - the `ci:linux` containers: "env: node v22.24.0, pnpm 12.31.0", and the same for 24 and 26;
  - the Docker build: corepack downloaded `pnpm-12.31.0.tgz`, the install ended "Done in 45.5s using pnpm v12.31.0", and `pnpm --version` in the image prints 12.31.0.
  - CI's version cannot be seen without the job logs; `pnpm/action-setup` reads `packageManager`.
- The lockfile: pnpm 12.31.0 rewrote only its first YAML document, `packageManagerDependencies` (pnpm 12.31.0 and its native binaries with their integrity hashes). The dependency graph did not change.
- New with this pnpm: every install prints "Packages awaiting approval: @trpc/server skills". That is pnpm's approval of agent skills shipped inside packages (12.18.0). It is informational: installs exit 0, also with `CI=true`. Nothing was approved.

### 3. Advisories

- `examples/http-next`: `next` 16.5.3 (exact pin, like the apps). The last copy of 16.1.1 has left the lockfile, together with `postcss` 8.4.31 and `sharp` 0.34.5. pnpm now resolves the optional `next` peer of `@trpc/server` and Better Auth to 16.5.3. Its 4 tests pass.
- `examples/http-hono`: `hono` `^4.13.28` (was `^4.10.9`, resolved to 4.13.16). 4.13.26 is the first fixed release and 4.13.28 the latest 4.x; hono 5 was not taken, because it is a major. Its 5 tests pass.
- `cross-spawn` 7.1.2 (was 7.0.6) is a lockfile change only. Every dependent accepts it: `cross-env` 7.0.3 (`^7.0.1`), `@ai-sdk/mcp` 2.0.89 (`^7.0.6`), `@modelcontextprotocol/client` 2.6.0 (`^7.0.5`) and `eslint` 9.39.5 (`^7.0.6`). 8.0.0 was not taken: it is outside their ranges.
- `pnpm audit --prod` now finds one moderate advisory, down from 6 critical, 22 high, 25 moderate and 5 low:

| Advisory | Severity | Version | Path | Fixed in |
|---|---|---|---|---|
| node-semver ReDoS in range parsing | moderate | semver 7.8.5 | `bullmq` in `examples/backend` and `examples/bullmq-jobs` | 7.8.6 |

- `pnpm audit` with dev dependencies, recorded for the first time: 1 critical and 4 moderate, all in development tooling:

| Advisory | Severity | Version | Path | Fixed in |
|---|---|---|---|---|
| Vite: a dev server exposed on the network permits remote code execution | critical | vite 8.3.5 | `vitest`, the test runner | 8.3.7 |
| esbuild's dev server answers requests from any website | moderate | esbuild 0.18.20 | `drizzle-kit` and `@esbuild-kit` in `examples/backend` | 0.25.0 |
| minimatch: denial of service through globparts; `minimatch.escape()` | moderate (2) | minimatch 10.2.6 | `typescript-eslint` | 11.0.1, 11.0.8 |
| node-semver ReDoS | moderate | semver 7.8.5 | `@changesets/cli`, `bullmq` | 7.8.6 |

None of them reach the published packages. They were not fixed because they are outside this brief. I did not check whether the dependents' ranges allow the fixed versions of `semver` and `vite`. `minimatch` 11 needs a newer `typescript-eslint`, and the old `esbuild` comes with `drizzle-kit`'s `@esbuild-kit` loader.

### 4. The landing footer and PR #2

- The footer said "pre-alpha — the API may change before 0.1.0". It now says "Before 1.0, any minor release may change the API.", as the README's first-release section does. The "pre-alpha" chip next to the logo stays, like the README's status line.
- PR #2 was not edited. Editing its description needs a signed-in GitHub request. In the previous run, using the stored GitHub credential for one was blocked, so this run did not try. Here is the corrected description to paste. It replaces the whole text, including the stale "Breaking changes for the first release (pre-1.0 minors, each with a changeset)" section:

````markdown
**Draft: merge only when you are ready to release.** Merging this into `main` publishes all five packages to npm as 0.1.0 as soon as the `NPM_TOKEN` secret exists. There are no pending changesets, so no "Version packages" pull request comes first. An unattended agent run opened this PR; the open decisions are in `reports/run-4/OVERNIGHT.md`, in the latest "What a human must still do" list.

## What this contains

Everything since `main` (217dca8, session 3): four agent runs and two follow-ups, each with a report in `reports/`.

- **MCP SDK v2** (`@modelcontextprotocol/server` ~2.6.0), serving both the 2025 protocol era and the 2026-07-28 revision over stdio and Streamable HTTP.
- **Durable tasks** (experimental): MCP Tasks extension support in core and mcp, and the new package `@trpc-mcp/tasks-bullmq` (Redis task store and BullMQ executor) that survives server and worker restarts, with a per-caller task quota.
- **Demo**: an Express + Better Auth + Drizzle backend, a Next.js playground with role-based tool visibility, chat and live task progress, a docs site, and Docker Compose with an observability profile.
- **Hardening** (run 2): API review fixes, a security review with 28 negative tests, `pnpm ci:linux` (every check in Linux containers) and `pnpm smoke:tarballs` (the packed packages in a clean project, running the README).
- **Release preparation** (run 4): the demo's sign-in rate limit can no longer be bypassed with a spoofed `X-Forwarded-For` (S16); Node 22, 24 and 26 tested; a secret scan; unused dependencies removed; LICENSE, SECURITY.md, CODE_OF_CONDUCT.md, SUPPORT.md, templates, CODEOWNERS and Dependabot; npm metadata; private vulnerability reporting; CI on every branch; `release.yml` on `main` only.
- **Follow-ups** (2026-12-27/28):
  - Next.js 16.5.3 in the playground, landing page, docs site and `examples/http-next` (S15).
  - The first release is 0.1.0: no pending changesets, `@trpc-mcp/tasks-bullmq` at 0.1.0, and a "First release: 0.1.0" section in every README.
  - `release.yml` requests provenance with `PNPM_CONFIG_PROVENANCE`; pnpm 12 ignores `NPM_CONFIG_PROVENANCE` and `publishConfig.provenance`.
  - pnpm 12.31.0 (12.8.1 has a critical advisory), hono 4.13.28 and cross-spawn 7.1.2.

## First release: 0.1.0

All five packages go out together as 0.1.0, their first version on npm, so no npm user is affected by the API changes below. The root README's "First release: 0.1.0" section is the release note. Durable tasks are experimental and may change in a minor release: `meta.mcp.task`, the task stores, executors, runner and reconciler in core, the `tasks` option of `@trpc-mcp/mcp`, and all of `@trpc-mcp/tasks-bullmq`. Before 1.0, any minor release may include breaking changes.

Changes from the code on `main` today, for anyone who used it from git:

- `engines.node` is `>=22`.
- `createHttpHandler` requires `auth: "custom" | "none"`.
- `ToolCallResult` is a union discriminated on `ok`.
- `ToolErrorCode` gains `"TOO_MANY_REQUESTS"`.
- `meta.mcp.longRunning` is removed, and `introspectRouter` is no longer exported.
- Task creation fails beyond 10 working tasks per caller unless `maxActiveTasksPerPrincipal` is raised.

## Checks

| Check | Result |
|---|---|
| typecheck, lint, test, build, check:publish (uncached; Windows, Node 24.2, pnpm 12.31.0) | all pass; 307 tests, 0 skipped |
| `pnpm ci:linux` (node:22, node:24, node:26, pnpm 12.31.0, fresh Redis and Postgres) | all six steps pass; 307 tests, 0 skipped on each |
| `pnpm smoke:tarballs` | 14/14 |
| Playwright E2E against `docker compose up --build` | 6 passed, 0 skipped |
| CI on GitHub Actions (Node 22, 24, 26 and the Zod 3 tests) | all 12 jobs pass |
| `pnpm audit --prod` | 1 moderate advisory (semver 7.8.5 through bullmq in the demo backend); none in the published packages |

Nothing is published, tagged or released until this is merged into `main` with npm credentials configured.
````

### Checks in the second follow-up

Local checks on 027d0a4, Windows, Node 24.2.0, pnpm 12.31.0, `CI=true`, Redis on 6399 and Postgres on 5439:

| Check | Result |
|---|---|
| `turbo run typecheck --force --continue` | 21/21, 0 cached |
| `turbo run lint --force --continue` and `prettier --check .` | 16/16, 0 cached; prettier clean |
| `turbo run test --force --continue` | 19/19, 0 cached; 307 passed, 0 failed, 0 skipped; type tests: no errors |
| `turbo run build --force --continue` | 8/8, 0 cached |
| `turbo run check:publish --force --continue` | 13/13; publint "All good!" and attw "No problems found" for all five packages |
| `pnpm smoke:tarballs` | 14/14 (resolved @trpc/server 11.37.2, ai 7.1.20, bullmq 6.9.2, ioredis 5.11.1, zod 4.6.7, MCP SDK 2.6.0) |
| `pnpm ci:linux` | node:22 22.24.0, node:24 24.24.0 and node:26 26.15.1, each with pnpm 12.31.0: all six steps pass, 307 passed and 0 skipped on each (529 s) |
| `docker compose build` and `up -d` | 207 s; corepack fetched pnpm 12.31.0; the images hold `next` 16.5.3, `cross-spawn` 7.1.2, `hono` 4.13.28 and `sharp` 0.35.6 |
| Playwright E2E | 6 passed, 0 failed, 0 skipped (1.3 min); the 5 sessions it created recorded `172.26.0.1`, the gateway |
| `docker compose down` | Containers and network removed; volumes kept |
| gitleaks 8.30.1, before the push | No leaks in the 4 new commits, in all refs (81 commits) or in the 298 tracked and untracked files |

CI on GitHub Actions for 027d0a4: push run [52166728206](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/52166728206) and pull-request run [52166736270](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/52166736270), both `success` on the first try. All 12 jobs passed and every step succeeded: Checks on Node 22, 24 and 26 in 113 to 142 s, and the zod 3 tests in 56 to 67 s. The job logs were not read, for the same reason as in the first follow-up. The commit that adds this section starts one more pair of runs.

### Left on this machine after the second follow-up

- The images `trpc-mcp-demo-backend` and `trpc-mcp-demo-playground`, rebuilt again; the volumes `trpc-mcp-demo_pgdata`, `trpc-mcp-demo_redisdata` and `trpc-mcp-ci-pnpm-store` are kept.
- The local test containers `trpc-mcp-redis` and `trpc-mcp-postgres`, stopped again.
- pnpm 12.31.0 in pnpm's own store (`%LOCALAPPDATA%\pnpm\package-manager-store`), where pnpm put it when it switched versions. The global pnpm is still 12.8.1.
- Logs in the temp directory (`run4c-*.log`, and the `ci:linux` logs in `trpc-mcp-ci-9wA3C4`). The probe files are deleted. Their folder, `run4c-prov`, is empty but stays until the editor's terminal that last ran in it closes. No servers or watchers are left running.

### What a human must still do after the second follow-up

This list replaces the earlier ones.

1. **Review PR #2 and decide when to release.** Paste the description above. Merging publishes 0.1.0 as soon as `NPM_TOKEN` exists; no version pull request comes first. Consider a branch protection rule for `main` that requires the CI checks.
2. **Set up npm:**
   - Create the `@trpc-mcp` org.
   - Create a granular access token with read and write access to the `@trpc-mcp` scope and "Bypass 2FA" on. Access to the organization alone cannot publish.
   - Add the token as the `NPM_TOKEN` repository secret.
   - npm plans to expire such tokens on 2027-02-28. After the first release, set up trusted publishing for each package and allow `npm publish` there; the first publish through it must happen within 2 days. Then set `NPM_TRUSTED_PUBLISHING=true`, check that a release works without the token, and delete the token.
3. **After the release:**
   - install the packages in an empty folder and run the README quickstart;
   - check each npm page for a provenance statement, the first real test of signing;
   - write GitHub releases from the tags if you want them.
4. **Approve or change the freeze list** in [API_REVIEW.md](../run-1/API_REVIEW.md).
5. **Security:**
   - the remaining audit items: `semver` 7.8.5 through `bullmq`, plus the dev-only `vite`, `esbuild`, `minimatch` and `semver`;
   - still open: the global task cap, S12, S13 and `maxRequestBodySize`.
6. **Small decisions:**
   - whether to approve "@trpc/server skills" (pnpm asks on every install);
   - whether to keep `publishConfig.provenance: true` in the five packages. pnpm ignores it, and npm would honour it if someone published with npm.
   - the global pnpm on this machine is still 12.8.1, which has the critical advisory; inside this repo pnpm already switches to 12.31.0.
7. **Still open from the first list:** the copyright holder (item 6), the repository's security settings (item 7), the candidates for human review (item 8), the manual items (item 9), widening the MCP SDK range (item 10), the old remote branch (item 11) and disk space (item 12).
