/**
 * Process-wide singletons: Redis, the durable task store and executor, and
 * the tool registry (with the demo policy and tracing-free defaults).
 */

import { createToolRegistry } from "@trpc-mcp/core";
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

export const registry = createToolRegistry<AppRouter, AppContext>(registryOptions);
