# Draft announcement (not posted)

> Draft written during the unattended run. A human must review, edit and post it (GitHub release, MCP and tRPC communities). Nothing was published or announced.

## Title

trpc-mcp: your tRPC router as an MCP server and AI SDK toolset, with durable tasks

## Short version (social)

Expose an existing tRPC router to Claude, Cursor or any MCP client, and to the Vercel AI SDK, without rewriting it. Your middleware, auth and Zod validation run unchanged. New: durable tasks on the official MCP Tasks extension, so an agent can start a slow job, disconnect, and fetch the result later, even after a restart.

## Long version (GitHub release / forum post)

**trpc-mcp** turns a tRPC router into:

- an **MCP server** (stdio and Streamable HTTP, serving both 2025-era clients and the 2026-07-28 protocol revision), and
- an **AI SDK `ToolSet`** for `generateText` / `streamText`.

What it does differently:

- **Opt-in exposure.** Nothing is visible to agents until a procedure sets `meta.mcp.expose: true`.
- **Your auth is the auth.** Every call goes through `createCaller`, so tRPC middleware decides. A per-caller policy hides tools by role; hidden and unknown tools look the same.
- **Safe errors.** Developer-thrown `TRPCError` messages pass through; everything else becomes a generic error. No stacks or context leave the process.
- **Durable tasks.** Mark a procedure `meta.mcp.task: "optional"`. Clients that support the MCP Tasks extension (`io.modelcontextprotocol/tasks`) get a task id at once and poll `tasks/get`; others wait as before. With `@trpc-mcp/tasks-bullmq`, tasks live in Redis and run on BullMQ workers: a hard kill of the server and the worker does not lose them. A task is never run twice, and a worker that dies mid-task leaves the task `failed` ("Task interrupted") instead of silently retrying a mutation.
- **Tracing.** `@trpc-mcp/otel` adds one span per tool call; the demo turns spans into Prometheus metrics and a Grafana dashboard.
- **Small.** `@trpc-mcp/core` has no runtime dependencies and is about 6 KB min+gzip.

Packages: `@trpc-mcp/core`, `@trpc-mcp/mcp`, `@trpc-mcp/ai-sdk`, `@trpc-mcp/otel`, `@trpc-mcp/tasks-bullmq`.

Try the demo: `docker compose up --build`, open http://localhost:3000, sign in as each of four roles, run a durable report task, and connect an MCP client to `/mcp`.

Status: pre-1.0. The durable task APIs are experimental, because the SDK's Tasks extension support (`@modelcontextprotocol/server` 2.6.0) is experimental too.

## Where to post (human)

- GitHub release notes (from the Changesets changelog)
- MCP community (discussions / Discord)
- tRPC Discord / discussions
