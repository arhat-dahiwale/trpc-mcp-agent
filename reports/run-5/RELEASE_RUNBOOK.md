# Release runbook: first publish of the five @trpc-mcp packages at 0.1.0

Written by run 5 on 2026-12-29. **Merging PR #2 is the release**: `main` has no pending changesets, so the push that the merge creates makes `.github/workflows/release.yml` publish `@trpc-mcp/core`, `ai-sdk`, `mcp`, `otel` and `tasks-bullmq` at 0.1.0, as soon as the `NPM_TOKEN` repository secret exists.

> **Updated by run 6 (2026-12-29).** Run 6 fast-forwarded `overnight/release-prep` to the run-5 reports, so they are now part of PR #2 (step 4's first decision is settled), and added the fixes in [reports/run-6/OVERNIGHT.md](../run-6/OVERNIGHT.md). The table below is run 5's record and names an old head. Run 6 verified and rehearsed `29894c4b8938d808e944cb33d8442fb7007b80a1` (29894c4): every check, CI, the publish command with `--dry-run`, and `release.yml` unchanged since 81a92ec. The branch head is run 6's report commit on top of it, which changes only `reports/`, `LOGS.md` and `PHASES.md`. The prompt below now uses that rehearsed commit, and calls itself run 7, because this run was run 6: set `EXPECTED_HEAD` to the PR head before pasting.

## State when this was written

