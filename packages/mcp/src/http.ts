import { createMcpHandler } from "@modelcontextprotocol/server";
import { resolveToolRegistry } from "@trpc-mcp/core";
import type { AnyRouter } from "@trpc/server";
import type { McpServerOptions } from "./types.js";
import { buildMcpServer, contextOrUndefined } from "./server.js";

/**
 * How an HTTP endpoint authenticates callers.
 *
 * - `"custom"`: your `createContext` authenticates every request (reads the
 *   `Authorization` header, a cookie or a session from `info.request`), and
 *   your tRPC middleware rejects callers it does not accept.
 * - `"none"`: the endpoint is deliberately open. Anyone who can reach it can
 *   call every exposed tool that your middleware allows for an anonymous
 *   context. Use it for local development or tools that are safe to publish.
 */
export type HttpAuthMode = "custom" | "none";

export type HttpHandlerOptions<TRouter extends AnyRouter, Ctx> = McpServerOptions<TRouter, Ctx> & {
  /**
   * Required: how this endpoint authenticates callers (see {@link HttpAuthMode}).
   * The handler does not authenticate anything itself; the option makes an
   * open endpoint an explicit choice in code instead of an accident.
   */
  auth: HttpAuthMode;
};

function isAuthMode(value: unknown): value is HttpAuthMode {
  return value === "custom" || value === "none";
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
 *   `Authorization` header from `info.request`). `auth` is required so that
 *   an unauthenticated endpoint (`auth: "none"`) is always a visible choice.
 * - Errors never include stacks or internals (sanitized by the registry).
 *
 * @throws TypeError when `options.auth` is not `"custom"` or `"none"`.
 */
export function createHttpHandler<TRouter extends AnyRouter, Ctx>(
  options: HttpHandlerOptions<TRouter, Ctx>,
): (req: Request) => Promise<Response> {
  // Checked at runtime too: JavaScript callers get no compile-time error.
  if (!isAuthMode((options as { auth?: unknown }).auth)) {
    throw new TypeError(
      'createHttpHandler: options.auth is required and must be "custom" (createContext authenticates each request) or "none" (the endpoint is deliberately open).',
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
    const context =
      options.tasks !== undefined ? await contextOrUndefined(options, info) : undefined;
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
