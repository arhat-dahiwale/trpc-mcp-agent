import {
  createMcpHandler,
  validateHostHeader,
  validateOriginHeader,
} from "@modelcontextprotocol/server";
import { resolveToolRegistry } from "@trpc-mcp/core";
import type { AnyRouter } from "@trpc/server";
import type { McpServerOptions } from "./types.js";
import { buildMcpServer, prebuildContext } from "./server.js";
import { assertValidTasksOptions } from "./tasks.js";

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
  /**
   * Hostnames the `Host` header may name: no scheme or port, IPv6 in brackets
   * (`"[::1]"`), compared case-insensitively. Any other Host gets HTTP 403.
   * This stops DNS rebinding: a page on an attacker's domain that resolves to
   * this machine still sends that domain as its Host.
   *
   * Default: loopback only, `["localhost", "127.0.0.1", "[::1]"]`. A list
   * replaces the default. List the names clients use when you deploy, or pass
   * `"any"` when a proxy or platform in front of the handler already routes
   * only your own names. A `Request` built in-process carries no Host header
   * and is not checked; browsers always send one.
   */
  allowedHosts?: readonly string[] | "any";
  /**
   * Hostnames a browser's `Origin` header may name, in the same form as
   * `allowedHosts`. `"<scheme>://*"` allows every origin of a non-web scheme,
   * such as `"moz-extension://*"`. Any other Origin, including `"null"`, gets
   * HTTP 403, as the MCP spec requires. Requests without `Origin` (MCP clients
   * that are not browsers) pass.
   *
   * Default: loopback only, `["localhost", "127.0.0.1", "[::1]"]`. A list
   * replaces the default; `"any"` allows every origin.
   */
  allowedOrigins?: readonly string[] | "any";
};

function isAuthMode(value: unknown): value is HttpAuthMode {
  return value === "custom" || value === "none";
}

/**
 * The default for `allowedHosts` and `allowedOrigins`: the loopback names of
 * the SDK's `localhostAllowedHostnames()`. The MCP spec asks local servers to
 * bind to localhost and to validate `Origin` against DNS rebinding.
 */
const LOOPBACK_HOSTNAMES: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];

const SCHEME_WILDCARD = /^[a-z][a-z0-9+.-]*:\/\/\*$/;

/** The list to check against, or `undefined` for `"any"`. Throws on entries that can never match. */
function allowlist(
  option: "allowedHosts" | "allowedOrigins",
  value: readonly string[] | "any" | undefined,
): string[] | undefined {
  if (value === undefined) return [...LOOPBACK_HOSTNAMES];
  if (value === "any") return undefined;
  if (!Array.isArray(value)) {
    throw new TypeError(`createHttpHandler: ${option} must be an array of hostnames or "any".`);
  }
  return value.map((entry: unknown) => {
    if (typeof entry === "string") {
      const webScheme = entry.startsWith("http:") || entry.startsWith("https:");
      if (option === "allowedOrigins" && SCHEME_WILDCARD.test(entry) && !webScheme) return entry;
      if (isPlainHostname(entry)) return entry;
    }
    throw new TypeError(
      `createHttpHandler: every ${option} entry must be a hostname without scheme or port, such as "mcp.example.com" or "[::1]"; use "any" to turn the check off.`,
    );
  });
}

/** True when `entry` is exactly the hostname a URL with that host would carry. */
function isPlainHostname(entry: string): boolean {
  if (entry === "" || entry.includes("*")) return false;
  try {
    return new URL(`http://${entry}`).hostname === entry.toLowerCase();
  } catch {
    return false;
  }
}

/** Fixed text only: the refused value is never echoed back. */
function forbidden(message: string): Response {
  return new Response(
    JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }),
    {
      status: 403,
      headers: { "content-type": "application/json" },
    },
  );
}

/** HTTP 403 when the request's Host or Origin is not allowed; `undefined` when it may proceed. */
function refusedByHostOrOrigin(
  request: Request,
  hosts: string[] | undefined,
  origins: string[] | undefined,
): Response | undefined {
  const host = request.headers.get("host");
  if (hosts !== undefined && host !== null && !validateHostHeader(host, hosts).ok) {
    return forbidden("Forbidden: the Host header is not in allowedHosts.");
  }
  if (origins !== undefined && !validateOriginHeader(request.headers.get("origin"), origins).ok) {
    return forbidden("Forbidden: the Origin header is not in allowedOrigins.");
  }
  return undefined;
}

/**
 * Create a fetch-style MCP endpoint over the Streamable HTTP transport.
 *
 * Serves both protocol eras from one endpoint through the SDK's
 * `createMcpHandler`: the 2026-07-28 revision (per-request `_meta` envelope,
 * no `initialize`) and 2025-era clients (`initialize` handshake) via the
 * SDK's stateless legacy fallback.
 *
 * Runs on Node 22+, Bun, Deno, Cloudflare Workers, Hono, Next.js Route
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
 * - DNS rebinding: requests whose `Host` or `Origin` names a host outside
 *   `allowedHosts` or `allowedOrigins` get HTTP 403 before anything else
 *   runs. Both default to loopback only, so a deployment on any other name
 *   must list it (or pass `"any"`).
 * - Errors never include stacks or internals (sanitized by the registry).
 *
 * @throws TypeError when `options.auth` is not `"custom"` or `"none"`, or
 *   when `allowedHosts` or `allowedOrigins` holds an entry that is not a
 *   plain hostname.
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
  const allowedHosts = allowlist("allowedHosts", options.allowedHosts);
  const allowedOrigins = allowlist("allowedOrigins", options.allowedOrigins);
  // Here, not per request: a bad TTL would otherwise make every request a 500.
  assertValidTasksOptions(options.tasks);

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
    const prebuilt = options.tasks !== undefined ? await prebuildContext(options, info) : {};
    return buildMcpServer(options, info, { registry, ...prebuilt }).instance;
  });

  return async (request: Request): Promise<Response> => {
    // Before anything reads the request: the MCP spec requires a 403 for a
    // present, invalid Origin.
    const refused = refusedByHostOrOrigin(request, allowedHosts, allowedOrigins);
    if (refused !== undefined) return refused;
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