| Item | Value |
|---|---|
| Release branch | `overnight/release-prep`, head `81a92ecd501a21612a5de213f6b8e0c729983ec4` (81a92ec) |
| PR | [#2](https://github.com/arhat-dahiwale/trpc-mcp-agent/pull/2), draft, open, base `main`, mergeable |
| `main` | `217dca853b7c4a629793b7304323b122259125e1`, unprotected, no rulesets |
| CI on 81a92ec | push run [52515989604](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/52515989604) and PR run [52516001973](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/runs/52516001973): success, 12 jobs |
| npm | all five names answer E404; `-/org/trpc-mcp/package` answers 404 |
| Repository secrets and variables | none (`NPM_TOKEN` and `NPM_TRUSTED_PUBLISHING` absent) |
| Merge methods allowed | merge commit, squash, rebase (use **merge commit**) |
| Reports of this run | branch [`overnight/run-5-reports`](https://github.com/arhat-dahiwale/trpc-mcp-agent/tree/overnight/run-5-reports) (`reports/run-5/`), not part of PR #2 |

What the merge does: CI runs on `main`, and so does Release.
- Release's `credentials` job sees `NPM_TOKEN`.
- The release job installs, lints, typechecks, builds and runs check:publish and the bundle-size check.
- changesets/action v2.2.0 then logs "No changesets found. Attempting to publish any unpublished packages to npm" and runs `pnpm release` (`pnpm build && changeset publish`).
- Changesets CLI 3.0.3 publishes the five packages in dependency order, core first. In each package directory it runs `pnpm publish --json --access public --tag latest --no-git-checks`, with `PNPM_CONFIG_PROVENANCE=true`.
- It creates annotated tags such as `@trpc-mcp/core@0.1.0`, and the action pushes them. No GitHub releases are created, because there is no `CHANGELOG.md`.

Run 5 rehearsed every step of that up to the upload itself; see [OVERNIGHT.md](./OVERNIGHT.md).

## Steps for the human

Do them in this order. Steps 1 to 4 need you. Steps 5 to 9 can be done by hand, or by pasting the prompt at the end of this file into a fresh Kiro session.

1. **Create the npm organisation `trpc-mcp`.**
   - Turn on two-factor authentication for your npm account first.
   - Then on npmjs.com, Add Organization, name `trpc-mcp`, on the free plan for public packages. The org owns the `@trpc-mcp` scope.
   - If the name is refused because a user or org already holds it, stop: every package name would have to change.
   - If the org settings offer a 2FA requirement for members, turn it on.
2. **Create a granular access token** (npmjs.com, Access Tokens, Generate New Token, Granular Access Token):
   - name `trpc-mcp-agent release 0.1.0`, expiration 7 days, no IP ranges (GitHub-hosted runners have no fixed addresses);
   - Packages and scopes: **Read and write, publish and stage** (direct publishing), only the scope `@trpc-mcp`. A stage-only token fails with `E_STAGE_REQUIRED`, because `pnpm publish` publishes directly;
   - Organizations: no access. Organization access does not grant publishing;
   - **Bypass two-factor authentication: on.** CI cannot answer a 2FA prompt.
   - Deadline: npm plans to end direct publishing with bypass-2FA tokens on **2027-02-28** and to expire those tokens then ([GitHub changelog, 2026-12-14](https://blog.github.com/changelog/2026-12-14-npm-ending-bypass-2fa-direct-publishing-feb-28-2027-whats-next-ga/)). The [npm docs](https://docs.npmjs.com/about-access-tokens) still say January 2027. Publish in January to be safe.
3. **Add the token as the repository secret `NPM_TOKEN`:** GitHub, Settings, Secrets and variables, Actions, New repository secret. Or run `gh secret set NPM_TOKEN --repo arhat-dahiwale/trpc-mcp-agent` and paste the token at the prompt, never as a command-line argument. Do not add `NPM_TRUSTED_PUBLISHING` yet.
4. **Decide two things before the merge:**
   - **The run-5 reports.** Either fast-forward `overnight/release-prep` to `overnight/run-5-reports` first, which touches only `reports/`, `LOGS.md` and `PHASES.md`, and wait for CI to pass again. Or merge `overnight/run-5-reports` into `main` after the release. That later push runs Release again, which then finds nothing unpublished and publishes nothing.
   - **Optional:** a branch protection rule or ruleset on `main` that requires the CI checks. This run was not allowed to change settings.
5. **Gate checks.** Stop if any of them fails:
   - the PR head is the commit you expect;
   - CI is green on it;
   - `main` is still `217dca8`, or an ancestor of the head;
   - `.changeset/` holds only `README.md` and `config.json`;
   - the five packages are at 0.1.0 and still E404 on npm;
   - `NPM_TOKEN` exists (by name);
   - `release.yml` is unchanged since 81a92ec.
6. **Mark PR #2 ready for review** (`gh pr ready 2`).
7. **Merge it as a merge commit:** `gh pr merge 2 --merge --match-head-commit <head SHA>`. Do not squash or rebase: the 60-odd commits and their reports stay readable, and `main` keeps the reviewed SHAs.
8. **Watch the Release run on `main`:**
   - `credentials` must report "npm credentials found";
   - the release job must publish five packages and push five tags;
   - CI on `main` should pass too.
9. **Verify on npm**, for each package:
   - `npm view @trpc-mcp/<name>@0.1.0 dist.attestations --json` shows `"predicateType": "https://slsa.dev/provenance/v1"`. That is the first real test of provenance signing;
   - the manifest's `@trpc-mcp/core` dependency is `0.1.0`, not `workspace:*`;
   - in an empty folder, `npm install` the README's install lines from the registry, import each package (ESM and CommonJS), and run `npm audit signatures`;
   - run the README quickstart against the installed packages.
10. **If the release run fails:**
    - read the failing step and fix the cause;
    - then re-run the failed jobs (Actions, the run, Re-run failed jobs). This is safe: Changesets skips versions already on npm, so a partial publish completes;
    - a mistaken publish can be unpublished within 72 hours if nothing depends on it ([npm unpublish policy](https://docs.npmjs.com/policies/unpublish)). A version number can never be reused, so a fix after an unpublish needs 0.1.1;
    - otherwise use `npm deprecate`.
11. **Set up trusted publishing, shortly before the next release** (0.1.1 or 0.2.0, with a changeset):
    - For each of the five packages: npmjs.com, the package, Settings, Trusted publishing, GitHub Actions, with owner `arhat-dahiwale`, repository `trpc-mcp-agent`, workflow `release.yml` and no environment.
    - Under allowed actions, **also allow `npm publish`**. New configurations allow only `npm stage publish`, and `pnpm publish` publishes directly.
    - A new configuration expires unless its first publish succeeds **within 2 days** ([npm docs](https://docs.npmjs.com/trusted-publishers)).
    - Then set the repository variable `NPM_TRUSTED_PUBLISHING=true`.
    - Run 4 saw pnpm 12 ask GitHub for an OIDC token before it falls back to `NODE_AUTH_TOKEN`. Whether the exchange with npm then succeeds is untested until that release.
12. **Delete the token** once a release has gone out through trusted publishing:
    - delete it on npmjs.com (Access Tokens) and delete the `NPM_TOKEN` secret on GitHub;
    - then, on each package, Settings, Publishing access, choose "Require two-factor authentication and disallow tokens".
13. **Announce** from `docs/ANNOUNCE.md` after editing it:
    - it presents durable tasks as new, but [DEMAND_CHECK.md](./DEMAND_CHECK.md) found two TypeScript libraries that already make MCP Tasks durable, so say what is specific here (tRPC procedures, middleware and policy, a BullMQ worker);
    - write the GitHub release by hand from the `@trpc-mcp/core@0.1.0` tag if you want one;
    - post where you choose; the demand-check drafts are separate and optional.

## Prompt for a fresh Kiro session (post-token part only)

Paste everything between the two lines below. Before pasting, replace the `EXPECTED_HEAD` placeholder with the full SHA of PR #2's head, the commit you reviewed (run 6 edited this paragraph and the prompt's parameters, number and report paths).

---

```text
UNATTENDED RUN 7 (first release: gate checks, merge PR #2, watch the release, verify
the packages). You have no memory of this project. Nobody is available to answer
questions or approve anything until morning. Never ask me anything and never wait
for a permission. If a command is blocked or needs approval, rewrite it (file edit
tools, a script file, a different approach) or record it as blocked in the report
and move on.

PARAMETERS
- REPO: arhat-dahiwale/trpc-mcp-agent (https://github.com/arhat-dahiwale/trpc-mcp-agent)
- PR: #2, head branch overnight/release-prep, base main
- EXPECTED_HEAD: <full SHA of the PR #2 head you reviewed; after run 6, its report commit>
- REHEARSED_HEAD: 29894c4b8938d808e944cb33d8442fb7007b80a1 (run 6 rehearsed the release on it)
- EXPECTED_MAIN: 217dca853b7c4a629793b7304323b122259125e1
- PACKAGES: @trpc-mcp/core, @trpc-mcp/ai-sdk, @trpc-mcp/mcp, @trpc-mcp/otel,
  @trpc-mcp/tasks-bullmq, all at 0.1.0

PROJECT CONTEXT
- Five npm packages that turn a tRPC router into an MCP server and Vercel AI SDK
  tools, plus experimental durable tasks (Redis, BullMQ). pnpm workspaces and
  Turborepo, TypeScript, Node 22+. Windows host: PowerShell 5.1 mangles embedded
  double quotes, so put anything non-trivial in script files (.ps1, .mjs, .sh)
  under the temp folder. Docker is available.
- Nothing is published yet. .changeset/ holds no changesets, so the push that
  merging PR #2 creates on main makes .github/workflows/release.yml publish all
  five packages at 0.1.0 with provenance: the merge IS the release. The owner has
  created the @trpc-mcp npm organisation and added an npm granular token as the
  repository secret NPM_TOKEN.
- Orient first: read AGENTS.md, PHASES.md, reports/README.md, the last 3 entries of
  LOGS.md, reports/run-5/RELEASE_RUNBOOK.md, reports/run-5/OVERNIGHT.md and
  reports/run-6/OVERNIGHT.md (all on the branch since run 6). If anything
  contradicts this prompt, trust the repo, note the difference in the report, and
  do not merge.

AUTONOMY
- Non-interactive settings: CI=true, GIT_TERMINAL_PROMPT=0, GCM_INTERACTIVE=never,
  GH_PROMPT_DISABLED=1, GH_PAGER=cat. No watch modes except `gh run watch`. Run
  commands one at a time.
- Choose the safest reversible option when unsure and record it under "Unattended
  decisions" in LOGS.md (AGENTS.md requires a LOGS.md entry for every session).
- A problem that fails 3 times: mark it blocked in the report and move on. Never
  loop. Stop every process and container you start.
- Do not invent library or GitHub APIs: check --help or the official docs and
  record what you verified.

AUTHORISATION (explicit, from the repository owner)
- You may use the GitHub credentials already on this machine (Git Credential
  Manager; read the token with `git credential fill` into a process variable) for
  API calls on REPO only, through REST or through a portable GitHub CLI: download
  the latest gh_<version>_windows_amd64.zip from github.com/cli/cli/releases into
  the temp folder, check its SHA-256 against gh_<version>_checksums.txt from the
  same release, pass the token as GH_TOKEN in the process environment only, and
  delete the download at the end. Never print, store, log or commit a token.
- You may mark PR #2 ready for review and merge PR #2 into main AS A MERGE COMMIT,
  once and only after every gate check below passes. You may push one new branch,
  overnight/run-7-reports, for the report.

HARD LIMITS (these override everything above)
- Merge nothing but PR #2, never with squash or rebase, never with --admin, never
  before all gate checks pass. Never push to main yourself (the merge is the only
  change to main). Never force-push, never delete branches, never change
  repository settings, secrets or variables.
- Never run npm publish or pnpm publish (not even --dry-run in this run): the
  release workflow publishes. Never log in to npm, never touch any npm account,
  organisation or token, never read or print the NPM_TOKEN value. Check secrets by
  NAME only.
- Never create tags or releases yourself (the release workflow pushes the version
  tags; that is expected). Never re-run, cancel or dispatch a workflow: if the
  Release run fails, record it and stop. The owner decides about a re-run.
- Do not post, comment or message anyone anywhere.
- Do not touch other projects' containers or anything outside this repo except
  temp files.

TASKS, in order

1. Gate checks. Record each one's result. If ANY fails, do not mark ready and do
   not merge: write the report and stop.
   G1. `git fetch --all --prune`, `git checkout overnight/release-prep`, clean
       tree, local HEAD == origin/overnight/release-prep == EXPECTED_HEAD.
   G2. If EXPECTED_HEAD != REHEARSED_HEAD: `git diff --name-only REHEARSED_HEAD
       EXPECTED_HEAD` may list only files under reports/, LOGS.md and PHASES.md.
       Anything else fails the gate.
   G3. PR #2 (GET /repos/REPO/pulls/2): state open, not merged, base main, head
       ref overnight/release-prep, head sha == EXPECTED_HEAD, mergeable == true.
   G4. CI (GET /repos/REPO/actions/runs?head_sha=EXPECTED_HEAD): the newest "CI"
       runs for the push and pull_request events are completed with conclusion
       success, and every job of each succeeded (GET .../runs/{id}/jobs).
   G5. origin/main == EXPECTED_MAIN, or origin/main is an ancestor of
       EXPECTED_HEAD (`git merge-base --is-ancestor`).
   G6. `.changeset/` contains only README.md and config.json (no pending changeset).
   G7. The five packages: package.json version 0.1.0, not private; every other
       workspace package is private. `npm view <name> version` answers E404 for
       all five (nothing is on npm yet). If any of them exists, stop: someone
       published already.
   G8. GET /repos/REPO/actions/secrets lists a secret named NPM_TOKEN (names only;
       values are never returned or printed).
   G9. .github/workflows/release.yml at EXPECTED_HEAD: `git diff REHEARSED_HEAD
       EXPECTED_HEAD -- .github/workflows/release.yml` is empty; it runs on push
       to main only; the credentials job is limited to refs/heads/main and REPO;
       the release job has id-token: write; the publish step sets
       PNPM_CONFIG_PROVENANCE: "true"; changesets/action is pinned to
       8e7ff653316c02f4d48119ea3c54515d9625d65a with publish-script `pnpm release`;
       root package.json "release" is `pnpm build && changeset publish`.
   G10. gitleaks (Docker image zricethezav/gitleaks:v8.30.1, --redact) over
       `--log-opts=REHEARSED_HEAD..EXPECTED_HEAD` when they differ: no leaks.

2. Mark PR #2 ready for review (`gh pr ready 2 --repo REPO`; it uses GraphQL's
   markPullRequestReadyForReview). Then GET the PR again: draft false, head sha
   still EXPECTED_HEAD, mergeable true, mergeable_state "clean". If it is not
   clean, record the state and stop without merging.

3. Merge PR #2 as a merge commit, guarded by the head SHA:
   `gh pr merge 2 --repo REPO --merge --match-head-commit EXPECTED_HEAD`
   (or REST PUT /repos/REPO/pulls/2/merge with {"merge_method":"merge",
   "sha":"EXPECTED_HEAD"}; 409 means the head moved: stop). Record the merge
   commit SHA M and confirm `git fetch` shows origin/main == M with parents
   EXPECTED_MAIN-or-later and EXPECTED_HEAD. Do not delete the head branch.

4. Watch the release. Find the "Release" run for head_sha M on main (gh run list
   --repo REPO --workflow release.yml --branch main) and `gh run watch <id>
   --exit-status` (timeout 30 minutes). Record per job and step: the credentials
   job must say "npm credentials found; the release job runs."; the release job's
   install, lint, typecheck, build, check:publish, bundle-size and changesets
   steps must succeed; the changesets step log should show "No changesets found.
   Attempting to publish any unpublished packages to npm", five "published"
   packages, and the pushed tags. Also record the "CI" run for M on main. If the
   Release run fails: do not re-run or cancel anything; record the failing step
   and its log excerpt (without secrets), and go to task 6.

5. Verify the published packages (read-only):
   a. For each package: `npm view <name>@0.1.0 name version dist.integrity
      dist.attestations dependencies peerDependencies --json`. Expected: version
      0.1.0; dist.attestations.provenance.predicateType
      "https://slsa.dev/provenance/v1"; dependencies on @trpc-mcp/core are
      "0.1.0" (never "workspace:"). Missing provenance is a finding, not a reason
      to act.
   b. `git ls-remote --tags origin` shows the five tags <name>@0.1.0.
   c. In an empty temp folder: `npm init -y`, then install from the registry
      exactly what the root README's install lines name (the five packages and
      their peers: @modelcontextprotocol/server, @trpc/server, zod, ai,
      @opentelemetry/api, bullmq, ioredis). Import each package with ESM
      (node --input-type=module) and with require(), and print its export
      count. Run `npm audit signatures` there and record the output.
   d. Run the README quickstart against the installed packages: copy
      examples/quickstart's router and server code into the temp project,
      point it at the installed packages, and call its tool with the MCP SDK
      client over stdio (examples/quickstart and scripts/smoke-tarballs.mjs show
      how). Record the tool result.
   Delete the temp project afterwards.

6. Report. Create the branch overnight/run-7-reports from origin/main (or from
   overnight/release-prep if nothing was merged), write reports/run-7/RELEASE.md
   (a row per task and gate with status, the SHA or run id, and what was
   verified, plus a "what a human must still do" list: set up trusted publishing
   per package within 2 days of configuring it, delete the npm token and the
   NPM_TOKEN secret afterwards, the announcement, any failure above), add the run
   to reports/README.md, append the LOGS.md entry (with "Unattended decisions"),
   tick PHASES.md ("Publish with provenance") only if task 5a showed provenance on
   all five packages, commit, and push only that new branch. Stop every process
   and container you started, delete temp downloads, then stop.
```

---
