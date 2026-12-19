/**
 * Durable report generation. `reports.generate` is an ordinary tRPC
 * mutation: it does the work and reports progress. `meta.mcp.task` makes it
 * a durable task for clients that support the MCP Tasks extension: the call
 * returns a task id at once, a BullMQ worker runs the procedure, and the
 * client can disconnect and poll later, even across restarts.
 *
 * Clients without the extension (and 2025-era clients) still get today's
 * behaviour: the call waits and streams progress notifications.
 *
 * This replaces the earlier pattern where the procedure enqueued a job and
 * polled it inside the open request (lost on disconnect).
 */

import { initTRPC, TRPCError } from "@trpc/server";
import { z } from "zod";
import type { McpMeta, McpToolContext, TaskPrincipal } from "@trpc-mcp/core";

export interface JobsContext {
  userId: string | null;
  mcp?: McpToolContext;
}

const t = initTRPC.context<JobsContext>().meta<McpMeta>().create();

const requireUser = t.middleware(({ ctx, next }) => {
  if (!ctx.userId) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Set MCP_USER_ID to generate reports." });
  }
  return next({ ctx: { ...ctx, userId: ctx.userId } });
});

/** Rendering speed, ms per page. Small by default so tests run fast. */
const PAGE_MS = Number(process.env.REPORT_PAGE_MS ?? 30);

export const jobsRouter = t.router({
  reports: t.router({
    generate: t.procedure
      .use(requireUser)
      .meta({
        mcp: {
          expose: true,
          description: "Generate a report for a date range (durable task when supported)",
          task: "optional",
          timeoutMs: 120_000,
        },
      })
      .input(
        z.object({
          from: z.string().date(),
          to: z.string().date(),
          format: z.enum(["csv", "pdf"]).default("csv"),
          pages: z.number().int().min(1).max(50).default(5),
        }),
      )
      .mutation(async ({ input, ctx }) => {
        for (let page = 1; page <= input.pages; page++) {
          if (ctx.mcp?.signal.aborted === true) {
            throw new TRPCError({ code: "CLIENT_CLOSED_REQUEST", message: "Report cancelled." });
          }
          ctx.mcp?.progress(page, input.pages, `rendering page ${page}/${input.pages}`);
          await new Promise((r) => setTimeout(r, PAGE_MS));
        }
        const id = globalThis.crypto.randomUUID().slice(0, 8);
        return {
          url: `https://files.example.test/reports/${ctx.userId}/${input.from}_${input.to}_${id}.${input.format}`,
          pages: input.pages,
        };
      }),
  }),
});

export type JobsRouter = typeof jobsRouter;

/** Stored with each task: the user id only, never a token. */
export const taskPrincipal = (ctx: JobsContext): TaskPrincipal | undefined =>
  ctx.userId ? { id: ctx.userId } : undefined;

/** Rebuilds a worker context from the stored principal (a real app would reload the user). */
export const taskContext = (principal: TaskPrincipal): JobsContext => ({ userId: principal.id });
