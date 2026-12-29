# Quickstart

```bash
pnpm add @trpc-mcp/core @trpc-mcp/mcp @modelcontextprotocol/server @trpc/server zod
pnpm add -D tsx
```

Requires Node 22 or later. The snippets are ES modules (top-level `await`): set `"type": "module"` in your `package.json`.

Mark the procedures agents may call:

```ts
// router.ts
import { initTRPC } from "@trpc/server";
import { z } from "zod";
import type { McpMeta } from "@trpc-mcp/core";

const t = initTRPC.context<{ userId: string | null }>().meta<McpMeta>().create();

export const appRouter = t.router({
  searchNotes: t.procedure
    .meta({ mcp: { expose: true, description: "Search notes by keyword" } })
    .input(z.object({ query: z.string().min(1) }))
    .query(({ input }) => [{ id: "1", title: `Result for ${input.query}` }]),
});
```

Serve them over stdio:

```ts
// mcp-server.ts
import { serveStdio } from "@trpc-mcp/mcp";
import { appRouter } from "./router";

await serveStdio({
  router: appRouter,
  name: "my-app",
  version: "1.0.0",
  createContext: async () => ({ userId: process.env.USER_ID ?? null }),
});
```

Try it with the MCP Inspector:

```bash
npx @modelcontextprotocol/inspector tsx mcp-server.ts
```

`serveStdio` answers both 2025-era clients (`initialize` handshake) and 2026-07-28 clients (per-request envelope). The same snippet is compiled and tested in `examples/quickstart`.

## Over HTTP

```ts
import { createHttpHandler } from "@trpc-mcp/mcp";

const handler = createHttpHandler({
  router: appRouter,
  name: "my-app",
  version: "1.0.0",
  // Required. "custom": createContext authenticates each request. "none": deliberately open.
  auth: "custom",
  createContext: async (info) => {
    const token = info.transport === "http" ? info.request.headers.get("authorization") : null;
    return { userId: await verify(token) };
  },
});
// (req: Request) => Promise<Response>: Hono, Next.js route handlers, Bun, Deno, Workers, Express via an adapter.
```

By default the handler only answers requests whose `Host` header names `localhost`, `127.0.0.1` or `[::1]`, and whose `Origin`, when a browser sends one, does too. Anything else gets HTTP 403: that is the MCP spec's defence against DNS rebinding. When you deploy, list your names with `allowedHosts` and `allowedOrigins` (see [Recipes](/recipes)).

Next: [Concepts](/concepts), [Durable tasks](/durable-tasks).
