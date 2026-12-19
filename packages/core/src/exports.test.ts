import { describe, expect, it } from "vitest";
import * as core from "./index.js";

describe("package root exports", () => {
  it("keeps tRPC internals private (API review finding 4)", () => {
    expect(core).not.toHaveProperty("introspectRouter");
    expect(core).not.toHaveProperty("readProcedure");
    expect(core).not.toHaveProperty("listProcedurePaths");
  });

  it("exports the registry and the registry source helper", () => {
    expect(typeof core.createToolRegistry).toBe("function");
    expect(typeof core.resolveToolRegistry).toBe("function");
  });
});
