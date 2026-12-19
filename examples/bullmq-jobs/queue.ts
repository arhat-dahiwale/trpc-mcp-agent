/**
 * Redis + BullMQ wiring for durable report tasks.
 */

import IORedis from "ioredis";
import { BullMqTaskExecutor, RedisTaskStore } from "@trpc-mcp/tasks-bullmq";

export const REDIS_URL = process.env.REDIS_URL ?? "redis://127.0.0.1:6399";

export interface TaskInfra {
  redis: IORedis;
  store: RedisTaskStore;
  executor: BullMqTaskExecutor;
  close(): Promise<void>;
}

/**
 * One connection per process. BullMQ workers need `maxRetriesPerRequest:
 * null`; see https://docs.bullmq.io/guide/connections.
 */
export function createTaskInfra(opts: { prefix?: string; queueName?: string } = {}): TaskInfra {
  const redis = new IORedis(REDIS_URL, { maxRetriesPerRequest: null });
  // Without a listener, ioredis "error" events crash the process when Redis
  // is unreachable.
  redis.on("error", (err: Error) => {
    console.warn(`[bullmq-example] redis connection error: ${err.message}`);
  });
  const store = new RedisTaskStore({
    redis,
    ...(opts.prefix !== undefined ? { prefix: opts.prefix } : {}),
  });
  const executor = new BullMqTaskExecutor({
    connection: redis,
    queueName: opts.queueName ?? "reports",
    onError: (err) => console.warn(`[bullmq-example] worker error: ${err.message}`),
  });
  return {
    redis,
    store,
    executor,
    async close() {
      await executor.stop();
      await redis.quit();
    },
  };
}
