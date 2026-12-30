/**
 * Backend entry point: `pnpm start` (migrations and seed are separate steps).
 * A task worker runs in this process unless WORKER=separate (docker compose
 * runs `pnpm worker` in its own container).
 */

import "./telemetry.js"; // first: registers the tracer provider
import { createTaskRunner } from "@trpc-mcp/core";
import { contextFromPrincipal, type AppContext } from "./context.js";
import { env } from "./env.js";
import { registry, taskExecutor, taskStore } from "./infra.js";
import { createBackend } from "./server.js";

const backend = createBackend();
backend.server.listen(env.port, () => console.warn(`[backend] listening on :${env.port}`));

if (process.env.WORKER !== "separate") {
  await taskExecutor.start(
    createTaskRunner<AppContext>({
      store: taskStore,
      registry,
      createTaskContext: contextFromPrincipal,
      leaseMs: 15_000,
      heartbeatMs: 1_000,
    }),
  );
  console.warn("[backend] in-process task worker ready");
}

const shutdown = (): void => {
  void Promise.allSettled([backend.close(), taskExecutor.stop()]).finally(() => process.exit(0));
};
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
