# Run reports

One line per agent run, newest last. Each run writes its reports to `reports/run-N/` (see AGENTS.md section 1).

- **run-0** (2026-12-17, T0 audit and design): [T0_REPORT.md](./run-0/T0_REPORT.md)
- **run-1** (2026-12-18/19, unattended overnight run: T2-T4, Phases 7-9): [OVERNIGHT.md](./run-1/OVERNIGHT.md), [API_REVIEW.md](./run-1/API_REVIEW.md)
- **run-2** (2026-12-19, reports folder, then the unattended hardening run): [OVERNIGHT.md](./run-2/OVERNIGHT.md), [SECURITY_REVIEW.md](./run-2/SECURITY_REVIEW.md)
- **run-3** (2026-12-19/20, unattended final run: compose E2E, task quota and batched Redis reconcile, Node 22, docs match the code, all checks uncached): [OVERNIGHT.md](./run-3/OVERNIGHT.md); its security finding S16 and the S6 fix are also recorded in [SECURITY_REVIEW.md](./run-2/SECURITY_REVIEW.md#update-after-run-3)
- **run-4** (2026-12-22, unattended release preparation: S16 fixed, Node 26, secret scan, cleanup, repository files and npm metadata, CI on GitHub Actions, branch pushed with draft PR #2): [OVERNIGHT.md](./run-4/OVERNIGHT.md); the S16 fix is also recorded in [SECURITY_REVIEW.md](./run-2/SECURITY_REVIEW.md#update-after-run-4). Follow-up on 2026-12-27/28 (Next.js 16.5.3 in the three apps, first release set up as 0.1.0 with no pending changesets, release path confirmed): [same report](./run-4/OVERNIGHT.md#follow-up-run) and [SECURITY_REVIEW.md](./run-2/SECURITY_REVIEW.md#update-after-the-run-4-follow-up). Second follow-up on 2026-12-28 (provenance through `PNPM_CONFIG_PROVENANCE`, pnpm 12.31.0, the last Next, hono and cross-spawn advisories, the landing footer, a corrected PR #2 description): [same report](./run-4/OVERNIGHT.md#second-follow-up-run) and [SECURITY_REVIEW.md](./run-2/SECURITY_REVIEW.md#update-after-the-second-run-4-follow-up)
