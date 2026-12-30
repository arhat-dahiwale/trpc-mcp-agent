import { TRPCError } from "@trpc/server";
import { describe, expect, it } from "vitest";
import { sanitizeError } from "./errors.js";

describe("sanitizeError", () => {
  it("keeps a rate-limit or quota error a caller can act on (TOO_MANY_REQUESTS)", () => {
    const error = new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: "Slow down: 10 per minute.",
    });
    expect(sanitizeError(error)).toEqual({
      code: "TOO_MANY_REQUESTS",
      message: "Slow down: 10 per minute.",
    });
  });

  it("still hides everything that is not an intentional TRPCError", () => {
    expect(sanitizeError(new Error("redis://admin:hunter2@cache"))).toEqual({
      code: "INTERNAL",
      message: "Internal error while executing the tool.",
    });
    const conflict = new TRPCError({ code: "CONFLICT", message: "row 42 locked by tx 9" });
    expect(sanitizeError(conflict).code).toBe("INTERNAL");
    expect(sanitizeError(conflict).message).not.toContain("row 42");
  });
});
