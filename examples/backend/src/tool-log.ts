/**
 * Audit log of tool calls (`tool_calls`). Inputs and outputs are not stored
 * unless LOG_TOOL_IO=1 (AGENTS.md: never log tool I/O by default).
 */

import { and, desc, eq, lt, sql } from "drizzle-orm";
import type { ToolCallResult } from "@trpc-mcp/core";
import type { AppContext } from "./context.js";
import { db, schema } from "./db/client.js";

export type ToolCallSource = "playground" | "chat" | "mcp-http" | "task";

export interface ToolCallRow {
  id: string;
  toolName: string;
  source: ToolCallSource;
  status: "ok" | "error" | "denied";
  errorCode: string | null;
  durationMs: number;
  userId: string | null;
  createdAt: string;
}

const logIo = process.env.LOG_TOOL_IO === "1";

export async function logToolCall(
  ctx: AppContext,
  source: ToolCallSource,
  toolName: string,
  input: unknown,
  result: ToolCallResult,
): Promise<ToolCallRow> {
  const status = result.ok ? "ok" : result.error.code === "NOT_FOUND" ? "denied" : "error";
  const [row] = await db
    .insert(schema.toolCalls)
    .values({
      organizationId: ctx.organizationId,
      userId: ctx.user?.id ?? null,
      source,
      toolName,
      status,
      errorCode: result.ok ? null : result.error.code,
      durationMs: Math.round(result.durationMs),
      ...(logIo
        ? { input: input ?? null, output: (result.ok ? result.data : result.error) ?? null }
        : {}),
    })
    .returning();
  if (row === undefined) throw new Error("tool call not logged");
  return toRow(row);
}

function toRow(row: typeof schema.toolCalls.$inferSelect): ToolCallRow {
  return {
    id: row.id,
    toolName: row.toolName,
    source: row.source,
    status: row.status,
    errorCode: row.errorCode,
    durationMs: row.durationMs,
    userId: row.userId,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listToolCalls(
  organizationId: string,
  filter: { tool?: string; status?: string; cursor?: string; limit?: number },
): Promise<{ items: ToolCallRow[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
  const rows = await db
    .select()
    .from(schema.toolCalls)
    .where(
      and(
        eq(schema.toolCalls.organizationId, organizationId),
        filter.tool !== undefined ? eq(schema.toolCalls.toolName, filter.tool) : undefined,
        filter.status === "ok" || filter.status === "error" || filter.status === "denied"
          ? eq(schema.toolCalls.status, filter.status)
          : undefined,
        filter.cursor !== undefined && !Number.isNaN(Date.parse(filter.cursor))
          ? lt(schema.toolCalls.createdAt, new Date(filter.cursor))
          : undefined,
      ),
    )
    .orderBy(desc(schema.toolCalls.createdAt))
    .limit(limit + 1);
  const items = rows.slice(0, limit).map(toRow);
  return {
    items,
    nextCursor: rows.length > limit ? (items[items.length - 1]?.createdAt ?? null) : null,
  };
}

export async function latencyStats(organizationId: string) {
  return db
    .select({
      tool: schema.toolCalls.toolName,
      calls: sql<number>`count(*)::int`,
      avgMs: sql<number>`round(avg(${schema.toolCalls.durationMs}))::int`,
      p95Ms: sql<number>`(percentile_cont(0.95) within group (order by ${schema.toolCalls.durationMs}))::int`,
    })
    .from(schema.toolCalls)
    .where(eq(schema.toolCalls.organizationId, organizationId))
    .groupBy(schema.toolCalls.toolName)
    .orderBy(schema.toolCalls.toolName);
}

export async function usageStats(organizationId: string) {
  return db
    .select({
      bucket: sql<string>`to_char(date_trunc('minute', ${schema.toolCalls.createdAt}), 'YYYY-MM-DD"T"HH24:MI')`,
      status: schema.toolCalls.status,
      calls: sql<number>`count(*)::int`,
    })
    .from(schema.toolCalls)
    .where(
      and(
        eq(schema.toolCalls.organizationId, organizationId),
        sql`${schema.toolCalls.createdAt} > now() - interval '24 hours'`,
      ),
    )
    .groupBy(sql`1`, schema.toolCalls.status)
    .orderBy(sql`1`);
}
