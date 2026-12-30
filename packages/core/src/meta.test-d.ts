import { describe, expectTypeOf, it } from "vitest";
import type { McpMeta } from "./types.js";

describe("McpMeta", () => {
  it("no longer accepts longRunning (removed: nothing read it)", () => {
    // @ts-expect-error longRunning was removed from meta.mcp
    const meta: McpMeta = { mcp: { expose: true, longRunning: true } };
    expectTypeOf(meta).toEqualTypeOf<McpMeta>();
  });

  it("still accepts task and timeoutMs", () => {
    const meta: McpMeta = { mcp: { expose: true, task: "optional", timeoutMs: 1000 } };
    expectTypeOf(meta).toEqualTypeOf<McpMeta>();
  });
});
