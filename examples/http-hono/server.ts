/**
 * Hono example: mount the fetch-style MCP handler at POST /mcp.
 *
 * Hono speaks Web Standard Request/Response, so the handler drops in
 * directly. Run with: pnpm --filter @trpc-mcp/examples-http-hono start
 *
 * `report` is a durable task (MCP Tasks extension): a 2026-07-28 client that
 * declares the extension gets a task id at once and polls it; other clients
 * wait for the result. Tasks live in memory here (not restart-safe); see
 * examples/bullmq-jobs for Redis and BullMQ.
 */

import { Hono } from "hono";
import { initTRPC, TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  createTaskRunner,
  createToolRegistry,
  InMemoryTaskStore,
  InProcessTaskExecutor,
  type McpMeta,
  type TaskPrincipal,
  type TransportInfo,
} from "@trpc-mcp/core";
import { createHttpHandler } from "@trpc-mcp/mcp";

interface ApiContext {
  userId: string | null;
}

// Demo bearer tokens. Replace with real verification in production.
const TOKENS: Record<string, string> = { "demo-token": "u-hono", "demo-token-2": "u-hono-2" };

const t = initTRPC.context<ApiContext>().meta<McpMeta>().create();

const requireUser = t.middleware(({ ctx, next }) => {
  if (ctx.userId === null) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Provide a valid bearer token." });
  }
  return next();
});

const appRouter = t.router({
  greet: t.procedure
    .meta({ mcp: { expose: true, description: "Greet a user by name" } })
    .input(z.object({ name: z.string() }))
    .query(({ input }) => `Hello, ${input.name}!`),

  addTask: t.procedure
    .use(requireUser)
    .meta({ mcp: { expose: true, description: "Add a task (auth required)" } })
    .input(z.object({ title: z.string() }))
    .mutation(({ input, ctx }) => ({ added: input.title, by: ctx.userId })),

  report: t.procedure
    .use(requireUser)
    .meta({ mcp: { expose: true, description: "Build a report (durable task)", task: "optional" } })
    .input(z.object({ title: z.string() }))
    .mutation(async ({ input, ctx }) => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return { report: input.title, by: ctx.userId };
    }),
});

async function createContext(info: TransportInfo): Promise<ApiContext> {
  if (info.transport !== "http") return { userId: null };
  const auth = info.request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  return { userId: TOKENS[token] ?? null };
}

// The task owner is the authenticated user; anonymous callers get no task.
const principal = (ctx: ApiContext): TaskPrincipal | undefined =>
  ctx.userId === null ? undefined : { id: ctx.userId };

const store = new InMemoryTaskStore();
const executor = new InProcessTaskExecutor();
// The worker rebuilds the caller's context from the stored principal.
void executor.start(
  createTaskRunner<ApiContext>({
    store,
    registry: createToolRegistry({ router: appRouter, createContext }),
    createTaskContext: (owner) => ({ userId: owner.id }),
  }),
);

export const app = new Hono();

// Context per request: read the Authorization header (simple demo auth).
const mcpHandler = createHttpHandler({
  router: appRouter,
  name: "hono-demo",
  version: "0.1.0",
  auth: "custom",
  createContext,
  tasks: { store, executor, principal },
});

// Hono handlers receive a Context; `c.req.raw` is the Web Standard Request
// the MCP transport expects. GET/DELETE are answered 405 by the handler
// itself (stateless mode has no session to stream to or terminate).
app.all("/mcp", (c) => mcpHandler(c.req.raw));

// The handler is fully fetch-style: `app.fetch` runs on Node (via
// @hono/node-server), Bun, Deno, and Cloudflare Workers unchanged. The
// vitest tests exercise it with app.request directly.
