# Security policy

## Reporting a vulnerability

Please report security problems privately. Do not open a public issue, pull request or discussion for them.

- Contact: **[SECURITY CONTACT PLACEHOLDER: set a monitored address or enable GitHub private vulnerability reporting before the first release]**

Include what you can:

- the affected package (`@trpc-mcp/core`, `/mcp`, `/ai-sdk`, `/otel`, `/tasks-bullmq`) and version, or the commit;
- the transport (stdio, Streamable HTTP, AI SDK, durable tasks) and protocol revision;
- steps or code to reproduce, and what an attacker gains.

We will confirm receipt, keep you informed while we work on a fix, and credit you in the release notes unless you prefer otherwise. Response times: **[to be set by the maintainers]**.

## Supported versions

The packages are pre-1.0. Fixes go into the latest published minor version of each package only.

## Scope

In scope: the published `@trpc-mcp/*` packages in `packages/`.

The demo (`examples/backend`, `apps/playground`, `docker-compose.yml`) is for local demonstration. Its seeded users share a published password and its default auth secret is not secret; both are documented. Reports about the demo are still welcome.

## Security model

- Tools run through `createCaller`, so tRPC middleware is the authorization layer. The registry's `policy` only hides tools; hidden and unknown tools get the same `NOT_FOUND`.
- Errors that reach a client carry a mapped code and a safe message, never stacks, causes or context.
- `createHttpHandler` authenticates nothing itself: your `createContext` does (`auth: "custom"`), or you declare an open endpoint (`auth: "none"`).
- Durable tasks belong to the principal that created them; anyone else gets the same answer as for an unknown or expired task. Principals are plain JSON without credentials.

Known open findings are summarized under "Known limitations" in the [README](./README.md#known-limitations); the full review, with severities and mitigations, is [reports/run-2/SECURITY_REVIEW.md](./reports/run-2/SECURITY_REVIEW.md).
