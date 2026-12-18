import { serveStdio as serveSdkStdio } from "@modelcontextprotocol/server/stdio";
import type { TransportInfo } from "@trpc-mcp/core";
import type { AnyRouter } from "@trpc/server";
import type { McpServerOptions } from "./types.js";
import { buildMcpServer } from "./server.js";

/**
 * Serve the router as an MCP server over stdio.
 *
 * Uses the SDK's `serveStdio`, which selects the protocol era from the
 * connection's opening exchange: the 2026-07-28 revision (per-request
 * envelope) or the 2025 `initialize` handshake. One server instance, and so
 * one context, is pinned to the connection. A 2025-era opening is served
 * exactly as before.
 *
 * Resolves once the server is listening; the process stays alive until the
 * client disconnects or the process receives SIGINT/SIGTERM. Nothing is ever
 * written to stdout (the protocol channel); diagnostics belong on stderr.
 */
export async function serveStdio<TRouter extends AnyRouter, Ctx>(
  options: McpServerOptions<TRouter, Ctx>,
): Promise<void> {
  const info: TransportInfo = { transport: "stdio", env: process.env };
  const handle = serveSdkStdio(async () => {
    const prebuilt =
      options.tasks !== undefined ? { context: await options.createContext(info) } : undefined;
    return buildMcpServer(options, info, prebuilt).instance;
  });

  const shutdown = (): void => {
    void handle.close().finally(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
