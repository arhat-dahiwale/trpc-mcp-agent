/**
 * Role-to-tool visibility (DATA.md "Role to tool visibility matrix").
 * Visibility only: the same rules are enforced again in tRPC middleware.
 */

import type { ToolPolicy } from "@trpc-mcp/core";
import type { AppContext, Role } from "./context.js";

export const VISIBILITY: Record<string, readonly Role[]> = {
  notes_search: ["owner", "admin", "member", "viewer"],
  tasks_list: ["owner", "admin", "member", "viewer"],
  notes_create: ["owner", "admin", "member"],
  tasks_update: ["owner", "admin", "member"],
  notes_delete: ["owner", "admin"],
  reports_generate: ["owner", "admin"],
};

export const policy: ToolPolicy<AppContext> = (ctx, tool) => {
  if (ctx.role === null) return false;
  return VISIBILITY[tool.name]?.includes(ctx.role) ?? false;
};
