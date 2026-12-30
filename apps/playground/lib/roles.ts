/**
 * The four demo roles: what each one sees (the backend's policy in
 * examples/backend/src/policy.ts, DATA.md visibility matrix) and how its
 * badge looks. roles.test.ts checks the tool lists against the policy.
 */

import type { Role } from "./api";

export interface RoleInfo {
  label: string;
  /** One line for the sign-in card. */
  sees: string;
  tools: readonly string[];
  /** Badge classes: palette only, and the role's name is always written out. */
  badge: string;
}

const READ = ["notes_search", "tasks_list"] as const;
const WRITE = [...READ, "notes_create", "tasks_update"] as const;
const ALL = [...WRITE, "notes_delete", "reports_generate"] as const;

export const ROLES: Record<Role, RoleInfo> = {
  owner: {
    label: "Owner",
    sees: "Every tool, including notes_delete and the reports_generate durable task.",
    tools: ALL,
    badge: "border-transparent bg-brand text-cream",
  },
  admin: {
    label: "Admin",
    sees: "Every tool, the same as the owner.",
    tools: ALL,
    badge: "border-transparent bg-brand-deep text-cream",
  },
  member: {
    label: "Member",
    sees: "Search and create notes, list and update tasks. No deletes, no reports.",
    tools: WRITE,
    badge: "border-transparent bg-ink text-cream",
  },
  viewer: {
    label: "Viewer",
    sees: "Read only: notes_search and tasks_list.",
    tools: READ,
    badge: "border-ink/25 bg-cream text-ink",
  },
};
