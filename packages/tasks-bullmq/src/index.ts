/**
 * @trpc-mcp/tasks-bullmq
 *
 * Restart-safe durable tasks for @trpc-mcp/core: a Redis `TaskStore` and a
 * BullMQ `TaskExecutor`. Run the MCP server with the store and executor
 * (submit only), and one or more workers with the store, the executor and
 * `createTaskRunner`.
 *
 * Experimental: like the MCP SDK's Tasks extension it builds on, this
 * package may change in a minor release.
 */

export { RedisTaskStore } from "./redis-store.js";
export type { RedisLike, RedisTaskStoreOptions } from "./redis-store.js";
export { BullMqTaskExecutor } from "./bullmq-executor.js";
export type { BullMqTaskExecutorOptions, TaskJobData } from "./bullmq-executor.js";
