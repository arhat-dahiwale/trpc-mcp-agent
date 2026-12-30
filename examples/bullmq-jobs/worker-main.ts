/** Standalone worker process: `pnpm work` (needs REDIS_URL). */

import { createTaskInfra } from "./queue.js";
import { startReportWorker } from "./worker.js";

const infra = createTaskInfra();
await startReportWorker(infra);
console.warn("[worker] ready");

const shutdown = (): void => {
  void infra.close().finally(() => process.exit(0));
};
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
