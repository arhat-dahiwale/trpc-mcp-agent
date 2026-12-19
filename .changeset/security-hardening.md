---
"@trpc-mcp/core": patch
"@trpc-mcp/mcp": patch
---

Security fixes from the run-2 review (reports/run-2/SECURITY_REVIEW.md):

- mcp: an error thrown by `createContext` no longer reaches the client verbatim. `tools/call` answers with a sanitized tool error (an intentional `TRPCError` keeps its code and message; anything else is `INTERNAL` "The request context could not be built."), `tools/list` with a generic JSON-RPC error, and a failed build is retried on the next request of the connection.
- mcp: task store failures answer `-32603` "Task store unavailable." and a failed task creation returns `{ code: "INTERNAL", message: "Task could not be created." }`, instead of the store's own error message. An identity that cannot be normalized owns no tasks (`-32602`).
- core: `MAX_PRINCIPAL_SIZE` counts UTF-8 bytes instead of UTF-16 code units.
- core: `InMemoryTaskStore` deletes expired records (inputs and results) on `create`, not only when they are read.
