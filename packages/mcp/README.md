# @trpc-mcp/mcp

Expose your existing tRPC router to MCP clients, with the same auth and middleware: `serveStdio`, `createHttpHandler` (fetch-style Streamable HTTP) and `createMcpServer`, for 2025-era and 2026-07-28 clients. Every tool call goes through `createCaller`, so your tRPC middleware decides who may do what.

Experimental: durable tasks on the standard MCP Tasks extension (the `tasks` option). Durable MCP tasks are not new; see [how this project differs](https://github.com/arhat-dahiwale/trpc-mcp-agent#how-this-differs).

Peer: `@modelcontextprotocol/server` ~2.6.0 (2.6.x only while the SDK's Tasks extension is experimental).

## First release: 0.1.0

- `serveStdio`, `createHttpHandler` (fetch-style, stateless Streamable HTTP) and `createMcpServer`, for 2025-era and 2026-07-28 clients.
- `createHttpHandler` requires `auth: "custom"` (your `createContext` authenticates each request) or `auth: "none"` (a deliberately open endpoint).
- `createHttpHandler` answers HTTP 403 when the `Host` header, or a browser's `Origin`, names a host outside `allowedHosts` or `allowedOrigins`. Both default to loopback (`localhost`, `127.0.0.1`, `[::1]`), which protects a local server against DNS rebinding, as the MCP spec requires. List your public names when you deploy, or pass `"any"` to turn a check off.
- Progress notifications and cancellation.
- Experimental: durable tasks through the MCP Tasks extension (the `tasks` option). They follow the SDK's extension, which is experimental in 2.6.0, and may change in a minor release.

Docs: see the repository README and API.md.
