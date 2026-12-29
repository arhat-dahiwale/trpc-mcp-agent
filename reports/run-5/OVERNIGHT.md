# OVERNIGHT.md (run-5)

Unattended run on 2026-12-29: code review, demand check and release readiness. Branch `overnight/release-prep`, starting at `e96a2b6`, the remote head.

- **Pushed:** this run pushed two fix commits to `overnight/release-prep` (`e96a2b6..81a92ec`), and this report on the new branch `overnight/run-5-reports`, created from `81a92ec`.
- **Not done, as the brief requires:**
  - [PR #2](https://github.com/arhat-dahiwale/trpc-mcp-agent/pull/2) is still a draft and not merged, and `main` is unchanged at `217dca8`;
  - nothing was published, tagged or released;
  - no npm login happened, and no npm account, organisation or token was touched;
  - repository secrets were checked by name only.
- **Decisions and blocks:** the decisions made without asking are in LOGS.md, Session 21. No task failed three times, so none is marked blocked.

Reports: [CODE_REVIEW.md](./CODE_REVIEW.md), [DEMAND_CHECK.md](./DEMAND_CHECK.md), [RELEASE_RUNBOOK.md](./RELEASE_RUNBOOK.md).

## Where the brief and the repository differ

- **Global pnpm.** "The machine's global pnpm may be 12.8.1": it was, twice. One copy was installed by npm under Node 24.2.0 (`C:\nvm4w\nodejs`, first on `PATH`), the other by pnpm itself in `PNPM_HOME`. Both were updated.
- **PR text.** "The text prepared in reports/run-4/OVERNIGHT.md section 4" is in that report's "Second follow-up run" part, subsection "4. The landing footer and PR #2". That text was used.
- **Versions.** "All package versions in the repo are 0.1.0" holds for the five publishable packages. The 12 private workspace packages (apps, examples, `test-utils`, the root) are at 0.0.0, and Changesets never publishes private packages.
- **GitHub access.** Sessions 19 and 20 could not use the stored GitHub credential. This brief allows it for this repository, and it worked through Git Credential Manager (`git credential fill`), so no portable `gh` was needed. Other repositories were read without a token.
- **Changesets.** AGENTS.md asks for a changeset with every public change. The two fixes have none, because any changeset would bump the first release past 0.1.0, which the brief rules out. Session 19 made the same call. The fixes ship as part of 0.1.0, and API.md records them.

## Tasks

| Task | Status | Commit | Verified |
|---|---|---|---|
| 1. Global pnpm | done | none (machine only) | 12.8.1 to 12.31.0 in both installs; `pnpm --version` prints 12.31.0 in the home folder, the temp folder and the repo; 12.31.0 has no GitHub advisory |
| 2. Code review | done: 2 BLOCKING fixed, 14 non-blocking and 2 informational findings listed | 235f579 (B1), 81a92ec (B2) | Each fix shown failing first, then passing; all checks rerun ([CODE_REVIEW.md](./CODE_REVIEW.md)) |
| 3. Demand check | done | this commit | Evidence with links, five names E404, competitors flagged at the top ([DEMAND_CHECK.md](./DEMAND_CHECK.md)) |
| 4. PR #2 description | done, then refreshed after task 5 | - | `PATCH /repos/arhat-dahiwale/trpc-mcp-agent/pulls/2`: HTTP 200 at 11:51:31 and 12:36:11 UTC; the returned body matches the text sent; still a draft |
| 5a. Uncached local checks, smoke, `ci:linux`, E2E | all pass | - | [Release rehearsal](#5-release-rehearsal) |
| 5b. CI on the latest commit | green on the first try, 0 fix cycles | 81a92ec | 12 jobs; test counts read from the job logs |
| 5c. gitleaks | no leaks | - | All 10 refs with merge diffs, and a copy of the 298-file working tree |
| 5d. npm names and versions | as expected | - | Five E404; the five packages at 0.1.0; no pending changesets |
| 5e. `release.yml` | as expected | - | Provenance setting, `id-token: write`, `main` only; the skip path run in a container; actionlint clean |
| 5f. `NPM_TOKEN` secret | absent, as expected | - | `GET .../actions/secrets`: 0 secrets; also 0 variables and 0 environments |
| 5g. Publish command, dry run | exit 0 for all five | - | Changesets CLI 3.0.3's command with `--dry-run`, plus `changeset publish-plan` |
| 6. Release runbook | done | this commit | [RELEASE_RUNBOOK.md](./RELEASE_RUNBOOK.md), with a self-contained post-token prompt |
| FINISH | done | this commit | Containers stopped, temp downloads deleted, reports pushed on `overnight/run-5-reports` |

## 1. Global pnpm

- `Get-Command pnpm -All` found two installations, both 12.8.1:
  - the npm global package in Node 24.2.0's folder (`C:\nvm4w\nodejs` links to `...\nvm\v24.2.0`), which is first on `PATH`;
  - `PNPM_HOME\bin\pnpm.cmd`, which pointed to `PNPM_HOME\global\v11\8285...\node_modules\pnpm\pnpm.exe`.
  - Node 22.13.1, the other nvm version, has no global pnpm.
- `npm install -g pnpm@12.31.0` updated the first. npm checked the tarball against the registry's integrity (`sha512-kM3+6MZe...`).
- `PNPM_HOME\bin\pnpm.cmd self-update 12.31.0 --yes` ("Switching pnpm from v12.8.1 to v12.31.0 ... Successfully updated") updated the second. Its shim now points to `global\v11\1a8c-18f5ad75b5f24540-0`.
- `pnpm --version` prints 12.31.0 in `C:\Users\arhat`, in the temp folder and in the repo, through both shims. `packageManager` is still `pnpm@12.31.0`, and the repository did not change.
- Advisories in the GitHub database: 12.8.1 has GHSA-jg5c-8mvg-5wph (critical) and its duplicate GHSA-385w-h9pq-mg7q; 12.31.0 has none, and is still npm's `latest`.
- Left in place: the old 12.8.1 folder `PNPM_HOME\global\v11\82859147...`. No shim points to it any more, and it is outside the repo.

## 2. Code review

The full review is in [CODE_REVIEW.md](./CODE_REVIEW.md), covering all 17 source files of core, 6 of mcp and 3 of tasks-bullmq.

**B1 (235f579):** a tool result that `JSON.stringify` cannot serialize made `tools/call` throw, and the MCP SDK sent the error's message, and its `data`, to the client.
- A probe returned a connection string from a throwing `toJSON`, and the circular-structure message, which names internal structure.
- The call now answers the tool error `INTERNAL` "The tool result could not be serialized."
- Three new tests in `packages/mcp/src/security.test.ts`.

**B2 (81a92ec):** `RedisTaskStore` passed `retentionMs`, and very large `ttlMs` values, to Lua unchecked. `PEXPIREAT` rejects a fractional or infinite time after the script has already written, so:
- with `retentionMs` 90000.5 or `Infinity`, settle, cancel and reconcile threw, and finished tasks kept their quota slots;
- `HOUR * 1.1` stored `ttlMs` as "3.96e+6";
- a `ttlMs` above about 9.2e18 left the task hash, input included, without expiry.

Now `retentionMs` is rounded down and range-checked, and `create` refuses a `ttlMs` above `Number.MAX_SAFE_INTEGER` before writing. Three new tests in `packages/tasks-bullmq/test/security.test.ts`.

**Checks after both fixes:**
- mcp: typecheck, lint and 81 tests (was 78);
- tasks-bullmq: typecheck, lint and 23 tests (was 20);
- then turbo `typecheck`, `lint` and `test` across the monorepo: 51 tasks; 313 tests, 0 skipped; `prettier --check .` clean.

**Non-blocking findings, for the human (N1 to N16):** the most important are:
- N1: a failed BullMQ job blocks the resubmission of its task. A probe confirmed it: the task stays `working` until its TTL;
- N2: a `timeoutMs` over 24.8 days fires after 1 ms;
- N3: runner lease options are not checked;
- N4: a pre-aborted call still starts the procedure;
- N5: no `Origin` or `Host` validation, and no documentation telling users to add it.

## 3. Demand check

Details and links are in [DEMAND_CHECK.md](./DEMAND_CHECK.md).

- **Verdict:** the long-running tool-call problem is real and well documented in general MCP use.
  - The client side exists now: Anthropic made MCP Tasks generally available in Claude and Claude Code on 2026-11-24.
  - Demand from tRPC users specifically is unproven: no public request was found, and `trpc-to-mcp` (16,622 downloads in the last month) has never had an issue filed.
- **Competitors, flagged at the top of the report:** `@upstash/mcp-toolkit` and `mcp-durable-tasks` already make MCP Tasks durable in TypeScript, and FastMCP does it in Python. None is tied to tRPC, and `trpc-to-mcp` 2.1.0 has no task support.
- **Names:** all five `@trpc-mcp/*` names answer E404, and the org endpoint answers 404 while a control org answers 200.
- **Drafts:** a GitHub Discussions post and a short message. Neither was posted.

## 4. PR #2 description

- **First PATCH (11:51:31 UTC):**
  - the run-4 text, updated: run 5 added to "What this contains", links to this run's runbook and report on `overnight/run-5-reports`, and the run-5 check results so far;
  - the "First release: 0.1.0" section is unchanged: first release 0.1.0, no changesets, durable tasks experimental.
- **Second PATCH (12:36:11 UTC):** after task 5, it replaced the checks table with the rehearsal results.
- **Both times:** HTTP 200, the returned body was identical to the text sent (5,197 characters at the end), and `draft` stayed `true`.
- **Before:** the PR's old body (3,426 characters, starting "Draft: do not merge yet") stays readable in the description's edit history on GitHub.

## 5. Release rehearsal

### 5a. Local checks

On 81a92ec with a clean tree: Windows, Node 24.2.0, pnpm 12.31.0, `CI=true`, with the local Redis (6399, Redis 8.10.2) and Postgres (5439) test containers, which this run started.

| Check | Result |
|---|---|
| `turbo run typecheck --force --continue` | 21/21, 0 cached (47 s) |
| `turbo run lint --force --continue`, then `prettier --check .` | 16/16, 0 cached (13 s); prettier clean |
| `turbo run test --force --continue` | 19/19, 0 cached (45 s); 313 passed, 0 failed, 0 skipped; type tests: no errors |
| `turbo run build --force --continue` | 8/8, 0 cached (63 s) |
| `turbo run check:publish --force --continue` | 13/13, 0 cached (40 s); publint 0.3.25 "All good!" and attw "No problems found" for all five packages |
| `pnpm smoke:tarballs` | 14/14 (34 s). Resolved: @trpc/server 11.37.2, ai 7.1.21, bullmq 6.9.3, ioredis 5.11.1, zod 4.6.7, MCP SDK 2.6.0. Includes a durable task over stdio through `RedisTaskStore` and a BullMQ worker |
| `pnpm ci:linux` | 298 files from 81a92ec with no uncommitted changes (the report drafts were moved out of the tree for the duration). node:22 22.24.0, node:24 24.24.0 and node:26 26.15.1, each with pnpm 12.31.0 and a fresh redis:8-alpine and postgres:17-alpine: all six steps pass on each, 313 passed and 0 skipped on each (566 s). Its network and service containers were removed |
| `docker compose up --build -d` | Both images rebuilt (243 s); backend "chat model: demo (scripted-tools)"; playground "ready on http://localhost:3000 (production)" |
| Playwright 1.66.0 E2E against the stack | 6 passed, 0 failed, 0 skipped (1.4 min), `retries: 0`. Covers role visibility, the form call and log, a durable task over Socket.IO, chat, charts and the spoofed `X-Forwarded-For` rate-limit test. The 5 sessions it created recorded `172.26.0.1`, the compose gateway |
| `docker compose down` | Containers and network removed; volumes kept, as in every earlier run |

Tests per package, identical locally, in the three Linux containers and in the three CI Checks jobs:

| Package | Tests | Package | Tests |
|---|---|---|---|
| core | 127 | examples-backend | 15 |
| mcp | 81 | examples-http-hono | 5 |
| ai-sdk | 17 | examples-http-express | 4 |
| tasks-bullmq | 23 | examples-http-next | 4 |
| otel | 5 | examples-bullmq-jobs | 3 |
| docs | 10 | examples-quickstart | 1 |
| landing | 10 | playground | 8 |

The total is 313: run 4's 307, plus 3 in mcp and 3 in tasks-bullmq.

### 5b. CI on GitHub Actions

I pushed `e96a2b6..81a92ec`, a fast-forward, and read the results through the REST API.

| Run | Event | Result |
|---|---|---|
| [52515989604](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/52515989604) | push | success, 6 jobs |
| [52516001973](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/52516001973) | pull_request | success, 6 jobs |

The six job logs of the push run were downloaded, through the API's redirect and without sending the token to the log host, and then deleted. They show:
- **Checks:** Node 22.24.0, 24.24.0 and 26.15.0, each 14 packages with 313 tests, all passed, and smoke:tarballs with 14 passing rows;
- **Tests with zod 3:** the same three versions, each 13 packages with 298 tests, all passed;
- **pnpm:** `pnpm/action-setup` switched the runner to pnpm 12.31.0.

Job times: Checks 114 to 146 s, zod 3 57 to 65 s. There was no fix cycle.

### 5c. Secret scan

gitleaks 8.30.1 (Docker image `zricethezav/gitleaks:v8.30.1`, `--redact`):
- `git` with `--log-opts="--all -m"`: all 10 refs, 86 commits, of which 85 have content (the rename-only commit 6255dde has none, as in run 4), merge diffs included: "no leaks found";
- `dir` over a copy of the 298 tracked and untracked, non-ignored files: "no leaks found";
- the 2 fix commits before the push: "no leaks found";
- the working tree with these reports, LOGS.md and PHASES.md (302 files), before they were committed: "no leaks found". A search for GitHub and npm token shapes in the reports and LOGS.md found none.

### 5d. Names and versions

- At 2026-12-29 17:57 IST, `npm view` answered E404 for each of the five packages.
- `@trpc-mcp/core`, `ai-sdk`, `mcp`, `otel` and `tasks-bullmq` are at 0.1.0 and not private.
- The other 12 workspace packages are private, at 0.0.0.
- `.changeset/` holds only `README.md` and `config.json`, with `access: public`.

### 5e. `release.yml`

- It runs only on `push` to `main`. The `credentials` job is limited to `refs/heads/main` in `arhat-dahiwale/trpc-mcp-agent`, and the release job checks the ref again.
- The release job has `id-token: write`, and the publish step sets `PNPM_CONFIG_PROVENANCE: "true"`. changesets/action is pinned to `8e7ff653` (v2.2.0) with `publish-script: pnpm release`.
- **The skip path:** the `credentials` step's script was extracted verbatim from the workflow and run with bash in a node:24 container:

| Inputs | Exit | `GITHUB_OUTPUT` | Log |
|---|---|---|---|
| none | 0 | `configured=false` | `::notice title=Release skipped::...` |
| `NPM_TOKEN` (a dummy string) | 0 | `configured=true` | "npm credentials found; the release job runs." |
| `TRUSTED_PUBLISHING=true` | 0 | `configured=true` | same |
| `TRUSTED_PUBLISHING=yes` | 0 | `configured=false` | the skip notice |

- With no secret, the job exits 0 and the release job's condition (`configured == 'true'`) is false, so the release job is skipped cleanly.
- actionlint 1.7.12 (Docker): 0 errors in both workflows.

### 5f. `NPM_TOKEN`

`GET /repos/arhat-dahiwale/trpc-mcp-agent/actions/secrets` answered `total_count: 0`, so `NPM_TOKEN` does not exist, as expected. The repository also has no Actions variables (so no `NPM_TRUSTED_PUBLISHING`) and no environments. Secret values are never returned by that API, and none was read.

Read along the way:
- `main` has no branch protection ("Branch not protected") and no rulesets;
- merge commits, squash and rebase are all allowed.

### 5g. The publish command, dry run

- **The command:** the release workflow's publish step runs `pnpm release`, which is `pnpm build && changeset publish`. Changesets CLI 3.0.3 (`dist/getPublishPlan.mjs`, the pnpm branch) runs `pnpm publish --json --access <access> --tag <tag> --no-git-checks` in each package directory, with `access` "public" and `tag` "latest". It adds a tarball path only with `--from-pack-dir`, which the workflow does not use.
- **The run:** that command with `--dry-run`, for each package in the planned order. The environment matched the step's `CI=true` and `PNPM_CONFIG_PROVENANCE=true`. `NPM_CONFIG_USERCONFIG` pointed at an empty file, so no npm credential on this machine could be read, and no token was set.

| Package | Exit | Output |
|---|---|---|
| `@trpc-mcp/core` | 0 | JSON for `@trpc-mcp/core@0.1.0`, `trpc-mcp-core-0.1.0.tgz`, 9 files, 88,805 bytes (313,632 unpacked) |
| `@trpc-mcp/ai-sdk` | 0 | `@trpc-mcp/ai-sdk@0.1.0`, 9 files, 6,456 bytes (31,815) |
| `@trpc-mcp/mcp` | 0 | `@trpc-mcp/mcp@0.1.0`, 9 files, 33,673 bytes (132,796) |
| `@trpc-mcp/otel` | 0 | `@trpc-mcp/otel@0.1.0`, 9 files, 5,137 bytes (24,081) |
| `@trpc-mcp/tasks-bullmq` | 0 | `@trpc-mcp/tasks-bullmq@0.1.0`, 9 files, 18,047 bytes (101,558) |

- **Contents:** each tarball holds `dist/index.{js,cjs,d.ts,d.cts}` with source maps, LICENSE, `package.json` and README. With `--json`, pnpm prints only the JSON, with no "dry run" line.
- **`changeset publish-plan`:** it reads the registry only. It found none of the five on npm and plans core, then ai-sdk, mcp, otel and tasks-bullmq, all 0.1.0 under `latest`.
- `changeset publish` itself was never run.
- As run 4 found, a dry run cannot show whether provenance signing works. The first real publish is the first test of signing.

## 6. Release runbook

[RELEASE_RUNBOOK.md](./RELEASE_RUNBOOK.md) holds:
- the state at hand-over;
- what the merge triggers;
- 13 ordered steps: org, token, secret, decisions, gate checks, ready, merge commit, watch, verify, failure handling, trusted publishing, token deletion, announcement;
- a self-contained prompt for a fresh Kiro session that does only the post-token part. It has ten gate checks (G1 to G10), and merges PR #2 as a merge commit with `--match-head-commit` only when all of them pass.

Verified for it:
- the GitHub CLI manual (`gh pr ready`, `gh pr merge --merge --match-head-commit`);
- the REST merge endpoint (`PUT .../pulls/{n}/merge` with `merge_method` and `sha`; 409 when the head moved);
- npm's token, trusted-publishing and unpublish documentation;
- the GitHub changelog of 2026-12-14 (direct publishing with bypass-2FA tokens ends on 2027-02-28);
- `npm view <pkg> dist.attestations`, checked on a package that has provenance.

## Left on this machine

- **pnpm:** 12.31.0 in both global installs; the unused 12.8.1 folder under `PNPM_HOME\global\v11\`.
- **Docker images:**
  - `trpc-mcp-demo-backend` and `trpc-mcp-demo-playground`, rebuilt from 81a92ec, which leaves their previous builds as dangling images. They were not pruned, because pruning could touch other projects' images;
  - `node:24`, `node:22` and `node:26`;
  - `zricethezav/gitleaks`;
  - `rhysd/actionlint`.
- **Docker volumes**, as before this run: `trpc-mcp-ci-pnpm-store`, `trpc-mcp-demo_pgdata` and `trpc-mcp-demo_redisdata`.
- **Containers:** the local test containers `trpc-mcp-redis` and `trpc-mcp-postgres` were stopped when the run started. This run started them and stopped them again. Nothing else of this repository is running, and no other project's container was touched.
- **Logs:** `pnpm ci:linux` left its logs in `%TEMP%\trpc-mcp-ci-BceNtM`.
- **Deleted at the end:** this run's temp folder `%TEMP%\run5`, which held:
  - the API helper scripts;
  - search results;
  - the `trpc-to-mcp` tarball;
  - CI job logs;
  - the working-tree copy that gitleaks scanned;
  - dry-run output.

  No token was ever written to it. No background process is left.

## What a human must still do

1. **Decide on the review's open findings** ([CODE_REVIEW.md](./CODE_REVIEW.md)):
   - N1 matters most for durable tasks: a failed BullMQ job blocks the re-submission of its task;
   - N5 is the cheapest to fix: document Origin and Host validation next to `auth: "none"`;
   - N2 to N4 are small code fixes for 0.1.1;
   - none of them blocks 0.1.0, by the brief's definition.
2. **Release**, following [RELEASE_RUNBOOK.md](./RELEASE_RUNBOOK.md):
   - create the `trpc-mcp` npm organisation with 2FA;
   - create a granular token with read and write on `@trpc-mcp` (publish and stage) and Bypass 2FA, and publish before 2027-02-28;
   - add it as the `NPM_TOKEN` repository secret;
   - then paste the runbook's prompt into a fresh Kiro session, or mark PR #2 ready, merge it as a merge commit, watch Release and verify by hand.
3. **Bring in these reports:** fast-forward `overnight/release-prep` to `overnight/run-5-reports` before the merge (CI reruns; only `reports/`, `LOGS.md` and `PHASES.md` change), or merge the reports branch into `main` after the release. The runbook prompt accepts either: gate G2 allows a head that differs from 81a92ec only in those files.
4. **After the release:**
   - check provenance on each npm page;
   - install from the registry and run the quickstart;
   - set up trusted publishing for each package, allowing `npm publish`, within 2 days of creating each configuration and shortly before the next release;
   - set `NPM_TRUSTED_PUBLISHING=true`;
   - delete the token and the secret, and disallow tokens on the packages.
5. **Demand:**
   - decide whether to send the two drafts in [DEMAND_CHECK.md](./DEMAND_CHECK.md);
   - edit `docs/ANNOUNCE.md` so it does not present durable tasks as new: `@upstash/mcp-toolkit` and `mcp-durable-tasks` exist;
   - consider their fallback for clients without the Tasks extension (`task_status` and `task_cancel` tools), which this project lacks.
6. **Still open from run 4's list:**
   - the freeze list in [API_REVIEW.md](../run-1/API_REVIEW.md);
   - a branch protection rule for `main`;
   - the copyright holder (`arhat-dahiwale`);
   - the repository's security settings (Dependabot security updates are off);
   - the knip candidates;
   - a chat test with a real key;
   - an MCP Inspector session;
   - widening the MCP SDK range when the Tasks extension stabilises (two new SDK Tasks issues were filed today, #3452 and #3453);
   - the merged branch `overnight/phases-0-6`;
   - "@trpc/server skills" approval;
   - `publishConfig.provenance`;
   - disk space.
7. **This machine:** delete `PNPM_HOME\global\v11\82859147...` (pnpm 12.8.1, unused) and the dangling demo images if you want the space back.
