/**
 * Restart-test fixture. ROLE=server runs the MCP HTTP endpoint (store +
 * executor submit + reconciler); ROLE=worker runs the BullMQ worker. Both
 * print `READY <port>` on stdout when serving. They are killed with SIGKILL
 * by the test, so nothing here relies on clean shutdown.
 */

import { createServer } from "node:http";
import { initTRPC, TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  createTaskRunner,
  createToolRegistry,
  startTaskReconciler,
  type McpMeta,
  type McpToolContext,
  type TaskPrincipal,
} from "@trpc-mcp/core";
import { createHttpHandler } from "@trpc-mcp/mcp";
import IORedis from "ioredis";
import { BullMqTaskExecutor, RedisTaskStore } from "../../src/index.js";

interface Ctx {
  user: string | null;
  mcp?: McpToolContext;
}

const prefix = process.env.TASKS_PREFIX ?? "restart:";
const redis = new IORedis(process.env.REDIS_URL ?? "redis://127.0.0.1:6399", {
  maxRetriesPerRequest: null,
});
redis.on("error", () => undefined);

const t = initTRPC.context<Ctx>().meta<McpMeta>().create();
const authed = t.procedure.use(({ ctx, next }) => {
  if (ctx.user === null) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in first." });
  return next();
});

/** Counts runs in Redis, then blocks until aborted. */
async function longRun(name: string, ctx: Ctx): Promise<never> {
  await redis.incr(`${prefix}runs:${name}`);
  ctx.mcp?.progress(0, 1, "running");
  return new Promise<never>((_resolve, reject) => {
    ctx.mcp?.signal.addEventListener(
      "abort",
      () => reject(new TRPCError({ code: "CLIENT_CLOSED_REQUEST", message: "stopped" })),
      { once: true },
    );
  });
}

const router = t.router({
  quick: authed
    .meta({ mcp: { expose: true, task: "required" } })
    .input(z.object({ n: z.number() }))
    .mutation(async ({ input, ctx }) => {
      await redis.incr(`${prefix}runs:quick`);
      return { doubled: input.n * 2, by: ctx.user };
    }),
  slowQuery: authed
    .meta({ mcp: { expose: true, task: "required" } })
    .query(({ ctx }) => longRun("slowQuery", ctx)),
  slowMutation: authed
    .meta({ mcp: { expose: true, task: "required" } })
    .mutation(({ ctx }) => longRun("slowMutation", ctx)),
});

const store = new RedisTaskStore({ redis, prefix });
const executor = new BullMqTaskExecutor({
  connection: redis,
  queueName: `${prefix.replace(/[^A-Za-z0-9_-]/g, "_")}queue`,
  onError: () => undefined,
});
const principal = (ctx: Ctx): TaskPrincipal | undefined =>
  ctx.user === null ? undefined : { id: ctx.user };

if (process.env.ROLE === "worker") {
  const registry = createToolRegistry<typeof router, Ctx>({
    router,
    createContext: () => ({ user: null }),
  });
  await executor.start(
    createTaskRunner<Ctx>({
      store,
      registry,
      createTaskContext: (p) => ({ user: p.id }),
      leaseMs: 1_000,
      heartbeatMs: 200,
    }),
  );
  process.stdout.write("READY 0\n");
} else {
  const handler = createHttpHandler<typeof router, Ctx>({
    router,
    name: "restart-fixture",
    version: "0.0.1",
    auth: "custom",
    createContext: async (info) => {
      const auth = info.transport === "http" ? info.request.headers.get("authorization") : null;
      return { user: auth?.startsWith("Bearer ") === true ? auth.slice(7) : null };
    },
    tasks: { store, executor, principal, pollIntervalMs: 100 },
  });
  startTaskReconciler({ store, executor, unclaimedAfterMs: 500, intervalMs: 200 });
  const server = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const response = await handler(
        new Request(new URL(req.url ?? "/", `http://${req.headers.host}`), {
          method: req.method,
          headers: new Headers(req.headers as Record<string, string>),
          body: ["GET", "HEAD"].includes(req.method ?? "") ? undefined : Buffer.concat(chunks),
        }),
      );
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    })().catch(() => {
      res.writeHead(500);
      res.end();
    });
  });
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    process.stdout.write(`READY ${port}\n`);
  });
}
