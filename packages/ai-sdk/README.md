# @trpc-mcp/ai-sdk

Expose your existing tRPC router to Vercel AI SDK agents, with the same auth and middleware. `toAiSdkTools()` returns the router's exposed, policy-visible procedures as a `ToolSet`; every call goes through `createCaller`. Errors come back as structured results the model can recover from.

**Warning:** a toolset runs every call as the context it was built with. Build it per request, never share one across users, or pass `createCallContext` to build the context on every tool call.

Peer: `ai` ^7.

## First release: 0.1.0

- `toAiSdkTools` for `ai` 7: the policy-visible tools as a `ToolSet`, with `createCallContext` to build the context on every tool call.
- Durable tasks (experimental in `@trpc-mcp/core` and `@trpc-mcp/mcp`) are not offered as tasks here: tools with `task: "required"` are left out, and tools with `task: "optional"` run as normal calls.

Docs: see the repository README and API.md.
