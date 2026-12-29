/**
 * The demo backend's HTTP surface (API.md Part 2).
 *
 *   /api/auth/*            Better Auth (sign-in, sessions, organizations)
 *   /trpc                  the app router for human clients
 *   /mcp                   MCP Streamable HTTP (both protocol eras, durable tasks)
 *   /api/tools ...         playground REST (policy-filtered, logged)
 *   /api/tasks ...         durable tasks for the playground
 *   /api/chat              AI SDK chat with the same tools
 *   /health                liveness and readiness
 */

import { Readable } from "node:stream";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { toAiSdkTools } from "@trpc-mcp/ai-sdk";
import { principalKey, TaskQuotaExceededError, type ToolRegistry } from "@trpc-mcp/core";
import { createHttpHandler } from "@trpc-mcp/mcp";
import { convertToModelMessages, stepCountIs, streamText, type UIMessage } from "ai";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import express, {
  type Express,
  type Request as ExpressRequest,
  type Response as ExpressResponse,
} from "express";
import { auth } from "./auth.js";
import { selectChatModel } from "./chat-provider.js";
import { contextFromHeaders, taskPrincipal, type AppContext } from "./context.js";
import { pool } from "./db/client.js";
import { env } from "./env.js";
import { redis, registry, taskExecutor, taskStore } from "./infra.js";
import { appRouter, type AppRouter } from "./router.js";
import {
  latencyStats,
  listToolCalls,
  logToolCall,
  usageStats,
  type ToolCallRow,
  type ToolCallSource,
} from "./tool-log.js";

export interface AppEvents {
  toolCall(organizationId: string, row: ToolCallRow): void;
}

function toFetchRequest(req: ExpressRequest): Request {
  const url = new URL(req.originalUrl, `http://${req.headers.host ?? "localhost"}`);
  return new Request(url, {
    method: req.method,
    headers: fromNodeHeaders(req.headers),
    body:
      req.method === "GET" || req.method === "HEAD"
        ? undefined
        : (Readable.toWeb(req) as unknown as ReadableStream),
    duplex: "half",
  });
}

async function sendResponse(response: Response, res: ExpressResponse): Promise<void> {
  res.status(response.status);
  response.headers.forEach((value, key) => res.setHeader(key, value));
  if (response.body === null) {
    res.end();
    return;
  }
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    res.write(value);
  }
  res.end();
}

/** Wrap an async handler: errors become a generic 500 (never details). */
const handle =
  (fn: (req: ExpressRequest, res: ExpressResponse, ctx: AppContext) => Promise<void>) =>
  (req: ExpressRequest, res: ExpressResponse): void => {
    void (async () => {
      const ctx = await contextFromHeaders(fromNodeHeaders(req.headers));
      await fn(req, res, ctx);
    })().catch((err: unknown) => {
      console.warn("[backend] request failed:", err instanceof Error ? err.message : "unknown");
      if (!res.headersSent) res.status(500).json({ error: "Internal error." });
      else res.end();
    });
  };

const requireOrg = (
  ctx: AppContext,
  res: ExpressResponse,
): ctx is AppContext & { organizationId: string } => {
  if (ctx.user === null) {
    res.status(401).json({ error: "Sign in first." });
    return false;
  }
  if (ctx.organizationId === null) {
    res.status(403).json({ error: "Join an organization first." });
    return false;
  }
  return true;
};

