import { generateText, stepCountIs } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it } from "vitest";
import { toAiSdkTools } from "./to-ai-sdk-tools.js";
import {
  resetTestNotes,
  testContexts,
  testRouter,
  type TestContext,
  type TestRouter,
} from "@trpc-mcp/test-utils";
import { initTRPC } from "@trpc/server";
import type { McpMeta } from "@trpc-mcp/core";

beforeEach(() => resetTestNotes());

/** A mock model that calls `toolName` with `input`, then answers with text. */
function toolCallingModel(toolName: string, input: unknown, steps = 2) {
  let call = 0;
  return new MockLanguageModelV4({
    doGenerate: async () => {
      call += 1;
      if (call < steps) {
        return {
          finishReason: { unified: "tool-calls" as const, raw: "tool-calls" },
          usage: v4Usage(),
          content: [
            {
              type: "tool-call" as const,
              toolCallId: `call-${call}`,
              toolName,
              input: JSON.stringify(input),
            },
          ],
          warnings: [],
        };
      }
      return {
        finishReason: { unified: "stop" as const, raw: "stop" },
        usage: v4Usage(),
        content: [{ type: "text" as const, text: "done" }],
        warnings: [],
      };
    },
  });
}

function v4Usage() {
  return {
    inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 2, text: 2, reasoning: 0 },
  };
}

describe("toAiSdkTools", () => {
  it("returns a ToolSet with only policy-visible, exposed tools", async () => {
    const tools = await toAiSdkTools<TestRouter, TestContext>({
      router: testRouter,
      createContext: () => testContexts.member(),
    });
    const names = Object.keys(tools).sort();
    expect(names).toContain("notes_search");
    expect(names).toContain("notes_create");
    expect(names).not.toContain("admin_hidden");

    const hidden = await toAiSdkTools<TestRouter, TestContext>({
      router: testRouter,
      createContext: () => testContexts.viewer(),
      policy: (_ctx, t) => !t.tags.includes("dangerous"),
    });
    expect(Object.keys(hidden)).not.toContain("notes_destroy");
  });

  it("runs a real generateText tool loop with validated input", async () => {
    const tools = await toAiSdkTools<TestRouter, TestContext>({
      router: testRouter,
      createContext: () => testContexts.member(),
    });
    const result = await generateText({
      model: toolCallingModel("notes_search", { query: "pricing" }),
      tools,
      prompt: "find pricing notes",
      stopWhen: stepCountIs(2),
    });
    expect(result.toolResults.length).toBe(1);
    const first = result.toolResults[0];
    expect(first).toMatchObject({
      toolName: "notes_search",
      // The registry validated and passed the input to the procedure.
      output: [{ id: "n1", title: "Result for pricing", body: "searched", limit: 5 }],
    });
  });

  it("runs middleware: anonymous context yields structured error results", async () => {
    const tools = await toAiSdkTools<TestRouter, TestContext>({
      router: testRouter,
      createContext: () => testContexts.anonymous(),
    });
    const result = await generateText({
      model: toolCallingModel("notes_create", { title: "hello" }),
      tools,
      prompt: "create a note",
      stopWhen: stepCountIs(2),
    });
    expect(result.toolResults[0]).toMatchObject({
      toolName: "notes_create",
      output: { error: { code: "UNAUTHORIZED", message: "Sign in first." } },
    });
  });

  it("invalid input comes back as a structured BAD_REQUEST the model can recover from", async () => {
    const tools = await toAiSdkTools<TestRouter, TestContext>({
      router: testRouter,
      createContext: () => testContexts.member(),
    });
    const result = await generateText({
      model: toolCallingModel("notes_search", { query: "" }),
      tools,
      prompt: "search",
      stopWhen: stepCountIs(2),
    });
    const output = (result.toolResults[0] as { output: { error?: { code?: string } } }).output;
    expect(output?.error?.code).toBe("BAD_REQUEST");
  });

  it("internal errors are sanitized", async () => {
    const tools = await toAiSdkTools<TestRouter, TestContext>({
      router: testRouter,
      createContext: () => testContexts.member(),
    });
    const result = await generateText({
      model: toolCallingModel("leak", {}),
      tools,
      prompt: "leak",
      stopWhen: stepCountIs(2),
    });
    const output = (
      result.toolResults[0] as { output: { error?: { code?: string; message?: string } } }
    ).output;
    expect(output?.error?.code).toBe("INTERNAL");
    expect(JSON.stringify(output)).not.toContain("postgres");
    expect(JSON.stringify(output)).not.toContain("hunter2");
  });

  it("forwards abort signals and progress to the registry", async () => {
    const progressEvents: Array<{ progress: number }> = [];
    const tools = await toAiSdkTools<TestRouter, TestContext>({
      router: testRouter,
      createContext: () => testContexts.member(),
      onProgress: (event) => progressEvents.push(event),
    });
    const result = await generateText({
      model: toolCallingModel("jobs_slow", { steps: 2 }),
      tools,
      prompt: "run job",
      stopWhen: stepCountIs(2),
    });
    expect(result.toolResults[0]).toMatchObject({ output: { completed: 2 } });
    expect(progressEvents.map((e) => e.progress)).toEqual([1, 2]);
  });

  it("uses the static context option when provided", async () => {
    const context = testContexts.admin();
    const tools = await toAiSdkTools<TestRouter, TestContext>({
      router: testRouter,
      createContext: () => {
        throw new Error("createContext must not be called");
      },
      context,
    });
    expect(Object.keys(tools)).toContain("user_whoami");
  });

  it("cancels tool execution via the abort signal (structured CANCELLED)", async () => {
    const tools = await toAiSdkTools<TestRouter, TestContext>({
      router: testRouter,
      createContext: () => testContexts.member(),
    });
    const controller = new AbortController();
    // Call the tool's execute directly: when the model loop's signal aborts,
    // generateText itself rejects with AbortError (SDK behavior), so the
    // structured CANCELLED result is asserted at the tool boundary.
    const hanging = tools.jobs_hanging as unknown as {
      execute: (input: unknown, options: { abortSignal?: AbortSignal }) => Promise<unknown>;
    };
    setTimeout(() => controller.abort(), 40);
    const output = await hanging.execute({}, { abortSignal: controller.signal });
    expect(output).toEqual({
      error: { code: "CANCELLED", message: "Tool call was cancelled." },
    });
  });
});

