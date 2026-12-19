# Recipes

## Authenticate MCP over HTTP with Better Auth

Enable the `bearer()` plugin, then build the context from the request headers. MCP clients send `Authorization: Bearer <session token>` (the `set-auth-token` header of sign-in).

```ts
const handler = createHttpHandler({
  router, name: "app", version: "1.0.0",
  auth: "custom", // createContext below authenticates every request
  createContext: async (info) => {
    const session = info.transport === "http" ? await auth.api.getSession({ headers: info.request.headers }) : null;
    return { user: session?.user ?? null };
  },
});
```

`auth` is required. `"custom"` states that `createContext` authenticates; `"none"` declares a deliberately open endpoint. The handler never authenticates by itself, and a missing value throws when the handler is created.

Full example: `examples/backend/src/context.ts`.

## Show tools by role

```ts
const VISIBILITY = { notes_search: ["owner", "admin", "member", "viewer"], notes_delete: ["owner", "admin"] };
createToolRegistry({ router, createContext, policy: (ctx, tool) => VISIBILITY[tool.name]?.includes(ctx.role) ?? false });
```

Keep the same checks in middleware: policy only hides.

## Hono, Next.js, Express

```ts
// Hono
app.all("/mcp", (c) => handler(c.req.raw));

// Next.js route handler (app/mcp/route.ts)
export const POST = handler;
export const GET = handler;
export const DELETE = handler;
```

Express needs a small Node-to-fetch adapter; see `examples/http-express/server.ts`.

Each of the three examples also has an in-memory durable task (`report`) and tests that drive it with a 2026-07-28 SDK client: one user's task id gets `-32602` (the unknown-task answer) for every other user.

## AI SDK chat with the same tools

```bash
pnpm add @trpc-mcp/ai-sdk ai   # ai 7 requires Node 22+
```

```ts
import { toAiSdkTools } from "@trpc-mcp/ai-sdk";
import { convertToModelMessages, streamText } from "ai";

const tools = await toAiSdkTools({ router, createContext, context: ctx }); // per request
const result = streamText({ model, tools, messages: await convertToModelMessages(messages) });
result.pipeUIMessageStreamToResponse(res);
```

> **Warning:** the toolset runs every call as the context it was built with. Never cache one toolset and share it across users or requests: every user would act as the first one. Build it per request as above.

To build the context per tool call (for example, to re-check a session that may be revoked during a long agent loop), add `createCallContext`:

```ts
const tools = await toAiSdkTools({
  registry, createContext, context: ctx,              // ctx decides which tools are LISTED
  createCallContext: () => contextFromHeaders(req.headers), // runs once per tool call
});
```

- The tool list is still computed once from `context`. Policy and middleware run again with the per-call context, so a caller with fewer rights gets `NOT_FOUND` or `UNAUTHORIZED` results, but the model has already seen the names and schemas. Build the toolset with the least privileged caller who should see them.
- Derive identity from trusted server-side data only (the request's session, or AI SDK `toolsContext` you set). Never from the chat messages: the model and the user control them.
- If `createCallContext` throws, the tool does not run and the model gets `UNAUTHORIZED` without the error's details.

Tools with `task: "required"` are not offered to the AI SDK.

## Durable report generation with BullMQ

See [Durable tasks](/durable-tasks) and `examples/bullmq-jobs`.

## Tracing

```ts
import { withTracing } from "@trpc-mcp/otel";
const traced = withTracing(createToolRegistry({ router, createContext }));
```

One span per call (`trpc-mcp.tool.call`) with tool name, path, type, transport and result. Inputs and outputs are not recorded unless `recordIo: true`. See [Observability](/observability).
