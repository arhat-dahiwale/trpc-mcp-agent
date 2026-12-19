---
"@trpc-mcp/core": minor
"@trpc-mcp/mcp": minor
"@trpc-mcp/ai-sdk": minor
---

Adapters accept a prebuilt registry (API review finding 1).

- core: new `ToolSource<TRouter, Ctx>` (registry options, or `{ registry, createContext }`) and `resolveToolRegistry(source)`.
- mcp: `createMcpServer`, `createHttpHandler` and `serveStdio` take `registry?: ToolRegistry`; with it, router and registry options cannot be passed (type error). `McpServerOptions` and `HttpHandlerOptions` are now type aliases instead of interfaces. `createHttpHandler` and `serveStdio` build the registry once instead of once per request.
- ai-sdk: `toAiSdkTools` takes `registry?: ToolRegistry`. `AiSdkToolsOptions` is now a type alias.
- A registry wrapped with `withTracing` now traces MCP and AI SDK calls too.