describe("toAiSdkTools with other parser libraries", () => {
  it("supports convertSchema for non-Zod parsers", async () => {
    const t = initTRPC
      .context<Record<string, never>>()
      .meta<{ mcp?: { expose?: boolean; description?: string } }>()
      .create();
    // A minimal Standard Schema validator (spec: `issues` must be null when
    // valid - an empty array is treated as failure by tRPC).
    const fakeParser = {
      "~standard": {
        version: 1,
        validate: (value: unknown) => ({ value, issues: null }),
      },
    };
    const router = t.router({
      custom: t.procedure
        .meta({ mcp: { expose: true, description: "custom parser tool" } })
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .input(fakeParser as any)
        .query(() => 42),
    });
    const tools = await toAiSdkTools<typeof router, Record<string, never>>({
      router,
      createContext: () => ({}),
      convertSchema: (parser) =>
        parser === fakeParser
          ? { type: "object", properties: { custom: { type: "string" } } }
          : { type: "object", properties: {} },
    });
    // The jsonSchema conversion is delegated; ensure the tool exists and runs.
    expect(tools.custom).toBeDefined();
    const result = await generateText({
      model: toolCallingModel("custom", {}),
      tools,
      prompt: "custom",
      stopWhen: stepCountIs(2),
    });
    expect(result.toolResults[0]).toMatchObject({ output: 42 });
  });
});

describe("toAiSdkTools and durable task modes", () => {
  it("omits task-required tools and keeps task-optional ones as normal calls", async () => {
    const t = initTRPC.context<object>().meta<McpMeta>().create();
    const router = t.router({
      optionalJob: t.procedure.meta({ mcp: { expose: true, task: "optional" } }).query(() => "ran"),
      requiredJob: t.procedure
        .meta({ mcp: { expose: true, task: "required" } })
        .query(() => "never offered"),
    });
    const tools = await toAiSdkTools({ router, createContext: () => ({}) });
    expect(Object.keys(tools)).toEqual(["optionalJob"]);
    const execute = tools.optionalJob?.execute as (input: unknown, o: object) => Promise<unknown>;
    expect(await execute({}, { toolCallId: "1", messages: [] })).toBe("ran");
  });
});

