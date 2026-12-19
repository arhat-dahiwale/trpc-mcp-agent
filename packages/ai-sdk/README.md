# @trpc-mcp/ai-sdk

`toAiSdkTools()`: the router's exposed, policy-visible procedures as a Vercel AI SDK `ToolSet`. Errors come back as structured results the model can recover from.

**Warning:** a toolset runs every call as the context it was built with. Build it per request, never share one across users, or pass `createCallContext` to build the context on every tool call.

Peer: `ai` ^7.

Docs: see the repository README and API.md.
