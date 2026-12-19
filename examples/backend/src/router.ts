/**
 * The demo's tRPC router (API.md Part 2). The same procedures serve the
 * playground, MCP clients, the AI SDK chat and durable task workers.
 * Authorization lives in middleware; the policy (policy.ts) only decides
 * visibility.
 */

import { initTRPC, TRPCError } from "@trpc/server";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { McpMeta } from "@trpc-mcp/core";
import type { AppContext, Role } from "./context.js";
import { db, schema } from "./db/client.js";

const t = initTRPC.context<AppContext>().meta<McpMeta>().create();

/** Signed-in member of an organization. */
const member = t.procedure.use(({ ctx, next }) => {
  if (ctx.user === null) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in first." });
  if (ctx.organizationId === null || ctx.role === null) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Join an organization first." });
  }
  return next({
    ctx: { ...ctx, user: ctx.user, organizationId: ctx.organizationId, role: ctx.role },
  });
});

const allow = (...roles: Role[]) =>
  member.use(({ ctx, next }) => {
    if (!roles.includes(ctx.role)) {
      throw new TRPCError({ code: "FORBIDDEN", message: `Requires role: ${roles.join(" or ")}.` });
    }
    return next();
  });

const writers = allow("owner", "admin", "member");
const managers = allow("owner", "admin");

/** Report rendering speed, ms per page (slow enough to watch in the demo). */
const PAGE_MS = Number(process.env.REPORT_PAGE_MS ?? 400);

export const appRouter = t.router({
  notes: t.router({
    search: member
      .meta({ mcp: { expose: true, description: "Search notes by keyword in your organization" } })
      .input(
        z.object({ query: z.string().min(1), limit: z.number().int().min(1).max(50).default(10) }),
      )
      .query(async ({ input, ctx }) => {
        const pattern = `%${input.query.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
        return db
          .select({
            id: schema.notes.id,
            title: schema.notes.title,
            body: schema.notes.body,
            tags: schema.notes.tags,
          })
          .from(schema.notes)
          .where(
            and(
              eq(schema.notes.organizationId, ctx.organizationId),
              or(ilike(schema.notes.title, pattern), ilike(schema.notes.body, pattern)),
            ),
          )
          .orderBy(desc(schema.notes.createdAt))
          .limit(input.limit);
      }),
    create: writers
      .meta({ mcp: { expose: true, description: "Create a note" } })
      .input(
        z.object({
          title: z.string().min(1).max(200),
          body: z.string().max(10_000).default(""),
          tags: z.array(z.string().max(30)).max(10).default([]),
        }),
      )
      .mutation(async ({ input, ctx }) => {
        const [note] = await db
          .insert(schema.notes)
          .values({ ...input, organizationId: ctx.organizationId, authorId: ctx.user.id })
          .returning({ id: schema.notes.id, title: schema.notes.title });
        return note;
      }),
    delete: managers
      .meta({
        mcp: {
          expose: true,
          description: "Delete a note (owners and admins)",
          annotations: { destructiveHint: true, idempotentHint: true },
        },
      })
      .input(z.object({ id: z.string().uuid() }))
      .mutation(async ({ input, ctx }) => {
        const deleted = await db
          .delete(schema.notes)
          .where(
            and(eq(schema.notes.id, input.id), eq(schema.notes.organizationId, ctx.organizationId)),
          )
          .returning({ id: schema.notes.id });
        if (deleted.length === 0)
          throw new TRPCError({ code: "NOT_FOUND", message: "No such note." });
        return { deleted: input.id };
      }),
  }),

  tasks: t.router({
    list: member
      .meta({ mcp: { expose: true, description: "List tasks, optionally by status" } })
      .input(z.object({ status: z.enum(["todo", "doing", "done"]).optional() }))
      .query(async ({ input, ctx }) =>
        db
          .select({ id: schema.todos.id, title: schema.todos.title, status: schema.todos.status })
          .from(schema.todos)
          .where(
            and(
              eq(schema.todos.organizationId, ctx.organizationId),
              input.status !== undefined ? eq(schema.todos.status, input.status) : undefined,
            ),
          )
          .orderBy(desc(schema.todos.createdAt)),
      ),
    update: writers
      .meta({
        mcp: {
          expose: true,
          description: "Change a task's status",
          annotations: { idempotentHint: true },
        },
      })
      .input(z.object({ id: z.string().uuid(), status: z.enum(["todo", "doing", "done"]) }))
      .mutation(async ({ input, ctx }) => {
        const [row] = await db
          .update(schema.todos)
          .set({ status: input.status })
          .where(
            and(eq(schema.todos.id, input.id), eq(schema.todos.organizationId, ctx.organizationId)),
          )
          .returning({ id: schema.todos.id, status: schema.todos.status });
        if (row === undefined) throw new TRPCError({ code: "NOT_FOUND", message: "No such task." });
        return row;
      }),
  }),

  reports: t.router({
    generate: managers
      .meta({
        mcp: {
          expose: true,
          description: "Generate an organization report (durable task; owners and admins)",
          task: "optional",
          timeoutMs: 300_000,
        },
      })
      .input(
        z.object({
          from: z.string().date(),
          to: z.string().date(),
          format: z.enum(["csv", "pdf"]).default("csv"),
          pages: z.number().int().min(1).max(20).default(5),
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
        const [counts] = await db
          .select({ notes: sql<number>`count(*)::int` })
          .from(schema.notes)
          .where(eq(schema.notes.organizationId, ctx.organizationId));
        const id = globalThis.crypto.randomUUID().slice(0, 8);
        return {
          url: `https://files.example.test/reports/${ctx.organizationId}/${input.from}_${input.to}_${id}.${input.format}`,
          pages: input.pages,
          notes: counts?.notes ?? 0,
        };
      }),

    /** Internal (not exposed): queue depth for the UI. */
    status: member.meta({ mcp: { expose: false } }).query(() => ({ ok: true })),
  }),
});

export type AppRouter = typeof appRouter;
