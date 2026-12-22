import { defineConfig, devices } from "@playwright/test";

/**
 * E2E against a running stack (`docker compose up`, or backend + worker +
 * playground started locally). PLAYGROUND_URL points at the playground.
 */
export default defineConfig({
  testDir: "./e2e",
  // Loads the page once before the tests: a just-started stack can drop the first asset requests.
  globalSetup: "./e2e/global-setup.ts",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.PLAYGROUND_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
