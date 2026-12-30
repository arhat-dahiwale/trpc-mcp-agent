import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@trpc-mcp/core": resolve(import.meta.dirname, "../../packages/core/src/index.ts"),
      "@trpc-mcp/mcp": resolve(import.meta.dirname, "../../packages/mcp/src/index.ts"),
    },
  },
  test: {
    include: ["**/*.test.ts"],
    exclude: ["**/node_modules/**", ".next/**"],
    testTimeout: 15000,
  },
});
