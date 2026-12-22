/**
 * Durable task worker: `pnpm worker`. Runs tasks from BullMQ with a context
 * rebuilt from each task's stored principal (user and role reloaded from
 * the database), so policy and middleware run with fresh state.
 */

import "./telemetry.js"; // first: registers the tracer provider
import { createTaskRunner } from "@trpc-mcp/core";
import { contextFromPrincipal, type AppContext } from "./context.js";
import { registry, taskExecutor, taskStore } from "./infra.js";

await taskExecutor.start(
  createTaskRunner<AppContext>({
    store: taskStore,
    registry,
    createTaskContext: contextFromPrincipal,
    leaseMs: 15_000,
    // Frequent beats carry progress (statusMessage) and cancel requests quickly.
    heartbeatMs: 1_000,
  }),
);
console.warn("[worker] ready");

const shutdown = (): void => {
  void taskExecutor.stop({ drain: false }).finally(() => process.exit(0));
};
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
