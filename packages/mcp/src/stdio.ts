import { serveStdio as serveSdkStdio } from "@modelcontextprotocol/server/stdio";
import { resolveToolRegistry, type TransportInfo } from "@trpc-mcp/core";
import type { AnyRouter } from "@trpc/server";
import type { McpServerOptions } from "./types.js";
import { buildMcpServer, contextOrUndefined } from "./server.js";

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
  const registry = resolveToolRegistry<TRouter, Ctx>(options);
  const handle = serveSdkStdio(async () => {
    // With tasks, build the context first: the SDK reads the task principal
    // synchronously when it serves tasks/get, update and cancel.
    // A failed build is retried, and sanitized, by the request handlers.
    const context =
      options.tasks !== undefined ? await contextOrUndefined(options, info) : undefined;
    return buildMcpServer(options, info, {
      registry,
      ...(context !== undefined ? { context } : {}),
    }).instance;
  });

  const shutdown = (): void => {
    void handle.close().finally(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
