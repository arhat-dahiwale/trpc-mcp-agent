/**
 * Application tables (DATA.md section 2). Better Auth owns its own tables
 * (`user`, `session`, `account`, `verification`, `organization`, `member`,
 * `invitation`) and migrates them itself; ids below reference them by value.
 */

import { index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const notes = pgTable(
  "notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id").notNull(),
    authorId: text("author_id").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    tags: text("tags").array().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notes_org_idx").on(t.organizationId, t.createdAt)],
);

export const todos = pgTable("tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: text("organization_id").notNull(),
  assigneeId: text("assignee_id"),
  title: text("title").notNull(),
  status: text("status", { enum: ["todo", "doing", "done"] })
    .notNull()
    .default("todo"),
  dueAt: timestamp("due_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const toolCalls = pgTable(
  "tool_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id"),
    userId: text("user_id"),
    source: text("source", { enum: ["playground", "chat", "mcp-http", "task"] }).notNull(),
    toolName: text("tool_name").notNull(),
    status: text("status", { enum: ["ok", "error", "denied"] }).notNull(),
    errorCode: text("error_code"),
    durationMs: integer("duration_ms").notNull(),
    // Input and output are NOT stored by default (AGENTS.md: never log tool I/O
    // unless an explicit option is on). Set LOG_TOOL_IO=1 to record them.
    input: jsonb("input"),
    output: jsonb("output"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("tool_calls_org_time_idx").on(t.organizationId, t.createdAt),
    index("tool_calls_tool_idx").on(t.toolName, t.createdAt),
  ],
);
