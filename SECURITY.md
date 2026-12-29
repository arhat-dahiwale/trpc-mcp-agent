# Security policy

## Supported versions

The packages are pre-1.0. Security fixes go into the latest published 0.x minor of each package only. Upgrade to that minor to get a fix; older minors are not patched.

| Version | Supported |
|---|---|
| latest 0.x minor | yes |
| older 0.x minors | no |

## Reporting a vulnerability

Report security problems privately. Do not open a public issue, pull request or discussion with details.

Use GitHub's private vulnerability reporting: [report a vulnerability](https://github.com/arhat-dahiwale/trpc-mcp-agent/security/advisories/new). Only you and the maintainers can see the report.

If that form is unavailable, open a public issue titled **"Security contact request"** with no details about the problem. The maintainer will reply there with a private channel to send the report to.

## What to include

- The affected package (`@trpc-mcp/core`, `/mcp`, `/ai-sdk`, `/otel`, `/tasks-bullmq`) and version, or the commit.
- The transport (stdio, Streamable HTTP, AI SDK, durable tasks) and the MCP protocol revision.
- Steps or code to reproduce, and what an attacker gains.
- Whether the problem is already public, and whether you want to be credited.

## What to expect

This is a small project maintained on a best-effort basis, so there is no guaranteed response time. The maintainer aims to acknowledge a report within a few days, keep you informed while a fix is prepared, and publish a GitHub security advisory with the fixed versions. Reporters are credited in the advisory and the release notes unless they prefer otherwise. Please give the maintainer a reasonable time to release a fix before you disclose the problem publicly.

## Scope

In scope: the published `@trpc-mcp/*` packages in `packages/`.

Out of scope: the demo app (`examples/backend`, `apps/playground`, `docker-compose.yml`) and the other apps and examples in this repository. They exist for local demonstration: the demo's seeded users share a published password and its default auth secret is not secret, both by design and documented. A problem in the demo that also affects the packages is in scope.

Durable tasks (`meta.mcp.task`, the task stores and executors in core, and all of `@trpc-mcp/tasks-bullmq`) are experimental, like the MCP SDK's Tasks extension they build on. They are in scope, but their APIs may change in a minor release, and a fix may come as such a change.

## Security model

- Tools run through `createCaller`, so tRPC middleware is the authorization layer. The registry's `policy` only hides tools; hidden and unknown tools get the same `NOT_FOUND`.
- Errors that reach a client carry a mapped code and a safe message, never stacks, causes or context.
- `createHttpHandler` authenticates nothing itself: your `createContext` does (`auth: "custom"`), or you declare an open endpoint (`auth: "none"`).
- `createHttpHandler` refuses, with HTTP 403, requests whose `Host` or `Origin` names a host outside `allowedHosts` or `allowedOrigins` (loopback by default), against DNS rebinding.
- Durable tasks belong to the principal that created them; anyone else gets the same answer as for an unknown or expired task. Principals are plain JSON without credentials.

Known open findings are summarized under "Known limitations" in the [README](./README.md#known-limitations); the full review, with severities and mitigations, is [reports/run-2/SECURITY_REVIEW.md](./reports/run-2/SECURITY_REVIEW.md).
