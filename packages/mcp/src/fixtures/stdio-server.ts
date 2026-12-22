/**
 * Test fixture: stdio server over `cancelRouter`, spawned as a child process
 * by the era tests. Serves whichever protocol era the client opens with.
 */

import { serveStdio } from "../stdio.js";
import { cancelRouter } from "./cancel-router.js";

await serveStdio({
  router: cancelRouter,
  name: "era-fixture",
  version: "0.0.1",
  createContext: async () => ({}),
});
