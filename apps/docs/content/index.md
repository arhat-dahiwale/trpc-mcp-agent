# trpc-mcp

**Expose your existing tRPC router to agents, with the same auth and middleware**: as an MCP server and as a Vercel AI SDK toolset.

- Write the API once with tRPC and Zod. Agents call the same procedures, through the same middleware, auth and validation.
- A procedure is invisible to agents until you set `meta.mcp.expose: true`.
- Experimental: slow procedures can run as **durable tasks** on the standard MCP Tasks extension. The client gets a task id, can disconnect, and polls later, even across restarts. Other libraries offer durable MCP tasks too; this project's are for tRPC procedures and run them through your middleware again.

![How a tool call flows](/diagrams/architecture.svg)

## Where to start

- [Quickstart](/quickstart): a working MCP server in 10 lines.
- [Concepts](/concepts): exposure, policy, errors, transports and protocol eras.
- [Durable tasks](/durable-tasks): long-running tools that survive disconnects and restarts.
- [Recipes](/recipes): HTTP auth, Hono, Next.js, Express, AI SDK chat, BullMQ, OpenTelemetry.
- [Observability](/observability): traces and dashboards.
- [API reference](/api) and [Architecture](/architecture), rendered from the repository docs.

## Packages

| Package | Purpose |
|---|---|
| `@trpc-mcp/core` | Introspection, Zod to JSON Schema, registry, policy, invocation, durable task contracts |
| `@trpc-mcp/mcp` | MCP server: stdio and Streamable HTTP, both protocol eras, Tasks extension |
| `@trpc-mcp/ai-sdk` | AI SDK `ToolSet` |
| `@trpc-mcp/otel` | OpenTelemetry spans per tool call |
| `@trpc-mcp/tasks-bullmq` | Restart-safe task store (Redis) and executor (BullMQ) |
