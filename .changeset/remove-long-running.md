---
"@trpc-mcp/core": minor
---

**Breaking:** removed `meta.mcp.longRunning` and `ToolDefinition.longRunning` (API review finding 3). Nothing read them: progress and the abort signal are injected into every call. Delete the flag from your `.meta()`; use `meta.mcp.task` for work that should outlive the request.
