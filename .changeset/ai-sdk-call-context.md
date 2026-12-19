---
"@trpc-mcp/ai-sdk": minor
---

`toAiSdkTools` accepts `createCallContext(call)` to build the context once per tool call (API review finding 7).

- `call` is `{ toolName, options }`, where `options` is the AI SDK's `ToolExecutionOptions` (`toolCallId`, `messages`, `abortSignal`, and `context` from `toolsContext[toolName]`). New exported type `AiSdkToolCall`.
- The tool list is still computed once from `context` or `createContext`. Policy and middleware run again with the per-call context on every call.
- If `createCallContext` throws, the procedure does not run and the model gets `{ error: { code: "UNAUTHORIZED" } }` without the error's details.
- TSDoc and docs now warn that a toolset built without `createCallContext` runs every call as one caller and must not be shared across users.
