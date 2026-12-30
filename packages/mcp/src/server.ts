import { McpServer, Server, type Tool } from "@modelcontextprotocol/server";
import {
  principalKey,
  normalizePrincipal,
  resolveToolRegistry,
  sanitizeError,
  type ToolCallResult,
  type ToolDefinition,
  type ToolRegistry,
  type TransportInfo,
} from "@trpc-mcp/core";
import type { AnyRouter } from "@trpc/server";
import type { McpServerOptions, TrpcMcpServer } from "./types.js";
import { createTaskWiring } from "./tasks.js";

/**
 * Map a registry definition to an MCP tool descriptor.
 * Annotations carry the hints derived from the procedure type and meta.
 */
function toMcpTool(def: ToolDefinition): Tool {
  return {
    name: def.name,
    ...(def.title !== undefined ? { title: def.title } : {}),
    description: def.description,
    // Our JsonSchema is plain JSON; the SDK types schemas as recursive JSON values.
    inputSchema: def.inputSchema as Tool["inputSchema"],
    ...(def.outputSchema !== undefined
      ? { outputSchema: def.outputSchema as Tool["outputSchema"] }
      : {}),
    annotations: {
      readOnlyHint: def.annotations.readOnlyHint === true,
      destructiveHint: def.annotations.destructiveHint === true,
      idempotentHint: def.annotations.idempotentHint === true,
      ...(def.annotations.openWorldHint !== undefined
        ? { openWorldHint: def.annotations.openWorldHint }
        : {}),
    },
  };
}

/** The JSON text of a tool result, or `undefined` when it has none. */
function serializeResult(data: unknown): string | undefined {
  try {
    // `undefined` for a function or symbol; throws for a BigInt, a cycle or a throwing toJSON.
    return JSON.stringify(data ?? null);
  } catch {
    return undefined;
  }
}

/**
 * Convert a sanitized registry result into an MCP CallToolResult.
 * Success: JSON text content (plus structuredContent only when the tool
 * declares an output schema, per the MCP spec). Failure: isError true with a
 * sanitized message.
 */
function toCallToolResult(
  result: ToolCallResult,
  hasOutputSchema: boolean,
): {
  content: Array<{ type: "text"; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
} {
  if (result.ok) {
    const text = serializeResult(result.data);
    if (text === undefined) {
      // A thrown serializer error would reach the client verbatim through the
      // SDK (a toJSON's message, even its `data`), so answer a fixed tool error.
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              code: "INTERNAL",
              message: "The tool result could not be serialized.",
            }),
          },
        ],
        isError: true,
      };
    }
    const data =
      hasOutputSchema &&
      result.data !== null &&
      typeof result.data === "object" &&
      !Array.isArray(result.data)
        ? (result.data as Record<string, unknown>)
        : undefined;
    return {
      content: [{ type: "text", text }],
      ...(data !== undefined ? { structuredContent: data } : {}),
    };
  }
  const { code, message } = result.error;
  return {
    content: [{ type: "text", text: JSON.stringify({ code, message }) }],
    isError: true,
  };
}

/**
 * Create an MCP server whose tools/list and tools/call are backed by a
 * @trpc-mcp/core registry.
 *
 * The context is built once per connection via `options.createContext`
 * (build a fresh server per HTTP request for per-request contexts).
 *
 * Verified against @modelcontextprotocol/server 2.6.0:
 * - the low-level `Server` handles `initialize` and links
 *   `notifications/cancelled` to the handler's `ctx.mcpReq.signal`;
 * - progress notifications flow when the client supplies a progress token;
 * - with `tasks`, an `McpServer` carries the SDK `TasksExtension` and our
 *   low-level handlers are registered on its `server`.
 */
export function createMcpServer<TRouter extends AnyRouter, Ctx>(
  options: McpServerOptions<TRouter, Ctx>,
  transportInfo: TransportInfo,
): TrpcMcpServer<TRouter, Ctx> {
  return buildMcpServer(options, transportInfo).trpc;
}

/**
 * @internal Build the context up front for `createHttpHandler` and
 * `serveStdio` (tasks need the principal synchronously). A failure is kept,
 * not thrown: the request handlers answer it, sanitized, without calling
 * `createContext` a second time, and task requests without a context fail
 * closed.
 */
export async function prebuildContext<TRouter extends AnyRouter, Ctx>(
  options: McpServerOptions<TRouter, Ctx>,
  info: TransportInfo,
): Promise<{ context: Ctx } | { contextError: { error: unknown } }> {
  try {
    return { context: await options.createContext(info) };
  } catch (error) {
    return { contextError: { error } };
  }
}

/**
 * @internal Used by `createHttpHandler` and `serveStdio`, whose SDK factories
 * may be async: they build the context first so the task principal is known
 * synchronously, as the SDK's `TasksExtension` requires.
 */
