## What and why

<!-- What does this change, and why? Link the issue it fixes, if any. -->

## Checks

- [ ] `pnpm typecheck && pnpm lint && pnpm test` pass
- [ ] `pnpm build && pnpm check:publish` pass (when a published package changes)
- [ ] Tests added or updated (negative tests for policy, errors, exposure or task ownership)
- [ ] A changeset (`pnpm changeset`) for changes to a published package
- [ ] Docs updated where behavior changed (README, API.md, ARCHITECTURE.md, DATA.md, `apps/docs/content`)

Security problems go through [SECURITY.md](../SECURITY.md), not a pull request.
