# @trpc-mcp/mcp

Serve a tRPC router as an MCP server: `serveStdio`, `createHttpHandler` (fetch-style Streamable HTTP), `createMcpServer`. Serves 2025-era and 2026-07-28 clients, and durable tasks through the MCP Tasks extension (experimental).

Peer: `@modelcontextprotocol/server` ~2.6.0 (2.6.x only while the SDK's Tasks extension is experimental).

## First release: 0.1.0

- `serveStdio`, `createHttpHandler` (fetch-style, stateless Streamable HTTP) and `createMcpServer`, for 2025-era and 2026-07-28 clients.
- `createHttpHandler` requires `auth: "custom"` (your `createContext` authenticates each request) or `auth: "none"` (a deliberately open endpoint).
- Progress notifications and cancellation.
- Experimental: durable tasks through the MCP Tasks extension (the `tasks` option). They follow the SDK's extension, which is experimental in 2.6.0, and may change in a minor release.

Docs: see the repository README and API.md.
