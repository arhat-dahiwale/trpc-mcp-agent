/**
 * @trpc-mcp/tasks-bullmq
 *
 * Restart-safe durable tasks for @trpc-mcp/core: a Redis `TaskStore` and a
 * BullMQ `TaskExecutor`. Run the MCP server with the store and executor
 * (submit only), and one or more workers with the store, the executor and
 * `createTaskRunner`.
 */

export { RedisTaskStore } from "./redis-store.js";
export type { RedisLike, RedisTaskStoreOptions } from "./redis-store.js";
export { BullMqTaskExecutor } from "./bullmq-executor.js";
export type { BullMqTaskExecutorOptions, TaskJobData } from "./bullmq-executor.js";
