/**
 * Request and worker contexts. Identity comes from Better Auth (cookie or
 * bearer session); the organization role is read from Better Auth's
 * `member` table on every request and every task run (fresh state, so a
 * demoted user loses access to queued tasks too).
 */

import type { McpToolContext, TaskPrincipal } from "@trpc-mcp/core";
import { auth } from "./auth.js";
import { pool } from "./db/client.js";

export const ROLES = ["owner", "admin", "member", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export interface AppUser {
  id: string;
  name: string;
  email: string;
}

export interface AppContext {
  user: AppUser | null;
  organizationId: string | null;
  role: Role | null;
  mcp?: McpToolContext;
}

export const anonymous = (): AppContext => ({ user: null, organizationId: null, role: null });

function asRole(value: unknown): Role | null {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value)
    ? (value as Role)
    : null;
}

/** The membership to act in: the requested one if the user belongs to it, else the oldest. */
async function membership(
  userId: string,
  organizationId: string | null | undefined,
): Promise<{ organizationId: string; role: Role } | null> {
  const { rows } = await pool.query<{ organizationId: string; role: string }>(
    `select "organizationId", role from member where "userId" = $1
     order by ("organizationId" = $2) desc, "createdAt" asc limit 1`,
    [userId, organizationId ?? ""],
  );
  const row = rows[0];
  const role = asRole(row?.role);
  return row !== undefined && role !== null ? { organizationId: row.organizationId, role } : null;
}

/** Context for an HTTP request (cookie or `Authorization: Bearer <session token>`). */
export async function contextFromHeaders(headers: Headers): Promise<AppContext> {
  const session = await auth.api.getSession({ headers });
  if (session === null) return anonymous();
  const user: AppUser = { id: session.user.id, name: session.user.name, email: session.user.email };
  const active = (session.session as { activeOrganizationId?: string | null }).activeOrganizationId;
  const member = await membership(user.id, active);
  return {
    user,
    organizationId: member?.organizationId ?? null,
    role: member?.role ?? null,
  };
}

/** Stored with each durable task: ids only, never tokens. */
export function taskPrincipal(ctx: AppContext): TaskPrincipal | undefined {
  if (ctx.user === null || ctx.organizationId === null) return undefined;
  return { id: ctx.user.id, tenantId: ctx.organizationId };
}

/** Rebuilds a worker context from a stored principal, reloading user and role. */
export async function contextFromPrincipal(principal: TaskPrincipal): Promise<AppContext> {
  const { rows } = await pool.query<{ id: string; name: string; email: string }>(
    `select id, name, email from "user" where id = $1`,
    [principal.id],
  );
  const user = rows[0];
  if (user === undefined || principal.tenantId === undefined) {
    throw new Error("Task owner no longer exists.");
  }
  const member = await membership(user.id, principal.tenantId);
  if (member === null || member.organizationId !== principal.tenantId) {
    throw new Error("Task owner left the organization.");
  }
  return { user, organizationId: member.organizationId, role: member.role };
}
