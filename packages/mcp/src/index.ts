/**
 * @trpc-mcp/mcp
 *
 * Expose a tRPC router as an MCP server (stdio transport, plus a Streamable
 * HTTP handler in Phase 4). Every tool call runs through the tRPC caller, so
 * middleware, auth, and validation behave exactly as for human clients.
 */

export { createMcpServer } from "./server.js";
export { serveStdio } from "./stdio.js";
export { createHttpHandler } from "./http.js";
export type { McpServerIdentity, McpServerOptions, TrpcMcpServer } from "./types.js";
export type { HttpAuthMode, HttpHandlerOptions } from "./http.js";

export type { McpTasksOptions } from "./types.js";
export { DEFAULT_TASK_POLL_INTERVAL_MS, DEFAULT_TASK_TTL_MS } from "./tasks.js";
