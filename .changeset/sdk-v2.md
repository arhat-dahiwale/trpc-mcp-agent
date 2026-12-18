---
"@trpc-mcp/mcp": minor
"@trpc-mcp/core": patch
---

Move the MCP adapter from `@modelcontextprotocol/sdk` 1.x to `@modelcontextprotocol/server` 2.x (tested with 2.5.0 and 2.6.0).

- **Breaking (peer dependency):** `@trpc-mcp/mcp` now peer-depends on `@modelcontextprotocol/server` `^2.5.0` instead of `@modelcontextprotocol/sdk`. The `TrpcMcpServer.server` and `connect()` types come from the new package. Install `@modelcontextprotocol/server`, and `@modelcontextprotocol/client` for client-side tests.
- `createHttpHandler` and `serveStdio` now serve both protocol eras: the 2026-07-28 revision and 2025-era clients (via the SDK's `createMcpHandler` and `serveStdio`). Tool results and error results are unchanged.
- 2025-era clients over stateless HTTP still cannot cancel a running call server-side (same as SDK 1.x); 2026-07-28 clients and stdio can.
- `createMcpServer` alone still serves the 2025 era only, as a hand-connected SDK server does.
- core: doc comment fix for `meta.mcp.longRunning` (documentation only; no behaviour change).
