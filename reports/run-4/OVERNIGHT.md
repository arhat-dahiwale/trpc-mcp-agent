# OVERNIGHT.md (run-4)

Unattended release-preparation run, 2026-12-22. Branch `overnight/release-prep`, created from `overnight/final` at `581a5a3`. This run pushed only that branch to origin and opened the draft pull request [#2](https://github.com/arhat-dahiwale/trpc-mcp-agent/pull/2) to `main`, which is not merged. `main` is unchanged at `217dca8`. Nothing was published, tagged or released, and `release.yml` never ran (it is not on the default branch). The decisions made without asking are listed in LOGS.md, Session 17. No task failed three times, so none is marked blocked.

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
