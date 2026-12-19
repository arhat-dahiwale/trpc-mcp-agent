# OVERNIGHT.md (run-2)

Branch `overnight/durable-tasks-demo`. Nothing pushed, merged, tagged or published.

## Summary

Run reports moved from the repo root into `reports/`, links fixed, and the convention recorded in AGENTS.md. No `SECURITY_REVIEW.md` yet: this run's brief named it but included no security-review task.

## Tasks

| Task | Status | Commit | Verified | Human still needs to |
|---|---|---|---|---|
| Move reports with `git mv` (own commit) | done | 6255dde | `git show --stat`: three pure renames (0 lines changed): `OVERNIGHT.md` and `API_REVIEW.md` to `reports/run-1/`, `T0_REPORT.md` to `reports/run-0/` | - |
| Fix links and paths to the old locations | done | (see LOGS.md Session 14) | grep for `OVERNIGHT.md`, `T0_REPORT`, `API_REVIEW` outside `reports/` and LOGS.md finds only new paths. Fixed: `.github/workflows/release.yml`, DURABLE_TASKS.md, PHASES.md, `examples/backend/src/infra.ts`, and links inside `reports/run-1/OVERNIGHT.md`. README, AGENTS.md, the docs site, docs/ANNOUNCE.md, scripts and tests had no references. LOGS.md past entries are left as written (append-only); Session 14 records the moves. | - |
| `reports/README.md` and the AGENTS.md rule | done | (see LOGS.md Session 14) | one line per run with links; AGENTS.md section 1 step 5 | - |
| SECURITY_REVIEW.md | not started | - | no security-review task in this brief | Send the security-review part of the brief if one was intended |
