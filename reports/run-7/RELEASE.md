# RELEASE.md (run 7)

Unattended run on 2026-12-30: the first release. All ten gate checks passed, PR #2 was merged into `main` as a merge commit, and the Release workflow published `@trpc-mcp/core`, `ai-sdk`, `mcp`, `otel` and `tasks-bullmq` at 0.1.0 with SLSA provenance. The packages install from npm, import as ESM and CommonJS, pass `npm audit signatures`, and run the README quickstart.

- **Merged:** PR [#2](https://github.com/arhat-dahiwale/trpc-mcp-agent/pull/2) at 2026-12-30T03:50:00Z, merge commit `0963db35ce33a5d1b18804b9629ab5e6c1bd62aa` (M), parents `217dca8` (the expected `main`) and `4e0e684` (the expected head).
- **Published:** the five packages at 0.1.0 by Release run [52674116790](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/52674116790), with the five tags `<name>@0.1.0` on M.
- **Pushed by this run:** only the branch `overnight/run-7-reports` (this report), created from M.
- **Not done, as the brief requires:** no publish of any kind by this run, no npm login or npm account, organisation or token touched, `NPM_TOKEN` checked by name only, no tag or release created, no workflow re-run, cancelled or dispatched, no branch deleted, no setting, secret or variable changed, nothing posted.
- **Blocked:** nothing. No step failed.

## Where the brief, the runbook and the repository differ

Nothing contradicted the brief's parameters, so the merge went ahead. These differences were found along the way:

- **PR #2 was already ready for review.** `arhat-dahiwale` marked it ready at 2026-12-30T03:18:24Z (issue event `ready_for_review`), after creating `NPM_TOKEN` at 03:15:15Z. As the brief says, task 2 skipped `gh pr ready`.
- **npm staged the publish.** The runbook expected `pnpm publish` with the token to publish directly. Instead, each package got the public placeholder version `0.0.0-stage` ("Temporary package placeholder for staged publishing", `stub: true`, 2 files) while the publish step ran, at 03:51:45 to 03:51:48Z. [npm's staged-publishing docs](https://docs.npmjs.com/staged-publishing) say npm creates that placeholder when a package that does not exist yet is staged, and that a staged version goes live only after a maintainer approves it with 2FA. The 0.1.0 versions went live between 03:54:25 and 03:56:58Z, about 2.5 to 5 minutes after the workflow reported "Successfully published" ([timeline below](#5a-the-registry)). This run has no npm access and approved nothing, so it cannot tell from public data who or what approved them. pnpm 12.31.0's `publish --help` has no staging option.
- **The tags are lightweight.** The runbook says Changesets creates annotated tags. `git ls-remote --tags origin` lists the five tags pointing straight at M, with no peeled `^{}` entries, so they are lightweight refs.
- **The root README has no install line for `@trpc-mcp/otel`** or `@opentelemetry/api`. The brief lists both, so task 5c installed them in a separate, labelled step after the README's three lines.
- **The Release workflow did not exist on `main` before the merge,** so `gh run list --workflow release.yml` answered HTTP 404 before it. This was expected: `release.yml` arrived with the merge, and the push ran it.
- **Dependabot started on `main`.** `.github/dependabot.yml` arrived with the merge. Four Dependabot update runs ran on M, and Dependabot opened PR #3 ("bump the production group with 14 updates", 03:54:27Z) and PR #4 ("bump the development group with 12 updates", 03:56:05Z). This run did not touch them.

## Gates and tasks

| Step | Status | SHA or run | What was verified |
|---|---|---|---|
| G1 | pass | `4e0e684` | `git fetch --all --prune` exit 0; on `overnight/release-prep`; `git status --porcelain --untracked-files=all` empty; HEAD = `origin/overnight/release-prep` = `4e0e6842ea6f1c471a960eacf895d008bc116dea` |
| G2 | pass | `29894c4..4e0e684` | One commit, `4e0e684`, whose parent is `29894c4`. It changes only `LOGS.md`, `PHASES.md`, `reports/README.md`, `reports/run-5/RELEASE_RUNBOOK.md` and `reports/run-6/OVERNIGHT.md` |
| G3 | pass | PR #2 | `GET /repos/.../pulls/2`: state `open`, `merged: false`, base `main` at `217dca8`, head `overnight/release-prep` in the same repository at `4e0e684`, `mergeable: true`. Also `draft: false` and `mergeable_state: clean`; 77 commits, 237 files |
| G4 | pass | push [52564144408](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/52564144408), pull request [52564156591](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/52564156591) | The newest CI runs for `4e0e684` per event, both `completed`/`success`, attempt 1. Each has 6 jobs (Checks and Tests with zod 3, on Node 22, 24 and 26), all `success`, with no failed or skipped step |
| G5 | pass | `217dca8` | `origin/main` = `217dca853b7c4a629793b7304323b122259125e1`, and an ancestor of `4e0e684` (77 commits behind) |
| G6 | pass | `4e0e684` | `.changeset/` holds only `README.md` and `config.json` |
| G7 | pass | `4e0e684` | 17 manifests: the five packages at 0.1.0 and not private; the root and the 11 other workspace packages private at 0.0.0. `npm view <name> version`: E404 for all five at 03:35:43Z, and again at 03:49:37Z, just before the merge |
| G8 | pass | - | `GET .../actions/secrets`: one secret, `NPM_TOKEN`, created 2026-12-30T03:15:15Z (names and dates only). `GET .../actions/variables`: none, so no `NPM_TRUSTED_PUBLISHING` |
| G9 | pass | `4e0e684` | 10 of 10 checks on `git show 4e0e684:...`: the diff from `29894c4` is empty; `on: push` to `[main]` only; the credentials job's `if` names `refs/heads/main` and the repository; the release job needs `configured == 'true'` and `refs/heads/main` and has `id-token: write`; `PNPM_CONFIG_PROVENANCE: "true"`; `changesets/action@8e7ff653316c02f4d48119ea3c54515d9625d65a` with `publish-script: pnpm release`; the root `release` script is `pnpm build && changeset publish` |
| G10 | pass | `29894c4..4e0e684` | gitleaks 8.30.1 (`zricethezav/gitleaks:v8.30.1`, digest `sha256:c00b6bd0...`, `--redact`, `git --log-opts=29894c4..4e0e684`): 1 commit, about 35.6 KB, "no leaks found" |
| 2. Ready and clean | pass, ready skipped | PR #2 | Already `draft: false` (see above). Recheck at 03:48:42Z: draft `false`, head `4e0e684`, `mergeable: true`, `mergeable_state: clean`. Read-only extras: `main` has no rulesets and no branch protection ("Branch not protected"), auto-merge is off, `delete_branch_on_merge` is `false` |
| 3. Merge | pass | M = `0963db3` | Just before: `git ls-remote` showed `main` at `217dca8`, the head at `4e0e684` and no tags. `gh pr merge 2 --repo arhat-dahiwale/trpc-mcp-agent --merge --match-head-commit 4e0e684...` exit 0 (03:49:57 to 03:50:01Z). The PR: `merged: true` at 03:50:00Z, `merge_commit_sha` M. After `git fetch`: `origin/main` = M with parents `217dca8` and `4e0e684`, subject "Merge pull request #2 from arhat-dahiwale/overnight/release-prep", and a tree identical to `4e0e684`. `overnight/release-prep` is still at `4e0e684` |
| 4. Release | pass | Release [52674116790](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/52674116790), CI [52674116689](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/52674116689) | `gh run watch 52674116790 --exit-status --interval 10` exit 0, after 51 s of watching. Release `completed`/`success`, attempt 1, 03:50:06 to 03:52:00Z ([steps below](#4-the-release-run)). CI on M: `completed`/`success`, 6 jobs, all `success` |
| 5a. Registry | pass | - | All five at 0.1.0, each with `dist.attestations.provenance.predicateType` `https://slsa.dev/provenance/v1`. The four dependents depend on `@trpc-mcp/core` `"0.1.0"`, and no manifest has a `workspace:` range. Each provenance statement names this repository, `release.yml`, `refs/heads/main`, commit M and run 52674116790, and its subject digest equals `dist.integrity` |
| 5b. Tags | pass | M | `git ls-remote --tags origin`: `@trpc-mcp/ai-sdk@0.1.0`, `core@0.1.0`, `mcp@0.1.0`, `otel@0.1.0` and `tasks-bullmq@0.1.0`, all at M. `GET .../releases`: none, as expected without a `CHANGELOG.md` |
| 5c. Clean install | pass | - | `npm init -y`, the README's install lines, then otel: every install exit 0 with 0 vulnerabilities. ESM and `require()` both load all five. `npm audit signatures`: 120 packages with verified registry signatures, 57 with verified attestations, exit 0 ([details](#5c-clean-install)) |
| 5d. Quickstart | pass | - | `examples/quickstart` `router.ts` and `mcp-server.ts`, byte-identical copies, served over stdio from the installed packages. With both a default and a 2026-07-28 client, `searchNotes({ query: "pricing" })` returned `[{"id":"1","title":"Result for pricing"}]` |
| 6. Report | done | this commit | This file, `reports/README.md`, LOGS.md (Session 23), PHASES.md. gitleaks over this commit before the push |

## 4. The release run

**Check npm credentials** (job 163012168676, 2 s): the log prints `NPM_TOKEN: ***`, an empty `TRUSTED_PUBLISHING`, then "npm credentials found; the release job runs."

**Version or publish** (job 163012230426, 97 s), every step `success`:

| Step | Start (UTC) | Result from the log |
|---|---|---|
| checkout, pnpm/action-setup, setup-node | 03:50:24 | pinned SHAs as in `release.yml` |
| `pnpm install --frozen-lockfile` | 03:50:29 | +559 packages, "Lockfile is up to date", "Done in 5.6s using pnpm v12.31.0" |
| `pnpm lint` | 03:50:35 | 16 of 16 tasks, 0 cached, then prettier |
| `pnpm typecheck` | 03:50:47 | 21 of 21, 0 cached |
| `pnpm build` | 03:51:15 | 8 of 8 (5 replayed from the builds the typecheck step ran in the same job) |
| `pnpm check:publish` | 03:51:36 | 13 of 13; publint 0.3.25 "All good!" and attw "No problems found" for each of the five |
| `node scripts/bundle-size.mjs` | 03:51:41 | core 6.94 KB min+gzip, under the 15 KB limit |
| changesets/action | 03:51:41 | see below |

The changesets step:
- "No changesets found. Attempting to publish any unpublished packages to npm";
- `pnpm release`: the build replayed all 8 tasks from the same job, then "changeset v3.0.3";
- "These packages will be published as they were not found in the registry", listing all five at 0.1.0, and "0 packages are already published.";
- "Successfully published:" `@trpc-mcp/ai-sdk@0.1.0`, `core@0.1.0`, `mcp@0.1.0`, `otel@0.1.0` and `tasks-bullmq@0.1.0` (03:51:49Z);
- "Creating git tags... Created git tags." The tags reached GitHub (task 5b).

The only warning was in setup-node's post step: "Failed to save: Unable to reserve cache with key node-cache-Linux-x64-pnpm-..., another job may be creating this cache." The CI run on the same commit ran at the same time. It does not affect the release.

## 5a. The registry

`npm view <name>@0.1.0 name version dist.integrity dist.attestations dependencies peerDependencies --json`, with an empty npm user config, at 03:59:10Z:

| Package | `dependencies` | `peerDependencies` | Placeholder `0.0.0-stage` | 0.1.0 live |
|---|---|---|---|---|
| `@trpc-mcp/core` | none | `@trpc/server` ^11.0.0, `zod` ^3.25.0 \|\| ^4.0.0, `zod-to-json-schema` ^3.24.0 (optional) | 03:51:45.301Z | 03:55:52.882Z |
| `@trpc-mcp/ai-sdk` | `@trpc-mcp/core` 0.1.0 | `ai` ^7.0.0, `zod` ^3.25.0 \|\| ^4.0.0 | 03:51:48.364Z | 03:54:25.322Z |
| `@trpc-mcp/mcp` | `@trpc-mcp/core` 0.1.0 | `@modelcontextprotocol/server` ~2.6.0 | 03:51:48.485Z | 03:55:57.413Z |
| `@trpc-mcp/otel` | `@trpc-mcp/core` 0.1.0 | `@opentelemetry/api` ^1.9.0 | 03:51:48.293Z | 03:56:57.670Z |
| `@trpc-mcp/tasks-bullmq` | `@trpc-mcp/core` 0.1.0 | `bullmq` ^6.0.0 | 03:51:48.896Z | 03:55:57.307Z |

`dist.integrity`:
- core `sha512-m8JAKwIff1+fwawRBYJ6Ns4VJbqy17LzYExbeLCDh8a6b/xyjJH3drmgQ9q0UaC3KoIWUUWqgDUbGpqSzxgZvg==`
- ai-sdk `sha512-iSKcBxbi9q2VQbSmm8ZwPOm8al1veb3P7KFFdNQxJv6QqGFaoCCVSbbXWpXX22XFVGzqcmNr1Z0mo+t961zfTA==`
- mcp `sha512-X5CCEP3SZQEzPDKGOvH1pZA0ihIZp+Erqv87n6ud9uT5naD+IEHHsPLyGDSA/SMNHWfDz6G7WGsp5/fZBZtRlg==`
- otel `sha512-PzHreaCcmqCWBSqX0HsH/lt5zFYaKLpoYtXnCQyAJVwsAkJ+V2helt4rRiLLy+n06klE9psrOMGr+4iXC1Ln8w==`
- tasks-bullmq `sha512-9xK7JuycNM+tv5fOCddz5KebPQPRsNprExAmDVTWVa6/drnn3ah4S97HffCOWQCKtMTT6+Yr3YmPPY46skEOkg==`

Notes:
- Every 0.1.0 is published by `arhat-dahiwale`, the only maintainer. Each has 9 files and `gitHead` `0963db3`. `latest` is 0.1.0 on all five.
- **The first check failed, and was not a release failure.** At 03:55:21Z only `ai-sdk` had 0.1.0; the other four answered E404 "No match found for version 0.1.0". The raw packuments showed each package with only `0.0.0-stage`, and `latest` pointing to it. From 03:58:25Z all five had 0.1.0. Between 03:54:25 and 03:55:53Z, `ai-sdk@0.1.0` was live while its dependency `core@0.1.0` was not.
- **Provenance.** `GET https://registry.npmjs.org/-/npm/v1/attestations/<name>@0.1.0` holds two attestations per package: npm's publish attestation v0.1 and SLSA provenance v1. Decoded, the provenance statement names:
  - workflow `https://github.com/arhat-dahiwale/trpc-mcp-agent`, `.github/workflows/release.yml`, `refs/heads/main`;
  - resolved commit `0963db35ce33a5d1b18804b9629ab5e6c1bd62aa`;
  - builder `https://github.com/actions/runner/github-hosted`, invocation run 52674116790, attempt 1;
  - subject `pkg:npm/%40trpc-mcp/<name>@0.1.0`, whose sha512 equals `dist.integrity`.
  
  The Rekor entries were integrated at 03:51:43 to 03:51:46Z (log indexes 4641910616 for core, and 4641911512 to 4641911516 for the others), so pnpm signed during the workflow.

## 5c. Clean install

In `%TEMP%\run7\verify`, an empty folder, with npm 11.3.0 on Node 24.2.0, an empty npm user config (no credential) and a throwaway cache. The README's `pnpm add` lines were run as `npm install`, because the project was created with `npm init -y`:

| Step | Command | Result |
|---|---|---|
| init | `npm init -y`, then `npm pkg set type=module` (the README asks for `"type": "module"`) | exit 0 |
| README, Quickstart | `npm install @trpc-mcp/core @trpc-mcp/mcp @modelcontextprotocol/server @trpc/server zod` | 29 packages added, 0 vulnerabilities |
| README, Quickstart | `npm install -D tsx` | 29 added |
| README, Vercel AI SDK | `npm install @trpc-mcp/ai-sdk ai` | 31 added |
| README, Durable tasks | `npm install @trpc-mcp/tasks-bullmq bullmq ioredis` | 24 added; npm warned that `node-abort-controller@3.1.1` is deprecated |
| from the brief, not in the README | `npm install @trpc-mcp/otel @opentelemetry/api` | 2 added, 1 changed |
| test client for 5d | `npm install -D @modelcontextprotocol/client@~2.6.0` | 5 added |

Resolved: the five `@trpc-mcp/*` at 0.1.0, `@modelcontextprotocol/server` 2.6.0, `@trpc/server` 11.37.2, `zod` 4.6.7, `ai` 7.1.23, `@opentelemetry/api` 1.10.0, `bullmq` 6.9.8, `ioredis` 6.2.0 and `tsx` 4.23.18. A fresh install gets ioredis 6, which is also what bullmq 6.9.8 depends on, while `scripts/smoke-tarballs.mjs` pins `^5.0.0`. The README's `import IORedis from "ioredis"` still yields a constructor.

Exports, the same count both ways:

| Package | ESM (`node --input-type=module`, `dist/index.js`) | `require()` (`dist/index.cjs`) |
|---|---|---|
| `@trpc-mcp/core` | 29 | 29 |
| `@trpc-mcp/ai-sdk` | 1 | 1 |
| `@trpc-mcp/mcp` | 5 | 5 |
| `@trpc-mcp/otel` | 1 | 1 |
| `@trpc-mcp/tasks-bullmq` | 2 | 2 |

`npm audit signatures`:

```text
audited 120 packages in 8s
120 packages have verified registry signatures
57 packages have verified attestations
```

## 5d. Quickstart

- `examples/quickstart/router.ts` and `mcp-server.ts` were copied into the temp project unchanged (SHA-256 compared). Their imports (`@trpc-mcp/core`, `@trpc-mcp/mcp`, `@trpc/server`, `zod`) resolve to the installed packages.
- The server ran as `node --import tsx mcp-server.ts`, with `RUN_QUICKSTART_SERVER=1`, which the example needs before it calls `serveStdio`, and `USER_ID=u1`.
- The MCP SDK client 2.6.0 drove it over stdio, as `scripts/smoke-tarballs.mjs` does:

| Client | Era | Tools | `searchNotes({ query: "pricing" })` | `searchNotes({ query: "" })` |
|---|---|---|---|---|
| default | legacy | `["searchNotes"]` | `isError: false`, text `[{"id":"1","title":"Result for pricing"}]` | `isError: true`, code `BAD_REQUEST` |
| pinned 2026-07-28 | modern | `["searchNotes"]` | the same | the same |

There is no `structuredContent`, because the procedure declares no output schema (`packages/mcp/src/server.ts`).

The temp project and its npm cache were deleted afterwards. No server process was left.

## How GitHub was accessed

- **The GitHub CLI:** portable `gh` 2.108.0, the latest release (2026-12-16), downloaded into the temp folder. Its zip's SHA-256 `fbf16c54...301ef7` matched `gh_2.108.0_checksums.txt` from the same release.
- **The token:** a wrapper script read it with `git credential fill` into its own memory and passed it to `gh` as `GH_TOKEN` in the child's environment. It masked the token in all output and never wrote or printed it.
- **What the wrapper allowed:**
  - only this repository;
  - `api` GETs only;
  - `pr ready 2` once, and the exact `pr merge 2 --merge --match-head-commit 4e0e684...` once;
  - no `--admin`, `--auto`, `--squash`, `--rebase` or `--delete-branch`.
- **gh's settings:** `gh` ran from the temp folder with its own `GH_CONFIG_DIR`, `GH_PROMPT_DISABLED`, `GH_PAGER=cat` and `GH_TELEMETRY=false`.
- **Job logs:** fetched through the REST API with the redirect handled by hand. The signed log URL (`productionresultssa2.blob.core.windows.net`) was fetched without the token.
- **Writes:** the merge was the only write to GitHub through the API, and the push of this branch is the only `git push`.

## What a human must still do

1. **Staged publishing.**
   - Check the Staged Packages tab on npmjs.com, and confirm nothing is left in the queue.
   - Find out why a direct `pnpm publish` with `NPM_TOKEN` was staged. The token type ("stage only" or "publish and stage") is one place to look.
   - If publishes are staged from now on, every release needs a maintainer's 2FA approval before it is installable, and the Release workflow reports success before that approval.
2. **The `0.0.0-stage` placeholders.** All five packages keep a public stub version `0.0.0-stage`. Decide whether to leave them or deprecate them (`npm deprecate`).
3. **Trusted publishing**, shortly before the next release (0.1.1 or 0.2.0, with a changeset). Runbook step 11 has the details:
   - for each of the five packages: Settings, Trusted publishing, GitHub Actions, with owner `arhat-dahiwale`, repository `trpc-mcp-agent`, workflow `release.yml` and no environment;
   - the runbook says to also allow `npm publish`, because new configurations allow only `npm stage publish`. After item 1, decide whether releases should go live directly or through the stage queue;
   - a new configuration expires unless its first publish succeeds **within 2 days** of creating it;
   - then set the repository variable `NPM_TRUSTED_PUBLISHING=true`.
4. **Delete the npm token** once a release has gone out through trusted publishing:
   - delete it on npmjs.com, and delete the `NPM_TOKEN` repository secret;
   - then set "Require two-factor authentication and disallow tokens" on each package.
   
   Direct publishing with bypass-2FA tokens ends on 2027-02-28 in any case.
5. **Announce** from `docs/ANNOUNCE.md`, after reviewing it. No GitHub release exists. Write one by hand from the `@trpc-mcp/core@0.1.0` tag if you want one.
6. **Dependabot PRs #3 and #4** against `main`. Review them. Any merge into `main` runs Release again, which publishes only package versions that are not on npm yet.
7. **This report branch.** `overnight/run-7-reports` is not merged. Merging it into `main` runs Release, which finds 0.1.0 published and publishes nothing.
8. **Small fixes this run found:**
   - the root README has no install line for `@trpc-mcp/otel` and `@opentelemetry/api`;
   - [RELEASE_RUNBOOK.md](../run-5/RELEASE_RUNBOOK.md) expects a direct publish and annotated tags; this release was staged, and its tags are lightweight.
9. **Still open from earlier runs** (run 6's list):
   - the API freeze list in [API_REVIEW.md](../run-1/API_REVIEW.md); `release.yml`'s header asks for a freeze before the first release;
   - branch protection for `main`;
   - the D7 demand check;
   - the merged branches `overnight/release-prep`, `overnight/run-5-reports` and `overnight/phases-0-6`, kept because this run may not delete branches.

## Left on this machine

- **Repository:** the checkout is on `overnight/run-7-reports`. The local `main` branch was not moved; `origin/main` is M.
- **Docker:** no container left. The gitleaks container ran with `--rm`, and no image was pulled or removed. Other projects' containers were not touched.
- **Processes:** none left running.
- **npm cache:** the gate's `npm view` calls (G7) used the default npm cache before the throwaway cache was set up. Everything after that used `%TEMP%\run7\npm-cache`, which is deleted.
- **Deleted at the end:** the temp folder `%TEMP%\run7`, which held the gh download, the API outputs, the job logs and the scripts.
