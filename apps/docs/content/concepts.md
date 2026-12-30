# Concepts

## The registry

`createToolRegistry({ router, createContext, policy? })` reads the router once at startup. Every procedure with `meta.mcp.expose === true` becomes a tool. Names come from the path (`notes.search` becomes `notes_search`); collisions and invalid names fail at startup. Input JSON Schemas come from the procedure's Zod parsers (v3 and v4).

Every transport (MCP stdio, MCP HTTP, AI SDK, task workers) calls `registry.call(name, input, ctx)`, which runs the procedure through `router.createCaller(ctx)`. Your tRPC middleware and validation run exactly as for a human client.

## Exposure, policy and authorization

- **Exposure** is opt-in per procedure. Mutations are never exposed implicitly.
- **Policy** (`policy(ctx, tool) => boolean`) decides visibility per caller. It runs on `list` and again on every `call`. Unknown and hidden tools get the identical `NOT_FOUND` result.
- **Authorization** stays in tRPC middleware. Policy is a visibility filter, never a replacement.
- **Context** decides who the caller is. It is built once per stdio connection, once per HTTP request, and once per `toAiSdkTools()` toolset (or once per tool call with `createCallContext`). **A toolset built for one user must never serve another**: see the [AI SDK recipe](/recipes).

## Errors

Tool failures are results, not exceptions: `{ ok: false, error: { code, message } }`, rendered for MCP as `isError: true`. Codes: `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `TIMEOUT`, `CANCELLED`, `TOO_MANY_REQUESTS`, `INTERNAL`. Messages from `TRPCError`s you throw on purpose are kept (`TOO_MANY_REQUESTS` included, so a rate limit in your middleware reaches the agent as a retryable error); anything else becomes a generic `INTERNAL`. Stacks and causes never leave the process.

## Long-running calls

Every call gets `ctx.mcp`:

- `ctx.mcp.progress(value, total?, message?)` sends `notifications/progress` (MCP) or calls `onProgress` (AI SDK).
- `ctx.mcp.signal` aborts on client cancellation or `meta.mcp.timeoutMs`.

For work that should outlive the connection, use [durable tasks](/durable-tasks).

## Protocol eras

The MCP TypeScript SDK 2.x speaks two protocol eras. `serveStdio` and `createHttpHandler` serve both from one endpoint:

| | 2025-era | 2026-07-28 |
|---|---|---|
| Handshake | `initialize` | per-request `_meta` envelope, `server/discover` |
| Cancel over HTTP | `notifications/cancelled` (not delivered to a stateless server) | close the request's stream |
| Durable tasks | not available | MCP Tasks extension |

## Type inference

Wrap exposed procedures with `mcpProcedure()` to get a union of tool names and typed inputs for `callTool(registry, name, input, ctx)`. Typos fail at compile time.
