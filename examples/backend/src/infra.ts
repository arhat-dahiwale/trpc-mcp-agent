/**
 * Process-wide singletons: Redis, the durable task store and executor, and
 * the tool registry (with the demo policy and tracing-free defaults).
 */

import { createToolRegistry } from "@trpc-mcp/core";
import { withTracing } from "@trpc-mcp/otel";
import { BullMqTaskExecutor, RedisTaskStore } from "@trpc-mcp/tasks-bullmq";
import IORedis from "ioredis";
import { anonymous, type AppContext } from "./context.js";
import { env } from "./env.js";
import { policy } from "./policy.js";
import { appRouter, type AppRouter } from "./router.js";

export const redis = new IORedis(env.redisUrl, { maxRetriesPerRequest: null });
redis.on("error", (err: Error) => console.warn(`[redis] ${err.message}`));

export const taskStore = new RedisTaskStore({ redis, prefix: `${env.tasksPrefix}tasks:` });
export const taskExecutor = new BullMqTaskExecutor({
  connection: redis,
  queueName: `${env.tasksPrefix.replace(/[^A-Za-z0-9_-]/g, "_")}tasks`,
  onError: (err) => console.warn(`[worker] ${err.message}`),
});

export const registryOptions = {
  router: appRouter,
  createContext: () => anonymous(),
  policy,
};

// Traced (no-op without a tracer provider). Used by the playground REST
// routes and the task worker. The MCP handler and the chat build their own
// registries internally, so their calls are not traced (see reports/run-1/API_REVIEW.md).
export const registry = withTracing(createToolRegistry<AppRouter, AppContext>(registryOptions));
