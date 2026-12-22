---
"@trpc-mcp/core": patch
"@trpc-mcp/mcp": patch
"@trpc-mcp/tasks-bullmq": patch
---

Durable-task exports are tagged `@experimental` in their TSDoc (no code change): `meta.mcp.task`, `ToolTaskMode`, `ToolDefinition.task`, `CallOptions.awaitProcedure`, the task types, stores, executors, runner and reconciler in core, `McpServerIdentity.tasks`, `McpTasksOptions` and the task defaults in mcp, and all of `@trpc-mcp/tasks-bullmq`. They follow the MCP SDK's Tasks extension, which is experimental in 2.6.0, and may change in a minor release.
