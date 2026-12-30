# trpc-agent

[![CI](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/arhat-dahiwale/trpc-mcp-agent/actions/workflows/ci.yml)

**Expose your existing tRPC router to agents, with the same auth and middleware.** Claude, Cursor or any other MCP client, and the Vercel AI SDK, call your procedures through `createCaller`, so the middleware, auth and Zod validation your users go through apply to agents too. A procedure stays invisible to agents until you mark it.

Also included, and **experimental**: durable tasks on the standard MCP Tasks extension (`io.modelcontextprotocol/tasks`), with a Redis task store and BullMQ workers, for procedures that outlive a client's patience.

> Status: pre-alpha. See [PHASES.md](./PHASES.md) for the roadmap.

## Why

- Hand-writing MCP tool definitions duplicates schemas you already have in Zod.
- Agents calling your API must go through the same auth and permission checks as your users.
- A slow procedure outlives many MCP clients' timeouts, often about 60 seconds. Progress, cancellation and timeouts help while the client waits. A client with the Tasks extension can instead take a task id, disconnect and come back for the result.

## How this differs

Other projects overlap with this one, and durable MCP tasks are not new. Here is what each one does, from its README (read on 2026-12-29), and where this project differs:

- **[`trpc-to-mcp`](https://github.com/iboughtbed/trpc-to-mcp)** (2.1.0) also turns the tRPC procedures you choose into MCP tools on MCP SDK v2 and runs your middleware on every call, over stdio or HTTP and through Vercel's `mcp-handler`. It can transform results into MCP content (text, images, audio) and accepts any Standard JSON Schema validator. Its README describes no per-caller tool policy, no error sanitization and no tasks. This project has those, plus an AI SDK adapter, typed tool names and tracing, but takes Zod schemas only (or your own `convertSchema`) and returns results as JSON text and structured content.
- **[`@upstash/mcp-toolkit`](https://github.com/upstash/agentkit/tree/main/packages/mcp-toolkit)** (0.3.1) runs long tools as MCP tasks on the official SDK, in memory or durably on Upstash Redis with QStash or Workflow. Clients without the Tasks extension get a task id and `task_status` and `task_cancel` tools, and a task can ask the user a question. You register each tool by hand, and QStash runs a task again when its handler throws. Here, tools come from your router, tasks live in your own Redis and run on BullMQ workers, and a task never runs twice. Clients without the extension wait for the result (`task: "optional"`) or are refused (`"required"`), and a task cannot ask the user anything.
- **[`mcp-durable-tasks`](https://github.com/AndresSaa/mcp-durable-tasks)** (0.6.1) implements the server side of the Tasks extension, with task state in a write-ahead log or `node:sqlite`, so `tasks/get` still answers after a restart. It handles `tasks/update` input requests and ships a conformance kit for custom stores. The work runs in the process that started it, and transport and auth are yours to add. Here, the adapter brings the transport and runs your tRPC middleware as the auth, and the work runs on BullMQ workers in other processes under a lease: a task whose worker dies settles `failed` ("Task interrupted") and is never run twice.

In short: pick this project when your API is a tRPC router and agents should go through the same permission checks as your users.

## Quickstart

```bash
pnpm add @trpc-mcp/core @trpc-mcp/mcp @modelcontextprotocol/server @trpc/server zod
pnpm add -D tsx
```

Requires Node 22 or later. The snippets are ES modules (top-level `await`): set `"type": "module"` in your `package.json`.

```ts
// router.ts
import { initTRPC } from "@trpc/server";
import { z } from "zod";
import type { McpMeta } from "@trpc-mcp/core";

const t = initTRPC.context<{ userId: string | null }>().meta<McpMeta>().create();

export const appRouter = t.router({
  searchNotes: t.procedure
    .meta({ mcp: { expose: true, description: "Search notes by keyword" } })
    .input(z.object({ query: z.string().min(1) }))
    .query(({ input }) => [{ id: "1", title: `Result for ${input.query}` }]),
});
```

```ts
// mcp-server.ts
import { serveStdio } from "@trpc-mcp/mcp";
import { appRouter } from "./router";

await serveStdio({
  router: appRouter,
  name: "my-app",
  version: "1.0.0",
  createContext: async () => ({ userId: process.env.USER_ID ?? null }),
});
```

Test it with the MCP Inspector:

```bash
npx @modelcontextprotocol/inspector tsx mcp-server.ts
```

This exact quickstart is kept compiling and tested in
[`examples/quickstart`](./examples/quickstart), so the docs never drift.

### Typed tool names (optional)

tRPC v11 does not keep `.meta()` literals in router types, so wrap exposed
procedures with `mcpProcedure()` (identity at runtime, brand at compile time)
to get typo-proof tool names and inferred inputs:

```ts
import { mcpProcedure, callTool } from "@trpc-mcp/core";

const appRouter = t.router({
  searchNotes: mcpProcedure(
    t.procedure
      .meta({ mcp: { expose: true, description: "Search notes by keyword" } })
      .input(z.object({ query: z.string().min(1) }))
      .query(/* ... */),
  ),
});

// `callTool` rejects unknown/hidden names and wrong inputs at compile time:
const result = await callTool(registry, "searchNotes", { query: "pricing" }, ctx);
```

### HTTP (fetch-style)

```ts
import { createHttpHandler } from "@trpc-mcp/mcp";

const handler = createHttpHandler({
  router: appRouter,
  name: "my-app",
  version: "1.0.0",
  // Required: "custom" = createContext below authenticates; "none" = deliberately open.
  auth: "custom",
  createContext: async (info) => {
    if (info.transport !== "http") return { userId: null };
    // info.request is the Web Standard Request being served.
    const token = info.request.headers.get("authorization") ?? "";
    return { userId: token === "Bearer ok" ? "u1" : null };
  },
});
// Works with Hono, Next.js Route Handlers, Express (via adapter), Bun, Deno...
```

By default the handler only answers requests whose `Host` header names a loopback host (`localhost`, `127.0.0.1` or `[::1]`), and whose `Origin`, when a browser sends one, does too. Anything else gets HTTP 403. This is the MCP spec's defence against DNS rebinding, where a web page reaches a server on your machine through a domain that resolves to it. When you deploy, list the names clients use: `allowedHosts: ["mcp.example.com"]`, plus `allowedOrigins: ["app.example.com"]` for web pages that call the endpoint from a browser. A list replaces the loopback default. `"any"` turns a check off, for example behind a proxy that already checks `Host`.

### Vercel AI SDK

```bash
pnpm add @trpc-mcp/ai-sdk ai
```

```ts
import { toAiSdkTools } from "@trpc-mcp/ai-sdk";
import { streamText } from "ai";

// Build the toolset per request: every call runs as the context it was built with.
const tools = await toAiSdkTools({ router: appRouter, createContext: () => ({ userId }) });
const result = streamText({ model, tools, prompt: "Find my notes about pricing" });
```

Never share one toolset across users. To build the context on every tool call instead (for example, to re-check a session), pass `createCallContext`; the tool list still comes from the toolset's context.

## Durable tasks

Mark a slow procedure as a task. Clients that support the MCP Tasks extension (`io.modelcontextprotocol/tasks`, spec 2026-07-28) get a task id at once, can disconnect, and poll later, even after a restart. Other clients still wait for the result.

Experimental: the durable-task APIs (and all of `@trpc-mcp/tasks-bullmq`) follow the MCP SDK's Tasks extension, which is experimental in SDK 2.6.0, and may change in a minor release.

```ts
generate: t.procedure
  .meta({ mcp: { expose: true, description: "Generate a report", task: "optional" } })
  .input(z.object({ from: z.string(), to: z.string() }))
  .mutation(async ({ input, ctx }) => { /* ctx.mcp.progress(...) */ }),
```

```bash
pnpm add @trpc-mcp/tasks-bullmq bullmq ioredis
```

```ts
import IORedis from "ioredis";
import { RedisTaskStore, BullMqTaskExecutor } from "@trpc-mcp/tasks-bullmq";
import { createTaskRunner, createToolRegistry, startTaskReconciler } from "@trpc-mcp/core";
import { createHttpHandler } from "@trpc-mcp/mcp";

// BullMQ workers need maxRetriesPerRequest: null on the connection.
const redis = new IORedis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });
const store = new RedisTaskStore({ redis });
const executor = new BullMqTaskExecutor({ connection: redis });

// MCP server: store the task with the caller's identity (never a token).
createHttpHandler({ router, name, version, createContext, auth: "custom",
  tasks: { store, executor, principal: (ctx) => (ctx.user ? { id: ctx.user.id } : undefined) } });
startTaskReconciler({ store, executor });

// Worker: rebuild a context from that identity; middleware runs again. Give the worker's
// registry the same options as the server's (policy included) so policy runs again too.
await executor.start(createTaskRunner({ store, registry: createToolRegistry({ router, createContext }),
  createTaskContext: (principal) => loadUserContext(principal.id) }));
```

- `task: "required"` refuses clients without the extension (`-32021`) instead of holding a request open.
- A task belongs to the caller who created it; anyone else gets the same answer as for an unknown id.
- A caller may own at most 10 working tasks at a time (`maxActiveTasksPerPrincipal` on the store); the next call gets a `TOO_MANY_REQUESTS` tool error and nothing is stored.
- Tool errors are results (`completed` + `isError`); a worker that dies mid-task leaves the task `failed` ("Task interrupted") and it is never re-run.
- `InMemoryTaskStore` and `InProcessTaskExecutor` from core work for tests and local use (not restart-safe).
- See [`examples/bullmq-jobs`](./examples/bullmq-jobs) and DURABLE_TASKS.md.

## Demo

```bash
docker compose up --build                          # http://localhost:3000
docker compose --profile observability up --build  # + Grafana on http://localhost:3300
```

Sign in as one of four demo roles (owner, admin, member, viewer) and watch the visible tools change. Run `reports_generate` as a durable task, chat with the tools, and connect any MCP client to `http://localhost:3000/mcp` with the session token from the MCP tab. Demo data only: the seeded users share a published password.

The chat uses a scripted model by default (no key, no network). Set `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` in your shell before `docker compose up` to chat with a real model instead (`CHAT_MODEL` picks the model id). Keep that stack local: anyone who can sign in, and the demo password is published, spends your key.

![Architecture](./apps/docs/public/diagrams/architecture.svg)

## Packages

| Package | Purpose |
|---|---|
| `@trpc-mcp/core` | Router introspection, Zod to JSON Schema, tool registry, policy filtering, invocation |
| `@trpc-mcp/mcp` | MCP server adapter (stdio + Streamable HTTP) |
| `@trpc-mcp/ai-sdk` | Vercel AI SDK `tool()` adapter |
| `@trpc-mcp/otel` | OpenTelemetry spans for tool calls (API only) |
| `@trpc-mcp/tasks-bullmq` | Restart-safe durable tasks: Redis task store + BullMQ executor |

## First release: 0.1.0

The five packages are released together, all at 0.1.0. This section is the release note for 0.1.0; the changelogs start with the next release.

- `@trpc-mcp/core`: the tool registry. Only procedures with `meta.mcp.expose: true` become tools. Inputs and outputs get JSON Schemas from Zod 3 or 4, a `policy` hook runs on every list and call, and errors are sanitized. Calls go through `createCaller`, with progress, cancellation and timeouts. `mcpProcedure` and `callTool` give typed tool names.
- `@trpc-mcp/mcp`: MCP servers over stdio (`serveStdio`) and stateless Streamable HTTP (`createHttpHandler`), for 2025-era and 2026-07-28 clients. The HTTP handler checks `Host` and `Origin` against DNS rebinding (loopback by default).
- `@trpc-mcp/ai-sdk`: `toAiSdkTools`, the same tools as an AI SDK 7 `ToolSet`.
- `@trpc-mcp/otel`: `withTracing`, one OpenTelemetry span per tool call.
- `@trpc-mcp/tasks-bullmq`: a Redis task store and a BullMQ executor, so durable tasks survive restarts.

**Durable tasks are experimental.** That covers `meta.mcp.task`, the task types, stores, executors, runner and reconciler in `@trpc-mcp/core`, the `tasks` option of `@trpc-mcp/mcp`, and all of `@trpc-mcp/tasks-bullmq`. They follow the MCP SDK's Tasks extension, which is experimental in SDK 2.6.0, and may change in a minor release. Before 1.0, any minor release may include breaking changes.

## Key design choices

1. **Calls go through `createCaller`.** Your tRPC middleware, auth, and validation are the only permission system.
2. **Opt-in exposure.** A procedure is invisible to agents unless `meta.mcp.expose === true`. Mutations are never exposed implicitly.
3. **Zero runtime deps in core.** tRPC, Zod, MCP SDK, and `ai` are peer dependencies.
4. **BYO observability.** We depend on `@opentelemetry/api` only.

## Known limitations

Open findings from the [security review](./reports/run-2/SECURITY_REVIEW.md) (S-numbers) and the [run-5 code review](./reports/run-5/CODE_REVIEW.md) (N-numbers; run 6 fixed the rest, see [its report](./reports/run-6/OVERNIGHT.md)), and other limits:

- **No global task cap (S6, remainder).** The quota bounds working tasks per caller, so the total still grows with the number of callers, and `RedisTaskStore.reconcile` visits every working task once per pass (in short batches). If callers are untrusted, rate-limit task tools in middleware: a `TRPCError` with code `TOO_MANY_REQUESTS` reaches the agent as a retryable error.
- **Timing (S12).** A tool hidden by policy answers `NOT_FOUND` after the policy has run, an unknown tool at once; a foreign task id costs one Redis read more than an unknown one. This leaks existence through timing only; task ids are random UUIDs.
- **Request size.** HTTP request bodies are capped at the MCP SDK's default of 4 MiB; `createHttpHandler` does not expose the SDK's `maxRequestBodySize`. Set a lower limit at your proxy.
- **Stateless HTTP.** There are no sessions: `GET` and `DELETE` answer 405, there are no server-initiated streams, and a 2025-era client's `notifications/cancelled` does not reach a running call (2026-07-28 clients cancel by closing the request).
- **Redis.** `RedisTaskStore` needs a single Redis instance with persistence (AOF or RDB). Redis Cluster is not supported: the scripts touch keys they do not declare.
- **Durable tasks are experimental**, like the SDK's Tasks extension they build on. There is no `input_required`, progress reaches the client only as `statusMessage`, and results are kept for the store's `retentionMs` even past `tasks.ttlMs`.
- **No task handle without the extension.** A client that does not declare the Tasks extension gets no task id and no status tools: a `task: "optional"` tool makes it wait, and a `"required"` one refuses it with `-32021`.
- **Task inputs and results are not checked up front (N13).** A task's arguments are stored when it is created and validated by the procedure's parser only when a worker runs it, so invalid input completes as a `BAD_REQUEST` tool error and takes store space until then, within the SDK's 4 MiB body cap and the per-caller quota. Neither store caps the size of a result.
- **A hung procedure keeps its worker slot (N15).** The worker waits for the procedure to settle, so that a mutation's real outcome is recorded. A procedure that never settles keeps its slot after its task has expired.
- **Host and Origin allowlists are exact.** `allowedHosts` and `allowedOrigins` take hostnames without wildcards. List each name, or pass `"any"` behind a proxy or platform that already checks `Host`.
- **AI SDK tool list.** `toAiSdkTools` lists the tools visible to the context it was built with, even when `createCallContext` builds a context for each call.
- **Demo only.** The live call log shows every member of an organization the tool names of all its calls, including tools their own role cannot see (S13). The demo apps and `examples/http-next` use Next.js 16.5.3 (S15 fixed); the published packages do not depend on Next. The demo's sign-in rate limit counts per address, and the playground server takes the address from its own connection, so behind another reverse proxy all clients would share that proxy's limit. The seeded users share a published password.

## Repo layout

```
packages/   published libraries (core, mcp, ai-sdk, otel, tasks-bullmq) and test-utils
apps/       landing page, playground (Next.js demo UI), docs site, and theme/ (their shared
            design tokens and fonts)
examples/   runnable examples: quickstart, stdio-demo, http-hono, http-express,
            http-next, bullmq-jobs, backend (Express + Drizzle + Better Auth demo)
```

## Development

```bash
pnpm install
pnpm test         # vitest (unit + type tests)
pnpm build        # tsup for all packages
pnpm check:publish # publint + attw
pnpm changeset    # record a release note
pnpm dev          # demo backend + playground (needs Postgres and Redis, see examples/backend)
pnpm dev:site     # landing page on http://localhost:3000 + docs site on http://localhost:3002
pnpm test:e2e     # Playwright against a running demo stack
pnpm ci:linux     # typecheck, lint, test, build, check:publish in node:22, node:24 and node:26 containers (Docker)
pnpm smoke:tarballs # pack the 5 packages, install them in a clean temp project, run this README (needs Redis)
```

Requirements: Node 22 or later (CI tests 22, 24 and 26; vitest 5 needs 22.12 or later), pnpm 12 (see `packageManager`), Docker (only for the Redis and Postgres tests and `pnpm ci:linux`). Redis and Postgres tests read `REDIS_URL` and `DATABASE_URL` (defaults `redis://127.0.0.1:6399` and the demo Postgres on port 5439) and are reported as skipped when the service is unreachable.

The landing page (`apps/landing`) and the docs site (`apps/docs`) link to each other through two build-time variables:

| Variable | Read by | Development default | Production build without it |
|---|---|---|---|
| `NEXT_PUBLIC_DOCS_URL` | landing page: every docs link | `http://localhost:3002` | the Markdown on GitHub |
| `NEXT_PUBLIC_SITE_URL` | docs site: the header link back to the landing page | `http://localhost:3000` | the GitHub repository |

Next.js inlines them when it builds, so set them before `pnpm build` (for example `NEXT_PUBLIC_DOCS_URL=https://docs.example.com`) to link two hosted sites. `pnpm dev:site` and the playground's `pnpm dev` both use port 3000, so run one at a time.

## Docs

- [PRD.md](./PRD.md) product requirements
- [ARCHITECTURE.md](./ARCHITECTURE.md) how it works
- [API.md](./API.md) public API and playground endpoints
- [DATA.md](./DATA.md) types and database schema
- [PHASES.md](./PHASES.md) roadmap
- [AGENTS.md](./AGENTS.md) rules for AI coding agents
- [LOGS.md](./LOGS.md) agent session log

## Contributing and security

- [CONTRIBUTING.md](./CONTRIBUTING.md): setup, checks and conventions. Please follow the [Code of Conduct](./CODE_OF_CONDUCT.md).
- [SECURITY.md](./SECURITY.md): report vulnerabilities privately, never in a public issue.
- [SUPPORT.md](./SUPPORT.md): where to ask questions and report bugs.

## License

[MIT](./LICENSE)