export function buildMcpServer<TRouter extends AnyRouter, Ctx>(
  options: McpServerOptions<TRouter, Ctx>,
  transportInfo: TransportInfo,
  prebuilt: {
    context?: Ctx;
    /** What `prebuildContext` caught: answered once instead of building again. */
    contextError?: { error: unknown };
    registry?: ToolRegistry<TRouter, Ctx>;
  } = {},
): { trpc: TrpcMcpServer<TRouter, Ctx>; instance: McpServer | Server } {
  // Entry points that build many servers (one per HTTP request) resolve the
  // registry once and pass it in; introspection and schema conversion are
  // not repeated per request.
  const registry = prebuilt.registry ?? resolveToolRegistry<TRouter, Ctx>(options);
  const hasOutputSchema = (name: string): boolean =>
    registry.definitions().some((d) => d.name === name && d.outputSchema !== undefined);

  // One context per connection: prebuilt, or built lazily on first use.
  let ctx: Ctx | undefined = prebuilt.context;
  let ctxPromise: Promise<Ctx> | undefined;
  let prebuildFailure = prebuilt.contextError;
  async function getContext(): Promise<Ctx> {
    if (ctx !== undefined) return ctx;
    if (prebuildFailure !== undefined) {
      // The entry point already tried for this request. Answer that failure
      // rather than run createContext again: a context with side effects
      // (a rate limit, an audit log) would count the request twice. Later
      // requests on a stdio connection retry, as below.
      const { error } = prebuildFailure;
      prebuildFailure = undefined;
      throw error;
    }
    if (ctxPromise === undefined) {
      const building = (async () => {
        const built = await options.createContext(transportInfo);
        ctx = built;
        return built;
      })();
      // A failed build is not cached: the next request on this connection retries.
      building.catch(() => {
        if (ctxPromise === building) ctxPromise = undefined;
      });
      ctxPromise = building;
    }
    return ctxPromise;
  }

  /**
   * The request's context, or the sanitized form of whatever createContext
   * threw. The SDK would otherwise send the raw error message to the client
   * (a connection string, a token parser's complaint).
   */
  async function requestContext(): Promise<
    { ok: true; ctx: Ctx } | { ok: false; error: { code: string; message: string } }
  > {
    try {
      return { ok: true, ctx: await getContext() };
    } catch (error) {
      const sanitized = sanitizeError(error);
      return {
        ok: false,
        error:
          sanitized.code === "INTERNAL"
            ? { code: "INTERNAL", message: "The request context could not be built." }
            : sanitized,
      };
    }
  }

  const tasks =
    options.tasks === undefined
      ? undefined
      : createTaskWiring<Ctx>(
          options.tasks,
          (tool, result) => toCallToolResult(result, hasOutputSchema(tool)),
          () => {
            if (ctx === undefined || options.tasks === undefined) return undefined;
            try {
              const principal = options.tasks.principal(ctx);
              return principal === undefined
                ? undefined
                : principalKey(normalizePrincipal(principal));
            } catch {
              // An identity that cannot be stored owns nothing: fail closed.
              return undefined;
            }
          },
        );

  const info = { name: options.name, version: options.version };
  const instance: McpServer | Server =
    tasks === undefined
      ? new Server(info, {
          capabilities: { tools: { listChanged: false } },
          ...(options.instructions !== undefined ? { instructions: options.instructions } : {}),
        })
      : new McpServer(info, {
          extensions: [tasks.extension],
          ...(options.instructions !== undefined ? { instructions: options.instructions } : {}),
        });
  const server = instance instanceof McpServer ? instance.server : instance;
  if (instance instanceof McpServer) {
    server.registerCapabilities({ tools: { listChanged: false } });
  }

  server.setRequestHandler("tools/list", async () => {
    const context = await requestContext();
    // The message is sanitized: generic, or one a TRPCError carried on purpose.
    if (!context.ok) throw new Error(context.error.message);
    const tools = await registry.list(context.ctx);
    return { tools: tools.map(toMcpTool) };
  });

  server.setRequestHandler("tools/call", async (request, sdkCtx) => {
    const context = await requestContext();
    if (!context.ok) {
      return {
        content: [{ type: "text", text: JSON.stringify(context.error) }],
        isError: true,
      };
    }
    const currentCtx = context.ctx;
    const name = request.params.name;
    const input = request.params.arguments ?? {};
    const progressToken = request.params._meta?.progressToken;

    if (tasks !== undefined) {
      // Policy-aware: hidden and unknown tools fall through to the normal
      // NOT_FOUND result, never to a task or a capability error.
      const def = await registry.resolve(name, currentCtx);
      if (def?.task !== undefined) {
        const outcome = await tasks.maybeCreateTask({ def, input, ctx: currentCtx, sdkCtx });
        if (outcome !== undefined) return outcome as never;
      }
    }

    const result = await registry.call(name, input, currentCtx, {
      // Client cancellation surfaces here: the SDK aborts ctx.mcpReq.signal.
      signal: sdkCtx.mcpReq.signal,
      transport: transportInfo.transport,
      ...(progressToken !== undefined
        ? {
            onProgress: (event: { progress: number; total?: number; message?: string }) => {
              void sdkCtx.mcpReq
                .notify({
                  method: "notifications/progress",
                  params: {
                    progressToken,
                    progress: event.progress,
                    ...(event.total !== undefined ? { total: event.total } : {}),
                    ...(event.message !== undefined ? { message: event.message } : {}),
                  },
                } as never)
                .catch(() => undefined); // a failed progress notification must not break the call
            },
          }
        : {}),
    });

    if (!result.ok && result.error.code === "CANCELLED") {
      // The client already aborted; per the MCP spec it will not process a
      // response for the cancelled request. Surface it as a tool error so
      // the late response is still well-formed.
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              code: "CANCELLED",
              message: "Tool call was cancelled.",
            }),
          },
        ],
        isError: true,
      };
    }
    // Only relevant when the call succeeds (denied calls never reach the
    // structured branch), so looking at the full definition set is safe.
    return toCallToolResult(result, hasOutputSchema(name));
  });

  const trpc: TrpcMcpServer<TRouter, Ctx> = {
    server,
    registry,
    transportInfo,
    async connect(transport) {
      await instance.connect(transport);
    },
    async close() {
      await instance.close();
    },
  };
  return { trpc, instance };
}
