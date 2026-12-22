/**
 * Starts the playground: `pnpm start` (production build) or `pnpm dev`
 * (`--dev`). A custom Next server instead of `next start`, so that requests
 * proxied to the backend carry the caller's real address (see
 * lib/playground-server.ts). Verified against next 16.1.1: `next({ dev, dir,
 * port })`, `prepare()`, `getRequestHandler()`.
 */
import next from "next";
import { createPlaygroundServer } from "./lib/playground-server";

const PORT = 3000;
const dev = process.argv.includes("--dev");

const app = next({ dev, dir: import.meta.dirname, port: PORT });
await app.prepare();
createPlaygroundServer(app.getRequestHandler()).listen(PORT, () => {
  console.warn(
    `[playground] ready on http://localhost:${PORT} (${dev ? "development" : "production"})`,
  );
});
