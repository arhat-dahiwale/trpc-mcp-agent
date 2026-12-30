/**
 * stdio MCP server for durable report tasks.
 *
 *   docker run -d --name trpc-mcp-redis -p 6399:6379 redis:8-alpine redis-server --appendonly yes
 *   REDIS_URL=redis://127.0.0.1:6399 MCP_USER_ID=u1 npx @modelcontextprotocol/inspector tsx server.ts
 *
 * A worker runs in this process unless WORKER=separate (then run `pnpm work`).
 * Clients that declare the Tasks extension get a task id for
 * `reports_generate`; others wait for the result with progress.
 */

import { startTaskReconciler } from "@trpc-mcp/core";
import { serveStdio } from "@trpc-mcp/mcp";
import { createTaskInfra } from "./queue.js";
import { jobsRouter, taskPrincipal, type JobsContext, type JobsRouter } from "./router.js";
import { startReportWorker } from "./worker.js";

const infra = createTaskInfra();
if (process.env.WORKER !== "separate") await startReportWorker(infra);
// Re-submits tasks that were never queued and settles tasks whose worker died.
startTaskReconciler({ store: infra.store, executor: infra.executor });

await serveStdio<JobsRouter, JobsContext>({
  router: jobsRouter,
  name: "bullmq-demo",
  version: "0.2.0",
  instructions: "Report generation as durable tasks (MCP Tasks extension) with progress.",
  // `|| null` normalizes an empty MCP_USER_ID to "no user".
  createContext: async () => ({ userId: process.env.MCP_USER_ID || null }),
  tasks: { store: infra.store, executor: infra.executor, principal: taskPrincipal },
});