describe("toAiSdkTools with createCallContext", () => {
  type Execute = (input: unknown, o: object) => Promise<unknown>;

  it("runs each call as the caller resolved for that call, not the build-time context", async () => {
    // One shared toolset; the caller is resolved from the AI SDK's tool context.
    const users: Record<string, TestContext> = {
      alice: { user: { id: "u-alice", role: "member" } },
      bob: { user: { id: "u-bob", role: "member" } },
    };
    const seen: string[] = [];
    const tools = await toAiSdkTools<TestRouter, TestContext>({
      router: testRouter,
      createContext: () => testContexts.member(),
      createCallContext: ({ toolName, options }) => {
        seen.push(`${toolName}:${options.toolCallId}`);
        const key = (options.context as { user?: string } | undefined)?.user ?? "";
        return users[key] ?? testContexts.anonymous();
      },
    });
    const whoami = tools.user_whoami?.execute as Execute;
    expect(await whoami({}, { toolCallId: "a", messages: [], context: { user: "alice" } })).toEqual(
      { id: "u-alice" },
    );
    expect(await whoami({}, { toolCallId: "b", messages: [], context: { user: "bob" } })).toEqual({
      id: "u-bob",
    });
    // Unknown caller: middleware denies with the per-call (anonymous) context.
    expect(await whoami({}, { toolCallId: "c", messages: [] })).toMatchObject({
      error: { code: "UNAUTHORIZED" },
    });
    expect(seen).toEqual(["user_whoami:a", "user_whoami:b", "user_whoami:c"]);
  });

  it("receives streamText/generateText toolsContext for the called tool", async () => {
    const tools = await toAiSdkTools<TestRouter, TestContext>({
      router: testRouter,
      createContext: () => testContexts.member(),
      createCallContext: ({ options }) =>
        (options.context as { userId?: string } | undefined)?.userId === "u-ctx"
          ? { user: { id: "u-ctx", role: "member" } }
          : testContexts.anonymous(),
    });
    const result = await generateText({
      model: toolCallingModel("user_whoami", {}),
      tools,
      // ai 7 passes toolsContext[toolName] to execute as options.context. Its
      // types only allow toolsContext for tools that declare a contextSchema
      // (these do not), hence the untyped spread.
      ...({ toolsContext: { user_whoami: { userId: "u-ctx" } } } as object),
      prompt: "who am I",
      stopWhen: stepCountIs(2),
    });
    expect(result.toolResults[0]).toMatchObject({
      toolName: "user_whoami",
      output: { id: "u-ctx" },
    });
  });

  it("fails closed with a sanitized UNAUTHORIZED when createCallContext throws", async () => {
    let procedureRan = false;
    const tools = await toAiSdkTools<TestRouter, TestContext>({
      registry: {
        ...(await import("@trpc-mcp/core")).createToolRegistry<TestRouter, TestContext>({
          router: testRouter,
          createContext: () => testContexts.member(),
        }),
        async call() {
          procedureRan = true;
          throw new Error("must not be called");
        },
      },
      createContext: () => testContexts.member(),
      createCallContext: () => {
        throw new Error("session store down: redis://admin:hunter2@cache.internal");
      },
    });
    const output = await (tools.notes_search?.execute as Execute)(
      { query: "x" },
      { toolCallId: "1", messages: [] },
    );
    expect(output).toEqual({
      error: { code: "UNAUTHORIZED", message: "Tool call context could not be built." },
    });
    expect(JSON.stringify(output)).not.toContain("hunter2");
    expect(procedureRan).toBe(false);
  });

  it("re-checks policy with the per-call context: a listed tool can still be denied", async () => {
    // Listed for the admin build-time context, hidden by policy for viewers.
    const tools = await toAiSdkTools<TestRouter, TestContext>({
      router: testRouter,
      createContext: () => testContexts.admin(),
      policy: (ctx) => ctx.user?.role === "admin",
      createCallContext: () => testContexts.viewer(),
    });
    expect(Object.keys(tools)).toContain("notes_search");
    const output = await (tools.notes_search?.execute as Execute)(
      { query: "x" },
      { toolCallId: "1", messages: [] },
    );
    expect(output).toEqual({ error: { code: "NOT_FOUND", message: "Tool not found." } });
  });
});

describe("toAiSdkTools with a prebuilt registry", () => {
  it("lists and calls through the given registry", async () => {
    const { createToolRegistry } = await import("@trpc-mcp/core");
    const base = createToolRegistry<TestRouter, TestContext>({
      router: testRouter,
      createContext: () => testContexts.member(),
    });
    const calls: string[] = [];
    const tools = await toAiSdkTools<TestRouter, TestContext>({
      registry: {
        ...base,
        async call(name, input, ctx, opts) {
          calls.push(`${opts?.transport ?? "?"}:${name}`);
          return base.call(name, input, ctx, opts);
        },
      },
      createContext: () => testContexts.member(),
    });
    const execute = tools.notes_search?.execute as (input: unknown, o: object) => Promise<unknown>;
    await execute({ query: "pricing" }, { toolCallId: "1", messages: [] });
    expect(calls).toEqual(["ai-sdk:notes_search"]);
  });
});
