/**
 * Landing page content.
 *
 * The quickstart snippets are copied verbatim from the root README —
 * `content.test.ts` asserts they never drift from the documentation.
 */

export const GITHUB_URL = "https://github.com/arhat-dahiwale/trpc-mcp-agent";
export const GITHUB_BLOB_URL = `${GITHUB_URL}/blob/main`;

// The README's opening sentence, word for word (content.test.ts checks it).
export const HERO_HEADLINE =
  "Expose your existing tRPC router to agents, with the same auth and middleware";

export const HERO_TAGLINE =
  "Claude, Cursor, any MCP client and the Vercel AI SDK call your procedures through createCaller, so the middleware, auth and Zod validation your users go through apply to agents too. Experimental: durable tasks on the standard MCP Tasks extension.";

// Both README install lines: tRPC and Zod are peers, and the Inspector command needs tsx.
export const INSTALL_COMMAND =
  "pnpm add @trpc-mcp/core @trpc-mcp/mcp @modelcontextprotocol/server @trpc/server zod\npnpm add -D tsx";

// Copied from the README quickstart, like the snippets (content.test.ts checks it).
export const REQUIREMENTS =
  'Requires Node 22 or later. The snippets are ES modules (top-level `await`): set `"type": "module"` in your `package.json`.';

export const ROUTER_SNIPPET = `// router.ts
import { initTRPC } from "@trpc/server";
import { z } from "zod";
import type { McpMeta } from "@trpc-mcp/core";

const t = initTRPC.context<{ userId: string | null }>().meta<McpMeta>().create();

export const appRouter = t.router({
  searchNotes: t.procedure
    .meta({ mcp: { expose: true, description: "Search notes by keyword" } })
    .input(z.object({ query: z.string().min(1) }))
    .query(({ input }) => [{ id: "1", title: \`Result for \${input.query}\` }]),
});`;

export const MCP_SERVER_SNIPPET = `// mcp-server.ts
import { serveStdio } from "@trpc-mcp/mcp";
import { appRouter } from "./router";

await serveStdio({
  router: appRouter,
  name: "my-app",
  version: "1.0.0",
  createContext: async () => ({ userId: process.env.USER_ID ?? null }),
});`;

export const INSPECTOR_COMMAND = "npx @modelcontextprotocol/inspector tsx mcp-server.ts";

export type Feature = {
  icon: "shield" | "lock" | "braces" | "progress" | "activity" | "terminal";
  title: string;
  body: string;
};

export const FEATURES: readonly Feature[] = [
  {
    icon: "shield",
    title: "Opt-in exposure & safety model",
    body: "Nothing is visible to agents until a procedure sets meta.mcp.expose. Hidden tools cannot be listed or called — denials are indistinguishable from unknown tools.",
  },
  {
    icon: "lock",
    title: "Auth via your existing middleware",
    body: "Tool calls run through createCaller, so your tRPC middleware, auth, and validation stay the single permission system. No parallel auth to maintain.",
  },
  {
    icon: "braces",
    title: "Zod v3 & v4 to JSON Schema",
    body: "The parsers you already wrote become MCP tool definitions on both Zod lines — input and output schemas included, no duplication.",
  },
  {
    icon: "progress",
    title: "Progress, cancellation & timeouts",
    body: "Long-running tools stream notifications/progress, clients can cancel mid-call, and timeouts bound runaway work. BullMQ recipes included.",
  },
  {
    icon: "activity",
    title: "OpenTelemetry tracing",
    body: "withTracing() wraps the registry with a span on every tool call. Inputs and outputs are never recorded unless you explicitly opt in.",
  },
  {
    icon: "terminal",
    title: "Typed tool names",
    body: "mcpProcedure brands exposed procedures, so callTool() rejects typos and wrong inputs at compile time — the tool name union comes straight from your router.",
  },
] as const;

export type Pkg = { name: string; purpose: string };

export const PACKAGES: readonly Pkg[] = [
  {
    name: "@trpc-mcp/core",
    purpose:
      "Router introspection, Zod to JSON Schema, tool registry, policy filtering, invocation",
  },
  {
    name: "@trpc-mcp/mcp",
    purpose: "MCP server adapter (stdio + Streamable HTTP)",
  },
  {
    name: "@trpc-mcp/ai-sdk",
    purpose: "Vercel AI SDK tool() adapter",
  },
  {
    name: "@trpc-mcp/otel",
    purpose: "OpenTelemetry spans for tool calls (API only)",
  },
  {
    name: "@trpc-mcp/tasks-bullmq",
    purpose: "Restart-safe durable tasks: Redis task store + BullMQ executor",
  },
] as const;

/**
 * The README's "How this differs" section. Every string is copied from it
 * (inline-code ticks dropped); content.test.ts checks that they still match.
 */
export const DIFFERS_INTRO =
  "Other projects overlap with this one, and durable MCP tasks are not new.";
export const DIFFERS_SOURCE =
  "Here is what each one does, from its README (read on 2026-12-29), and where this project differs";
export const DIFFERS_IN_SHORT =
  "In short: pick this project when your API is a tRPC router and agents should go through the same permission checks as your users.";

export type Alternative = {
  name: string;
  url: string;
  version: string;
  /** Follows the project name: "<name> <does>". */
  does: string;
  differs: string;
};

export const ALTERNATIVES: readonly Alternative[] = [
  {
    name: "trpc-to-mcp",
    url: "https://github.com/iboughtbed/trpc-to-mcp",
    version: "2.1.0",
    does: "also turns the tRPC procedures you choose into MCP tools on MCP SDK v2 and runs your middleware on every call, over stdio or HTTP and through Vercel's mcp-handler.",
    differs:
      "Its README describes no per-caller tool policy, no error sanitization and no tasks. This project has those, plus an AI SDK adapter, typed tool names and tracing, but takes Zod schemas only (or your own convertSchema) and returns results as JSON text and structured content.",
  },
  {
    name: "@upstash/mcp-toolkit",
    url: "https://github.com/upstash/agentkit/tree/main/packages/mcp-toolkit",
    version: "0.3.1",
    does: "runs long tools as MCP tasks on the official SDK, in memory or durably on Upstash Redis with QStash or Workflow. Clients without the Tasks extension get a task id and task_status and task_cancel tools, and a task can ask the user a question.",
    differs:
      'Here, tools come from your router, tasks live in your own Redis and run on BullMQ workers, and a task never runs twice. Clients without the extension wait for the result (task: "optional") or are refused ("required"), and a task cannot ask the user anything.',
  },
  {
    name: "mcp-durable-tasks",
    url: "https://github.com/AndresSaa/mcp-durable-tasks",
    version: "0.6.1",
    does: "implements the server side of the Tasks extension, with task state in a write-ahead log or node:sqlite, so tasks/get still answers after a restart.",
    differs:
      'Here, the adapter brings the transport and runs your tRPC middleware as the auth, and the work runs on BullMQ workers in other processes under a lease: a task whose worker dies settles failed ("Task interrupted") and is never run twice.',
  },
] as const;

export const PIPELINE: readonly { title: string; sub: string }[] = [
  { title: "MCP client", sub: "Claude, Cursor, any agent" },
  { title: "AI SDK app", sub: "streamText · generateText" },
  { title: "@trpc-mcp/core", sub: "registry · policy · schemas" },
  { title: "your tRPC router", sub: "middleware → procedure" },
] as const;
