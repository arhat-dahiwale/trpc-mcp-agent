import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@trpc-mcp/core": resolve(import.meta.dirname, "../../packages/core/src/index.ts"),
      "@trpc-mcp/mcp": resolve(import.meta.dirname, "../../packages/mcp/src/index.ts"),
      "@trpc-mcp/ai-sdk": resolve(import.meta.dirname, "../../packages/ai-sdk/src/index.ts"),
      "@trpc-mcp/tasks-bullmq": resolve(
        import.meta.dirname,
        "../../packages/tasks-bullmq/src/index.ts",
      ),
    },
  },
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      // Isolate Redis keys and the queue per run; Postgres uses the demo db.
      TASKS_PREFIX: `test-${Date.now().toString(36)}:`,
      REPORT_PAGE_MS: "20",
      PUBLIC_URL: "http://localhost:3000",
    },
  },
});
