/**
 * Report worker: runs durable tasks from the BullMQ queue. Run it as its own
 * process (`pnpm work`) or in-process (server.ts does that for the demo).
 */

import { createTaskRunner, createToolRegistry } from "@trpc-mcp/core";
import type { TaskInfra } from "./queue.js";
import { jobsRouter, taskContext, type JobsContext, type JobsRouter } from "./router.js";

export async function startReportWorker(infra: TaskInfra): Promise<void> {
  // The worker gets its own registry; policy and middleware run again here.
  const registry = createToolRegistry<JobsRouter, JobsContext>({
    router: jobsRouter,
    createContext: () => ({ userId: null }),
  });
  await infra.executor.start(
    createTaskRunner<JobsContext>({
      store: infra.store,
      registry,
      createTaskContext: taskContext,
      leaseMs: 10_000,
    }),
  );
}
