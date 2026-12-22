import { resolveToolRegistry } from "@trpc-mcp/core";
import type { CallOptions, ToolCallResult, ToolSource, TransportInfo } from "@trpc-mcp/core";
import { jsonSchema, tool } from "ai";
import type { ToolExecutionOptions, ToolSet } from "ai";
import type { AnyRouter } from "@trpc/server";

/** One AI SDK tool execution, as passed to `createCallContext`. */
export interface AiSdkToolCall {
  /** The tool's name in the toolset (the registry tool name). */
  toolName: string;
  /**
   * The AI SDK's options for this execution: `toolCallId`, `messages`,
   * `abortSignal`, and `context`, which is the value given to
   * `streamText`/`generateText` as `toolsContext[toolName]` (or `undefined`).
   */
  options: ToolExecutionOptions<unknown>;
}

/**
 * Options for toAiSdkTools: where the tools come from, plus how each call
 * gets its context.
 *
 * **Warning: the context decides who the caller is.** With `context` or
 * `createContext` alone, the toolset runs every call as the caller it was
 * built for. Never cache one toolset and share it across users or requests:
 * every user would act as the first one. Build the toolset per request
 * (`toAiSdkTools({ ..., context: ctxForThisRequest })`), or pass
 * `createCallContext` to resolve the caller on every call.
 */
export type AiSdkToolsOptions<TRouter extends AnyRouter, Ctx> = ToolSource<TRouter, Ctx> & {
  /**
   * Use this context instead of calling `createContext`. It decides which
   * tools are listed and, without `createCallContext`, runs every call.
   */
  context?: Ctx;
  /**
   * Build the context for each tool call instead of reusing the toolset's.
   * Runs once per `execute`, so a session revoked mid-conversation is seen
   * on the next call.
   *
   * **Warning:** the tool LIST is still computed once, from `context` or
   * `createContext`, when the toolset is built. The model sees the names and
   * schemas visible to that build-time context, so build it with the least
   * privileged caller who should see them. Policy and middleware run again
   * with the per-call context on every call: a caller with fewer rights gets
   * `NOT_FOUND` or `UNAUTHORIZED` results, never the build-time caller's
   * rights. Only derive identity from trusted server-side data (a session
   * you looked up, `toolsContext` you set); never from `options.messages`,
   * which the model and the user control.
   *
   * If it throws, the call is not run and the model gets
   * `{ error: { code: "UNAUTHORIZED" } }`; the thrown error is not exposed.
   */
  createCallContext?: (call: AiSdkToolCall) => Ctx | Promise<Ctx>;
  /** Receives progress events emitted via ctx.mcp.progress. */
  onProgress?: (event: { progress: number; total?: number; message?: string }) => void;
};

const AI_SDK_TRANSPORT: TransportInfo = { transport: "ai-sdk" };

const CALL_CONTEXT_FAILED: ToolCallResult = {
  ok: false,
  error: { code: "UNAUTHORIZED", message: "Tool call context could not be built." },
  durationMs: 0,
};

/**
 * Convert the router's exposed procedures into an AI SDK `ToolSet`.
 *
 * - Tools are policy-filtered: only tools visible to the resolved context
 *   are included.
 * - The `inputSchema` is the procedure's own JSON Schema (converted from
 *   Zod). The AI SDK does not validate raw JSON Schemas; validation happens
 *   in tRPC when the caller runs, so invalid input comes back as a
 *   structured error result the model can read and retry.
 * - Success returns the procedure's data as-is; failures return
 *   `{ error: { code, message } }` (sanitized) instead of throwing, so the
 *   model can recover.
 *
 * **Warning:** without `createCallContext`, every call runs with the context
 * the toolset was built with. Do not share one toolset across users; see
 * {@link AiSdkToolsOptions}.
 *
 * Verified against ai@7.0.161: `tool({ inputSchema, execute })`,
 * `jsonSchema()`, `ToolSet`, `ToolExecutionOptions` (`toolCallId`,
 * `messages`, `abortSignal`, `context` from `toolsContext[toolName]`), and
 * `MockLanguageModelV4` (LanguageModelV4 spec: finishReason is `{ unified, raw }`).
 */
export async function toAiSdkTools<TRouter extends AnyRouter, Ctx>(
  options: AiSdkToolsOptions<TRouter, Ctx>,
): Promise<ToolSet> {
  const registry = resolveToolRegistry<TRouter, Ctx>(options);
  const ctx = options.context ?? (await options.createContext(AI_SDK_TRANSPORT));
  const visible = await registry.list(ctx);
  const { onProgress, createCallContext } = options;

  const toolSet: ToolSet = {};
  for (const def of visible) {
    // The AI SDK has no durable tasks: "required" task tools would hold the
    // model loop open, so they are not offered. "optional" ones run normally.
    if (def.task === "required") continue;
    const toolName = def.name;
    toolSet[toolName] = tool({
      description: def.description,
      // ai's jsonSchema() types the parameter as JSONSchema7; our JsonSchema
      // is a structural superset of what we emit (object schemas).
      inputSchema: jsonSchema(def.inputSchema as unknown as Parameters<typeof jsonSchema>[0]),
      execute: async (input: unknown, executeOptions: ToolExecutionOptions<unknown>) => {
        let callCtx = ctx;
        if (createCallContext !== undefined) {
          try {
            callCtx = await createCallContext({ toolName, options: executeOptions });
          } catch {
            // Fail closed and say nothing about why: the error may carry
            // session or database details.
            return toModelResult(CALL_CONTEXT_FAILED);
          }
        }
        const callOptions: CallOptions = {
          transport: "ai-sdk",
          ...(executeOptions.abortSignal !== undefined
            ? { signal: executeOptions.abortSignal }
            : {}),
          ...(onProgress !== undefined ? { onProgress } : {}),
        };
        return toModelResult(await registry.call(toolName, input, callCtx, callOptions));
      },
    });
  }
  return toolSet;
}

function toModelResult(result: ToolCallResult): unknown {
  if (result.ok) return result.data ?? null;
  return { error: { code: result.error.code, message: result.error.message } };
}
