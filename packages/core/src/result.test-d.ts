import { describe, expectTypeOf, it } from "vitest";
import type { ToolCallResult, ToolErrorCode } from "./types.js";

describe("ToolCallResult (discriminated on ok)", () => {
  it("narrows to data or error", () => {
    const result = {} as ToolCallResult;
    if (result.ok) {
      expectTypeOf(result.data).toBeUnknown();
      expectTypeOf(result.error).toEqualTypeOf<undefined>();
    } else {
      expectTypeOf(result.error.message).toBeString();
      type IsCode = typeof result.error.code extends ToolErrorCode ? true : false;
      expectTypeOf<IsCode>().toEqualTypeOf<true>();
      expectTypeOf(result.data).toEqualTypeOf<undefined>();
    }
  });

  it("requires narrowing before reading the error", () => {
    const result = {} as ToolCallResult;
    // @ts-expect-error error is undefined on the ok branch
    void result.error.code;
    // Optional chaining works on the union.
    expectTypeOf(result.error?.code).toEqualTypeOf<ToolErrorCode | undefined>();
  });

  it("rejects contradictory results", () => {
    const error = { code: "INTERNAL", message: "" } as const;
    // @ts-expect-error a successful result cannot carry an error
    const bad: ToolCallResult = { ok: true, data: 1, error, durationMs: 0 };
    void bad;
  });
});