export function createApp(events: AppEvents): Express {
  const app: Express = express();
  // A real model when ANTHROPIC_API_KEY or OPENAI_API_KEY is set, else the scripted one.
  const chat = selectChatModel();
  console.warn(`[backend] chat model: ${chat.provider} (${chat.modelId})`);

  // Better Auth reads the raw body itself: mount before express.json().
  app.all("/api/auth/{*splat}", toNodeHandler(auth));

  // Call log: every MCP and chat call is written to tool_calls (I/O only with
  // LOG_TOOL_IO=1) and pushed to the organization's live log.
  const logged = (source: ToolCallSource): ToolRegistry<AppRouter, AppContext> => ({
    ...registry,
    async call(name, input, ctx, opts) {
      const result = await registry.call(name, input, ctx, opts);
      if (ctx.organizationId !== null) {
        events.toolCall(ctx.organizationId, await logToolCall(ctx, source, name, input, result));
      }
      return result;
    },
  });
  const chatRegistry = logged("chat");

  // The shared, traced registry: MCP calls produce trpc-mcp.tool.call spans.
  const mcpHandler = createHttpHandler<AppRouter, AppContext>({
    registry: logged("mcp-http"),
    name: "trpc-mcp-demo",
    version: "0.1.0",
    instructions:
      "Demo organization tools. Authenticate with Authorization: Bearer <session token>.",
    // createContext authenticates the bearer token / cookie via Better Auth.
    auth: "custom",
    // DNS-rebinding protection. The playground's rewrites send the backend's own
    // name as Host: "backend" in docker compose, "localhost" in development.
    allowedHosts: ["localhost", "127.0.0.1", "[::1]", "backend"],
    // Browsers may call /mcp from loopback pages and from the playground's origin.
    allowedOrigins: ["localhost", "127.0.0.1", "[::1]", new URL(env.publicUrl).hostname],
    createContext: async (info) =>
      info.transport === "http"
        ? contextFromHeaders(info.request.headers)
        : contextFromHeaders(new Headers()),
    tasks: {
      store: taskStore,
      executor: taskExecutor,
      principal: taskPrincipal,
      pollIntervalMs: 500,
    },
  });
  app.all("/mcp", (req, res) => {
    void (async () => {
      await sendResponse(await mcpHandler(toFetchRequest(req)), res);
    })().catch(() => {
      if (!res.headersSent) res.status(500).end();
    });
  });

  app.use(express.json({ limit: "256kb" }));

  app.use(
    "/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext: ({ req }) => contextFromHeaders(fromNodeHeaders(req.headers)),
    }),
  );

  app.get("/health", (_req, res) => {
    void Promise.all([pool.query("select 1"), redis.ping()])
      .then(() => res.json({ ok: true }))
      .catch(() => res.status(503).json({ ok: false }));
  });

  app.get(
    "/api/me",
    handle(async (_req, res, ctx) => {
      res.json({ user: ctx.user, organizationId: ctx.organizationId, role: ctx.role });
    }),
  );

  app.get(
    "/api/tools",
    handle(async (_req, res, ctx) => {
      const tools = await registry.list(ctx);
      res.json({
        tools: tools.map((t) => ({
          name: t.name,
          description: t.description,
          type: t.type,
          inputSchema: t.inputSchema,
          annotations: t.annotations,
          task: t.task ?? null,
        })),
      });
    }),
  );

  app.post(
    "/api/tools/:name/call",
    handle(async (req, res, ctx) => {
      const name = String(req.params.name);
      const input: unknown = (req.body as { input?: unknown } | undefined)?.input ?? {};
      const result = await registry.call(name, input, ctx, { transport: "playground" });
      if (ctx.organizationId !== null) {
        events.toolCall(
          ctx.organizationId,
          await logToolCall(ctx, "playground", name, input, result),
        );
      }
      res.json(result);
    }),
  );

  app.get(
    "/api/tool-calls",
    handle(async (req, res, ctx) => {
      if (!requireOrg(ctx, res)) return;
      const q = req.query as Record<string, string | undefined>;
      res.json(
        await listToolCalls(ctx.organizationId, {
          ...(q.tool !== undefined ? { tool: q.tool } : {}),
          ...(q.status !== undefined ? { status: q.status } : {}),
          ...(q.cursor !== undefined ? { cursor: q.cursor } : {}),
        }),
      );
    }),
  );

  app.get(
    "/api/stats/latency",
    handle(async (_req, res, ctx) => {
      if (!requireOrg(ctx, res)) return;
      res.json({ tools: await latencyStats(ctx.organizationId) });
    }),
  );

  app.get(
    "/api/stats/usage",
    handle(async (_req, res, ctx) => {
      if (!requireOrg(ctx, res)) return;
      res.json({ buckets: await usageStats(ctx.organizationId) });
    }),
  );

  // Durable tasks for the playground: the same store and workers as MCP.
  app.post(
    "/api/tasks",
    handle(async (req, res, ctx) => {
      const body = (req.body ?? {}) as { tool?: unknown; input?: unknown };
      const principal = taskPrincipal(ctx);
      const def =
        typeof body.tool === "string" ? await registry.resolve(body.tool, ctx) : undefined;
      if (principal === undefined) {
        res.status(401).json({ error: "Sign in first." });
        return;
      }
      if (def === undefined || def.task === undefined) {
        res.status(404).json({ error: "Tool not found." });
        return;
      }
      let task: Awaited<ReturnType<typeof taskStore.create>>;
      try {
        task = await taskStore.create({
          tool: def.name,
          toolType: def.type,
          input: body.input ?? {},
          principal,
          ttlMs: 60 * 60 * 1000,
          pollIntervalMs: 500,
        });
      } catch (error) {
        // The per-user quota (10 working tasks by default): a fixed, safe message.
        if (error instanceof TaskQuotaExceededError) {
          res.status(429).json({ error: error.message });
          return;
        }
        throw error;
      }
      await taskExecutor.submit(task.taskId).catch(() => undefined); // the reconciler retries
      res.status(202).json(task);
    }),
  );

  app.get(
    "/api/tasks/:id",
    handle(async (req, res, ctx) => {
      const principal = taskPrincipal(ctx);
      const task =
        principal === undefined
          ? undefined
          : await taskStore.get(String(req.params.id), principalKey(principal));
      if (task === undefined) res.status(404).json({ error: "Task not found." });
      else res.json(task);
    }),
  );

  app.post(
    "/api/tasks/:id/cancel",
    handle(async (req, res, ctx) => {
      const principal = taskPrincipal(ctx);
      const ok =
        principal !== undefined &&
        (await taskStore.cancel(String(req.params.id), principalKey(principal)));
      if (!ok) res.status(404).json({ error: "Task not found." });
      else res.status(202).json({ ok: true });
    }),
  );

  app.post(
    "/api/chat",
    handle(async (req, res, ctx) => {
      if (!requireOrg(ctx, res)) return;
      const messages = ((req.body ?? {}) as { messages?: UIMessage[] }).messages ?? [];
      // Per request, from the shared traced registry: chat calls are traced
      // and land in the call log with their real result and duration.
      const tools = await toAiSdkTools<AppRouter, AppContext>({
        registry: chatRegistry,
        createContext: () => ctx,
      });
      const result = streamText({
        model: chat.model,
        system: "You are the demo organization assistant. Use the tools you are given.",
        messages: await convertToModelMessages(messages),
        tools,
        stopWhen: stepCountIs(3),
      });
      result.pipeUIMessageStreamToResponse(res);
    }),
  );

  return app;
}
