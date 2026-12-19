import { createMcpHandler } from "@modelcontextprotocol/server";
import { resolveToolRegistry } from "@trpc-mcp/core";
import type { AnyRouter } from "@trpc/server";
import type { McpServerOptions } from "./types.js";
import { buildMcpServer } from "./server.js";

export type HttpHandlerOptions<TRouter extends AnyRouter, Ctx> = McpServerOptions<TRouter, Ctx> & {
  /**
   * The handler warns on creation when the context factory looks like it
   * ignores authentication (a source-code heuristic, not a guarantee).
   * Set to true to silence that warning.
   */
  suppressAuthWarning?: boolean;
};

function looksLikeItReadsAuth(fn: (...args: never[]) => unknown): boolean {
  try {
    const source = fn.toString();
    return /authorization|bearer|cookie|session|token|auth|api[-_]?key|x-api/i.test(source);
  } catch {
    return true; // opaque function: assume the author knows what they are doing
  }
}

/**
 * Create a fetch-style MCP endpoint over the Streamable HTTP transport.
 *
 * Serves both protocol eras from one endpoint through the SDK's
 * `createMcpHandler`: the 2026-07-28 revision (per-request `_meta` envelope,
 * no `initialize`) and 2025-era clients (`initialize` handshake) via the
 * SDK's stateless legacy fallback.
 *
 * Runs on Node 20+, Bun, Deno, Cloudflare Workers, Hono, Next.js Route
 * Handlers - anything that speaks Web Standard `Request`/`Response`.
 *
 * Stateless: every request gets a fresh server and builds its context from
 * that request (`createContext({ transport: "http", request })`). No session
 * state is kept; 2025-era clients may send `initialize` on every request.
 *
 * Security notes:
 * - Authentication is entirely in YOUR `createContext` (read the
 *   `Authorization` header from `info.request`). The handler warns on
 *   creation when the factory looks like it ignores auth.
 * - Errors never include stacks or internals (sanitized by the registry).
 */
export function createHttpHandler<TRouter extends AnyRouter, Ctx>(
  options: HttpHandlerOptions<TRouter, Ctx>,
): (req: Request) => Promise<Response> {
  if (
    options.suppressAuthWarning !== true &&
    looksLikeItReadsAuth(options.createContext as unknown as (...args: never[]) => unknown) ===
      false
  ) {
    // Diagnostics only; stderr-bound via console.warn. Never part of responses.
    console.warn(
      "[trpc-mcp] createHttpHandler: the provided createContext does not appear to read any authentication material (headers/tokens/cookies). MCP over HTTP without authentication exposes the exposed tools to anyone who can reach the endpoint.",
    );
  }

  // Built once: introspection and schema conversion do not run per request.
  const registry = resolveToolRegistry<TRouter, Ctx>(options);

  // One factory serves both eras; it runs once per HTTP request.
  const handler = createMcpHandler(async (rc) => {
    // `requestInfo` is the HTTP request being served. The fallback only
    // matters if the SDK ever builds an instance without one (for example a
    // discovery probe); an empty request yields an unauthenticated context.
    const request = rc.requestInfo ?? new Request("http://localhost/");
    const info = { transport: "http", request } as const;
    // With tasks, build the context first: the task principal must be known
    // synchronously when the SDK serves tasks/get, update and cancel.
    const context = options.tasks !== undefined ? await options.createContext(info) : undefined;
    return buildMcpServer(options, info, {
      registry,
      ...(context !== undefined ? { context } : {}),
    }).instance;
  });

  return async (request: Request): Promise<Response> => {
    // Stateless mode has no session for a GET SSE stream to attach to, and
    // DELETE has no session to terminate. The SDK transport would instead
    // open a never-completing SSE stream (GET) or return a misleading 200
    // (DELETE), so answer 405 here - explicitly allowed by the MCP spec for
    // servers that do not provide server-initiated streams.
    const method = request.method.toUpperCase();
    if (method === "GET" || method === "DELETE") {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Method Not Allowed: stateless HTTP server" },
          id: null,
        }),
        {
          status: 405,
          headers: {
            "content-type": "application/json",
            allow: "POST",
          },
        },
      );
    }
    try {
      return await handler.fetch(request);
    } catch {
      // Transport-level failure (bad JSON-RPC etc.). Never leak internals.
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        }),
        { status: 500, headers: { "content-type": "application/json" } },
      );
    }
  };
}
