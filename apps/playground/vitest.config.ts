import { defineConfig } from "vitest/config";

// Unit tests only; e2e/ is Playwright (`pnpm test:e2e`).
export default defineConfig({
  test: {
    include: ["lib/**/*.test.ts", "components/**/*.test.ts"],
  },
});
