---
"@trpc-mcp/core": minor
"@trpc-mcp/mcp": minor
"@trpc-mcp/ai-sdk": minor
---

Durable tasks over the MCP Tasks extension (`io.modelcontextprotocol/tasks`, spec 2026-07-28).

- core: `meta.mcp.task: "optional" | "required"`, `TaskStore`/`TaskExecutor`/`TaskPrincipal` contracts, `InMemoryTaskStore`, `InProcessTaskExecutor` (both not restart-safe), `createTaskRunner` (claims once, rebuilds context via `createTaskContext`, re-runs policy and middleware, D5 cancellation), `startTaskReconciler` (re-submits never-claimed tasks, settles expired leases `failed` "Task interrupted"), `registry.resolve(name, ctx)`, `CallOptions.awaitProcedure`, `normalizePrincipal`, `principalKey`.
- mcp: `tasks` option on `createMcpServer`/`createHttpHandler`/`serveStdio`, served through the SDK `TasksExtension`. Peer dependency raised to `@modelcontextprotocol/server ^2.6.0` (first release with `ext/tasks`).
- ai-sdk: tools with `task: "required"` are not offered; `"optional"` ones run as normal calls.
- Tool errors are stored as `completed` + `isError`; `failed` is infrastructure only. Without the `tasks` option nothing changes.
