/** Typed helpers for the demo backend (same-origin via Next rewrites). */

export type Role = "owner" | "admin" | "member" | "viewer";

export interface Me {
  user: { id: string; name: string; email: string } | null;
  organizationId: string | null;
  role: Role | null;
}

export interface JsonSchemaProperty {
  type?: string | string[];
  enum?: unknown[];
  items?: { type?: string };
  default?: unknown;
  description?: string;
  format?: string;
  minimum?: number;
  maximum?: number;
}

export interface ToolInfo {
  name: string;
  description: string;
  type: "query" | "mutation";
  inputSchema: { properties?: Record<string, JsonSchemaProperty>; required?: string[] };
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean };
  task: "optional" | "required" | null;
}

/** Mirrors `ToolCallResult` from @trpc-mcp/core (JSON from the backend). */
export type ToolCallResult =
  | { ok: true; data: unknown; error?: never; durationMs: number }
  | { ok: false; error: { code: string; message: string }; data?: never; durationMs: number };

export interface ToolCallRow {
  id: string;
  toolName: string;
  source: string;
  status: "ok" | "error" | "denied";
  errorCode: string | null;
  durationMs: number;
  userId: string | null;
  createdAt: string;
}

export interface TaskView {
  taskId: string;
  tool: string;
  status: "working" | "completed" | "failed" | "cancelled";
  statusMessage?: string;
  result?: ToolCallResult;
  failure?: { code: number; message: string };
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok && res.status !== 202) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

const post = (path: string, body: unknown) =>
  fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });

export const api = {
  me: () => fetch("/api/me", { credentials: "same-origin" }).then((r) => json<Me>(r)),
  async signIn(email: string, password: string): Promise<string | null> {
    const res = await post("/api/auth/sign-in/email", { email, password });
    if (!res.ok) throw new Error("Sign-in failed.");
    return res.headers.get("set-auth-token");
  },
  signOut: () => post("/api/auth/sign-out", {}),
  tools: () =>
    fetch("/api/tools", { credentials: "same-origin" }).then((r) => json<{ tools: ToolInfo[] }>(r)),
  call: (name: string, input: unknown) =>
    post(`/api/tools/${encodeURIComponent(name)}/call`, { input }).then((r) =>
      json<ToolCallResult>(r),
    ),
  startTask: (tool: string, input: unknown) =>
    post("/api/tasks", { tool, input }).then((r) => json<TaskView>(r)),
  cancelTask: (id: string) => post(`/api/tasks/${encodeURIComponent(id)}/cancel`, {}),
  calls: () =>
    fetch("/api/tool-calls", { credentials: "same-origin" }).then((r) =>
      json<{ items: ToolCallRow[] }>(r),
    ),
  latency: () =>
    fetch("/api/stats/latency", { credentials: "same-origin" }).then((r) =>
      json<{ tools: Array<{ tool: string; calls: number; avgMs: number; p95Ms: number }> }>(r),
    ),
  usage: () =>
    fetch("/api/stats/usage", { credentials: "same-origin" }).then((r) =>
      json<{ buckets: Array<{ bucket: string; status: string; calls: number }> }>(r),
    ),
};

export const DEMO_USERS: ReadonlyArray<{ email: string; name: string; role: Role }> = [
  { email: "owner@demo.test", name: "Olive Owner", role: "owner" },
  { email: "admin@demo.test", name: "Adam Admin", role: "admin" },
  { email: "member@demo.test", name: "Mia Member", role: "member" },
  { email: "viewer@demo.test", name: "Victor Viewer", role: "viewer" },
];
/** Published demo password from examples/backend/src/seed.ts (demo data only). */
export const DEMO_PASSWORD = "demo-password-1";
