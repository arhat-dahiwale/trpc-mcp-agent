# @trpc-mcp/core

Turn a tRPC router into a tool registry: opt-in exposure (`meta.mcp.expose`), Zod v3/v4 to JSON Schema, per-caller policy, invocation through `createCaller`, sanitized errors, typed tool names, and durable task contracts (`TaskStore`, `TaskExecutor`, `createTaskRunner`; experimental).

Zero runtime dependencies. Peers: `@trpc/server` 11, `zod` 3.25+ or 4.

## First release: 0.1.0

- `createToolRegistry`: tools from the procedures with `meta.mcp.expose: true`, include and exclude globs, tool name checks, JSON Schemas for inputs and outputs from Zod 3 or 4, a `policy` hook on every `list`, `resolve` and `call`, and sanitized errors. Calls go through `createCaller`, with progress, cancellation and timeouts in `ctx.mcp`.
- Typed tool names: `mcpProcedure`, `ExposedToolNames` and `callTool`.
- Experimental: the durable task contracts and their in-memory versions (`meta.mcp.task`, `TaskStore`, `TaskExecutor`, `InMemoryTaskStore`, `InProcessTaskExecutor`, `createTaskRunner`, `startTaskReconciler` and the per-caller task quota). They follow the MCP SDK's experimental Tasks extension and may change in a minor release.

Docs: see the repository README and API.md.
