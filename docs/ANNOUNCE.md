# Draft announcement (not posted)

> Draft. A human must review, edit and post it (GitHub release, MCP and tRPC communities). Nothing was published or announced. Rewritten in run 6 so it leads with the tRPC adapter and does not present durable tasks as new; the competitors are described from their own READMEs, read on 2026-12-29.

## Title

trpc-mcp 0.1.0: expose your existing tRPC router to agents, with the same auth and middleware

## Short version (social)

trpc-mcp 0.1.0 exposes an existing tRPC router to Claude, Cursor or any MCP client, and to the Vercel AI SDK, without rewriting it. Every call goes through `createCaller`, so your middleware, auth and Zod validation apply to agents too. It also ships experimental durable tasks on the standard MCP Tasks extension, backed by Redis and BullMQ.

## Long version (GitHub release / forum post)

**trpc-mcp** exposes the tRPC router you already have to agents, with the same auth and middleware your users go through. It turns the router into:

- an **MCP server**, over stdio and Streamable HTTP, for 2025-era clients and the 2026-07-28 protocol revision;
- an **AI SDK `ToolSet`** for `generateText` and `streamText`.

What you get:

- **Opt-in exposure.** Nothing is visible to agents until a procedure sets `meta.mcp.expose: true`.
- **Your auth is the auth.** Every call goes through `createCaller`, so your tRPC middleware decides. A per-caller policy can also hide tools by role; a hidden tool and an unknown tool get the same answer.
- **Safe errors.** Developer-thrown `TRPCError` messages pass through; everything else becomes a generic error. No stacks or context leave the process.
- **Safe HTTP defaults.** `createHttpHandler` needs an explicit `auth` choice, and refuses requests whose `Host` or `Origin` is not allowed (loopback by default), as the MCP spec asks against DNS rebinding.
- **Typed tool names and tracing.** Wrap exposed procedures in `mcpProcedure` and `callTool` rejects unknown tool names at compile time; `@trpc-mcp/otel` adds one span per tool call.
- **Small.** `@trpc-mcp/core` has no runtime dependencies and is about 7 KB min+gzip (6.94 KB measured in run 6).

**Experimental: durable tasks.** Mark a procedure `meta.mcp.task: "optional"`. Clients that support the MCP Tasks extension (`io.modelcontextprotocol/tasks`) get a task id at once and poll `tasks/get`; other clients wait as before. With `@trpc-mcp/tasks-bullmq`, tasks live in Redis and run on BullMQ workers, and the worker runs your middleware again with the caller's stored identity. A hard kill of the server and the worker does not lose them. A task is never run twice: one whose worker dies mid-task ends `failed` ("Task interrupted") instead of retrying a mutation. These APIs follow the SDK's Tasks extension, which is experimental in `@modelcontextprotocol/server` 2.6.0, and may change in a minor release.

**How this differs from related projects.** Durable MCP tasks are not new, and tRPC-to-MCP adapters already exist:

- `trpc-to-mcp` turns chosen tRPC procedures into MCP tools and runs your middleware; it adds output transforms and any Standard JSON Schema validator, and its README describes no per-caller policy, error sanitization or tasks.
- `@upstash/mcp-toolkit` runs hand-registered tools as durable MCP tasks on Upstash Redis with QStash or Workflow, with a tool-based fallback for clients without the extension.
- `mcp-durable-tasks` implements the server side of the Tasks extension with task state in a write-ahead log or SQLite, leaving transport and auth to you.

trpc-mcp is for codebases whose API is a tRPC router: one router serves the app and its agents, with the same permission checks. The README's "How this differs" section has the details.

Packages: `@trpc-mcp/core`, `@trpc-mcp/mcp`, `@trpc-mcp/ai-sdk`, `@trpc-mcp/otel`, `@trpc-mcp/tasks-bullmq`, all at 0.1.0.

Try the demo: `docker compose up --build`, open http://localhost:3000, sign in as each of four roles, run a report as a durable task, and connect an MCP client to `/mcp`.

Status: pre-1.0. Before 1.0, any minor release may change the API.

## Where to post (human)

- GitHub release notes for 0.1.0 (there is no Changesets changelog for the first release; see the README's "First release: 0.1.0")
- MCP community (discussions / Discord)
- tRPC Discord / discussions
