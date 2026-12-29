import type { Server, Transport } from "@modelcontextprotocol/server";
import type { AnyRouter } from "@trpc/server";
import type {
  TaskExecutor,
  TaskPrincipal,
  TaskStore,
  ToolRegistry,
  ToolSource,
  TransportInfo,
} from "@trpc-mcp/core";

/**
 * Durable tasks over the MCP Tasks extension (`io.modelcontextprotocol/tasks`).
 * Only tools with `meta.mcp.task` are affected, and only on 2026-07-28
 * requests that declare the extension.
 * @experimental The SDK's Tasks extension is experimental in 2.6.0; this may change in a minor release.
 */
export interface McpTasksOptions<Ctx> {
  /** Where tasks live. `InMemoryTaskStore` for tests; a durable store in production. */
  store: TaskStore;
  /** Where task ids go to run (`InProcessTaskExecutor`, or a queue). */
  executor: Pick<TaskExecutor, "submit">;
  /**
   * The serializable identity of the caller, or `undefined` when anonymous.
   * Stored with the task and used to rebuild a worker context. Never return
   * tokens or the request. Anonymous callers never get a task.
   */
  principal: (ctx: Ctx) => TaskPrincipal | undefined;
  /**
   * Retention from creation, ms: finite and positive. Default 1 hour. A bad
   * value throws a `RangeError` when the entry point is created.
   */
  ttlMs?: number;
  /**
   * Suggested client polling interval, ms: finite and at least 1. Default
   * 1000. A bad value throws a `RangeError` when the entry point is created.
   */
  pollIntervalMs?: number;
}

/**
 * Options for the MCP adapter: where the tools come from (a router with
 * registry options, or a prebuilt `registry`) plus the server identity.
 */
export type McpServerOptions<TRouter extends AnyRouter, Ctx> = ToolSource<TRouter, Ctx> &
  McpServerIdentity<Ctx>;

/** Server identity and features shared by every MCP entry point. */
export interface McpServerIdentity<Ctx> {
  /** Server name reported during `initialize`. */
  name: string;
  /** Server version reported during `initialize`. */
  version: string;
  /** Optional instructions shown to MCP clients. */
  instructions?: string;
  /**
   * Enable durable tasks. Absent: `meta.mcp.task` is ignored and every tool runs as a normal call.
   * @experimental
   */
  tasks?: McpTasksOptions<Ctx>;
}

/**
 * The object returned by createMcpServer.
 * `connect` accepts any MCP SDK transport (stdio, in-memory, Streamable HTTP).
 */
export interface TrpcMcpServer<TRouter extends AnyRouter = AnyRouter, Ctx = unknown> {
  /** The underlying low-level MCP SDK server instance. */
  readonly server: Server;
  /** The tool registry backing this MCP server. */
  readonly registry: ToolRegistry<TRouter, Ctx>;
  /** Transport info used to build contexts for this connection. */
  readonly transportInfo: TransportInfo;
  /** Connect to a transport and keep serving. */
  connect(transport: Transport): Promise<void>;
  /** Close the server. */
  close(): Promise<void>;
}
