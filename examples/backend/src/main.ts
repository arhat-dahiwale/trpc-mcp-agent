/** Backend entry point: `pnpm start` (migrations and seed are separate steps). */

import { env } from "./env.js";
import { createBackend } from "./server.js";

const backend = createBackend();
backend.server.listen(env.port, () => console.warn(`[backend] listening on :${env.port}`));

const shutdown = (): void => {
  void backend.close().finally(() => process.exit(0));
};
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
