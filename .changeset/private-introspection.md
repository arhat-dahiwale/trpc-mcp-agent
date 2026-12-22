---
"@trpc-mcp/core": minor
---

**Breaking:** `introspectRouter` and `IntrospectedProcedure` are no longer exported (API review finding 4). They read tRPC internals (`_def`); keeping them public would make every tRPC internals change a breaking change here. Use `registry.definitions()` for tool metadata.
