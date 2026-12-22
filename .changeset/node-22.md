---
"@trpc-mcp/core": minor
"@trpc-mcp/mcp": minor
"@trpc-mcp/ai-sdk": minor
"@trpc-mcp/otel": minor
"@trpc-mcp/tasks-bullmq": minor
---

**Breaking:** `engines.node` is now `>=22` (was `>=20`). Node 20 reached end-of-life on 2026-04-30, and `ai` 7 already required Node 22. CI and `pnpm ci:linux` test Node 22 and 24.
