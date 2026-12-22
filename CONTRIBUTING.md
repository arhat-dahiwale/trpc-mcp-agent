# Contributing

Thanks for helping. This repo is a pnpm + Turborepo monorepo: the published packages live in `packages/` (`core`, `mcp`, `ai-sdk`, `otel`, `tasks-bullmq`), the demo apps in `apps/`, and runnable examples in `examples/`. AI coding agents must also follow [AGENTS.md](./AGENTS.md).

Report security problems privately, as described in [SECURITY.md](./SECURITY.md), not in a public issue. Everyone taking part follows the [Code of Conduct](./CODE_OF_CONDUCT.md); questions go through [SUPPORT.md](./SUPPORT.md).

## Setup

- Node 22.12 or later (the packages declare `>=22`; vitest 5 needs 22.12). CI tests 22, 24 and 26.
- pnpm 12, the version in `packageManager`. On Node 22 and 24, `corepack enable` installs it; Node 25 and later no longer ship corepack, so run `npm install -g pnpm@<that version>` instead. Use `pnpm`, never `npm` or `yarn`.
- Docker, only for the Redis and Postgres tests and `pnpm ci:linux`.

```bash
pnpm install
pnpm build
```

The Redis and Postgres tests (`packages/tasks-bullmq`, `examples/bullmq-jobs`, `examples/backend`) are reported as skipped when the service is unreachable. To run them:

```bash
docker run -d --name trpc-mcp-redis -p 6399:6379 redis:8-alpine
docker run -d --name trpc-mcp-postgres -p 5439:5432 \
  -e POSTGRES_USER=trpcmcp -e POSTGRES_PASSWORD=trpcmcp-local-dev -e POSTGRES_DB=trpcmcp \
  postgres:17-alpine
```

Other hosts or ports: set `REDIS_URL` and `DATABASE_URL`.

## Checks

```bash
pnpm typecheck && pnpm lint && pnpm test   # required before every pull request
pnpm build && pnpm check:publish           # when a published package changes (publint + attw)
pnpm ci:linux                              # the same checks on Linux, Node 22, 24 and 26, in Docker
pnpm smoke:tarballs                        # pack the packages and run the README in a clean project (needs Redis)
pnpm test:e2e                              # Playwright against a running demo (pnpm dev)
```

If a check fails and you cannot fix it, say so in the pull request.

GitHub Actions (`.github/workflows/ci.yml`) runs the same checks, plus `pnpm smoke:tarballs` and `pnpm test:zod3` (every package's tests under Zod 3, except the demo backend's: Better Auth needs Zod 4), on Node 22, 24 and 26 for every push and pull request. Releases happen only from `main`, through `.github/workflows/release.yml` and Changesets (see [.changeset/README.md](./.changeset/README.md)).

## Conventions

- Conventional Commits (`feat(core): ...`, `fix(mcp): ...`, `docs: ...`, `chore: ...`), one logical change per commit.
- A change to a published package needs a changeset (`pnpm changeset`). A change to a public signature also updates [API.md](./API.md).
- TypeScript strict. No `any` in public APIs; prefer `unknown` and narrowing. ESM, named exports, no default exports in libraries. File names are `kebab-case.ts`.
- `@trpc-mcp/core` has zero runtime dependencies. `@trpc/server`, `zod`, `@modelcontextprotocol/server` and `ai` stay peer dependencies.
- Tools run only through `createCaller` (never call resolvers directly), and tRPC `_def` access stays in `packages/core/src/introspect.ts`.
- Never expose a procedure without `meta.mcp.expose === true`, never send stacks, raw errors or context to a client, and never log tool inputs or outputs unless an option turns it on.

## Tests

- Tests sit beside the source as `*.test.ts`; type tests are `*.test-d.ts` (`expectTypeOf`).
- Every new public function gets unit tests. Protocol behavior gets a contract test with an MCP SDK client.
- Changes to policy, errors, exposure or task ownership need negative tests (a hidden tool cannot be called, an error does not leak, a foreign task looks unknown). See `packages/*/src/security.test.ts`.
- Review JSON Schema snapshot diffs instead of updating them blindly.

## Docs

When behavior changes, update the matching files in the same pull request: [README.md](./README.md), [API.md](./API.md), [ARCHITECTURE.md](./ARCHITECTURE.md), [DATA.md](./DATA.md), and the docs site in `apps/docs/content/`.

## License

By contributing you agree that your contributions are licensed under the [MIT License](./LICENSE).
