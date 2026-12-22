import { testRouter, type TestContext, type TestRouter } from "@trpc-mcp/test-utils";
import type { ToolExecutionOptions } from "ai";
import { describe, expectTypeOf, it } from "vitest";
import type { AiSdkToolCall, AiSdkToolsOptions } from "./index.js";

type Options = AiSdkToolsOptions<TestRouter, TestContext>;
type CreateCallContext = NonNullable<Options["createCallContext"]>;

describe("AiSdkToolsOptions.createCallContext types", () => {
  it("receives the tool name and the AI SDK execution options", () => {
    expectTypeOf<Parameters<CreateCallContext>[0]>().toEqualTypeOf<AiSdkToolCall>();
    expectTypeOf<AiSdkToolCall["toolName"]>().toEqualTypeOf<string>();
    expectTypeOf<AiSdkToolCall["options"]>().toEqualTypeOf<ToolExecutionOptions<unknown>>();
  });

  it("must return the router's context, sync or async", () => {
    expectTypeOf<ReturnType<CreateCallContext>>().toEqualTypeOf<
      TestContext | Promise<TestContext>
    >();
    const ok: Options = {
      router: testRouter,
      createContext: () => ({ user: null }),
      createCallContext: async () => ({ user: { id: "u1", role: "member" } }),
    };
    expectTypeOf(ok).toExtend<Options>();
    const wrong: Options = {
      router: testRouter,
      createContext: () => ({ user: null }),
      // @ts-expect-error a per-call context must be the router's context type
      createCallContext: () => ({ userId: "u1" }),
    };
    expectTypeOf(wrong).toExtend<Options>();
  });
});
