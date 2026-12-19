---
"@trpc-mcp/core": minor
"@trpc-mcp/mcp": patch
"@trpc-mcp/ai-sdk": patch
"@trpc-mcp/otel": patch
---

**Breaking (types):** `ToolCallResult` is now a discriminated union on `ok` (API review finding 2): `ToolCallSuccess` (`{ ok: true; data; durationMs }`) or `ToolCallFailure` (`{ ok: false; error: ToolCallError; durationMs }`). Narrow with `if (result.ok)` before reading `data` or `error`; the other branch's field is typed `never`, so `result.error?.code` still compiles. New exported types: `ToolCallSuccess`, `ToolCallFailure`, `ToolCallError`. Adapters no longer fall back to a made-up `INTERNAL` error when `error` is missing, because it can no longer be missing.
