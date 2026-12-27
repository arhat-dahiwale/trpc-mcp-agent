# Changesets

Release notes and version bumps for the five published packages (`@trpc-mcp/core`, `/mcp`, `/ai-sdk`, `/otel`, `/tasks-bullmq`) are managed with [Changesets](https://github.com/changesets/changesets). Each package's `CHANGELOG.md` is generated from the files in this folder when a release is prepared; do not write changelogs by hand.

- A change to a published package needs a changeset: run `pnpm changeset`, pick the packages and the bump, and describe the change for users. Commit the new file with the change.
- Pre-1.0, breaking changes are `minor` bumps and must say "Breaking" in the description.
- Apps (`apps/*`), examples (`examples/*`) and `packages/test-utils` are private and get no changesets.
- Releases run only from `main`, in `.github/workflows/release.yml`. With pending changesets, the Changesets action opens a "Version packages" pull request, and merging it publishes. With none, it publishes every package version that is not on npm yet. The first release works that way: this folder holds no changesets, so the push to `main` that brings the five packages at 0.1.0 publishes them. Nothing is published until npm credentials are configured (see that workflow).

Configuration: [`config.json`](./config.json) (`access: public`, `baseBranch: main`).
