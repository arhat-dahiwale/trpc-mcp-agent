/**
 * @trpc-mcp/core
 *
 * Turn a tRPC router into a tool registry usable by MCP servers, AI SDK
 * agents, or any other transport. Calls always run through tRPC callers so
 * middleware, auth, and validation behave exactly as for human clients.
 */

export { createToolRegistry, resolveToolRegistry } from "./registry.js";
export type { ToolRegistry, ToolSource } from "./registry.js";

export { mcpProcedure } from "./typing.js";
export { callTool } from "./call-tool.js";
export type {
  DotToUnderscore,
  ExposedToolNames,
  ToolInputForName,
  ToolPathForName,
} from "./typing.js";

export { isZodV4Schema, zodToJsonSchema } from "./zod-adapter.js";
export type { SchemaConversionOptions } from "./zod-adapter.js";

// introspectRouter (tRPC `_def` access) is internal: not exported, so a tRPC
// internals change cannot become a breaking change of this package.

export { defaultNameStrategy, MAX_TOOL_NAME_LENGTH, TOOL_NAME_PATTERN } from "./naming.js";
export { pathMatchesGlob, pathMatchesGlobs } from "./glob.js";
export { deriveAnnotations } from "./annotations.js";
export { sanitizeError, ToolRegistryError } from "./errors.js";

export {
  DEFAULT_RETENTION_MS,
  INTERRUPTED_FAILURE,
  InMemoryTaskStore,
  assertValidTtl,
} from "./tasks/memory-store.js";
export type { InMemoryTaskStoreOptions } from "./tasks/memory-store.js";
export { InProcessTaskExecutor } from "./tasks/memory-executor.js";
export type { InProcessTaskExecutorOptions } from "./tasks/memory-executor.js";
export { createTaskRunner, startTaskReconciler } from "./tasks/runner.js";
export {
  DEFAULT_MAX_ACTIVE_TASKS_PER_PRINCIPAL,
  TaskQuotaExceededError,
  assertValidTaskQuota,
  taskQuotaMessage,
} from "./tasks/quota.js";
export type { ReconcilerOptions, TaskReconciler, TaskRunnerOptions } from "./tasks/runner.js";
export {
  MAX_PRINCIPAL_SIZE,
  TaskPrincipalError,
  normalizePrincipal,
  principalKey,
} from "./tasks/principal.js";
export type {
  ClaimedTask,
  CreateTaskContext,
  CreateTaskParams,
  HeartbeatResult,
  ReconcileResult,
  TaskClaimValue,
  TaskExecutor,
  TaskOutcome,
  TaskPrincipal,
  TaskRunner,
  TaskStatus,
  TaskStore,
  TaskView,
  WorkerLease,
} from "./tasks/types.js";

export type {
  ToolTaskMode,
  CallOptions,
  JsonSchema,
  McpMeta,
  McpProgressEvent,
  McpToolContext,
  ProcedureType,
  RegistryOptions,
  ToolAnnotations,
  ToolCallError,
  ToolCallFailure,
  ToolCallResult,
  ToolCallSuccess,
  ToolDefinition,
  ToolErrorCode,
  ToolInfo,
  ToolPolicy,
  TransportInfo,
} from "./types.js";
