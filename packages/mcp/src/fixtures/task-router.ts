/**
 * Test fixture for durable-task contract tests: tools in each task mode,
 * with gates the test opens to control when a procedure finishes.
 */

import { initTRPC, TRPCError } from "@trpc/server";
import { z } from "zod";
import type { McpMeta, McpToolContext, TaskPrincipal } from "@trpc-mcp/core";

export interface TaskTestContext {
  user: string | null;
  mcp?: McpToolContext;
}

const gates = new Map<string, () => void>();
export const waitingOn = (key: string): boolean => gates.has(key);
export async function openGate(key: string): Promise<void> {
  for (let i = 0; i < 400 && !gates.has(key); i++) await new Promise((r) => setTimeout(r, 5));
  gates.get(key)?.();
  gates.delete(key);
}
const gate = (key: string, signal?: AbortSignal, honour = true) =>
  new Promise<void>((resolve, reject) => {
    gates.set(key, resolve);
    if (honour) {
      signal?.addEventListener(
        "abort",
        () => {
          gates.delete(key);
          reject(new TRPCError({ code: "CLIENT_CLOSED_REQUEST", message: "stopped" }));
        },
        { once: true },
      );
    }
  });

const t = initTRPC.context<TaskTestContext>().meta<McpMeta>().create();
const authed = t.procedure.use(({ ctx, next }) => {
  if (ctx.user === null) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in first." });
  return next();
});

export const taskRouter = t.router({
  report: authed
    .meta({ mcp: { expose: true, description: "Long report", task: "optional" } })
    .input(z.object({ key: z.string(), honour: z.boolean().default(true) }))
    .mutation(async ({ input, ctx }) => {
      await gate(input.key, ctx.mcp?.signal, input.honour);
      return { report: input.key, by: ctx.user };
    }),
  lookup: authed
    .meta({ mcp: { expose: true, description: "Task-only lookup", task: "required" } })
    .input(z.object({ q: z.string() }))
    .query(({ input }) => ({ found: input.q })),
  boom: authed
    .meta({ mcp: { expose: true, description: "Always fails", task: "optional" } })
    .query(() => {
      throw new TRPCError({ code: "FORBIDDEN", message: "Not for you." });
    }),
  leak: authed
    .meta({ mcp: { expose: true, description: "Raw internal error", task: "optional" } })
    .query(() => {
      throw new Error("postgres://admin:hunter2@db.internal/prod");
    }),
  plain: t.procedure
    .meta({ mcp: { expose: true, description: "No task mode" } })
    .query(() => "plain"),
  secret: authed
    .meta({ mcp: { expose: true, description: "Hidden by policy", task: "required" } })
    .query(() => "secret"),
});

export type TaskRouter = typeof taskRouter;

export const taskPrincipal = (ctx: TaskTestContext): TaskPrincipal | undefined =>
  ctx.user === null ? undefined : { id: ctx.user };

export const taskContextFromPrincipal = (p: TaskPrincipal): TaskTestContext => ({ user: p.id });

/** `secret` is visible to admins only. */
export const taskPolicy = (ctx: TaskTestContext, tool: { name: string }): boolean =>
  tool.name !== "secret" || ctx.user === "admin";
