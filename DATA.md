# DATA.md

The published packages have **no database**. This document covers (1) the library's in-memory data types and (2) the persistent schema for the example backend and playground (PostgreSQL via Drizzle, plus Redis).

---

## 1. Library types (`@trpc-mcp/core`)

```ts
/** Attached to procedures via .meta({ mcp: {...} }) */
export interface McpMeta {
  mcp?: {
    expose?: boolean;            // default false (opt-in)
    name?: string;               // override derived tool name
    title?: string;
    description?: string;        // tool description (tRPC v11 procedures have no .description(); this is the only source)
    tags?: string[];
    annotations?: {
      readOnlyHint?: boolean;
      destructiveHint?: boolean;
      idempotentHint?: boolean;
      openWorldHint?: boolean;
    };
    timeoutMs?: number;            // 1 to 2147483647 ms; anything else throws at registry creation
    task?: "optional" | "required"; // durable task mode (MCP Tasks extension); absent = off
  };
}

export type ProcedureType = "query" | "mutation";

export interface ToolDefinition {
  name: string;                  // e.g. "notes_search"
  path: string;                  // e.g. "notes.search"
  type: ProcedureType;
  title?: string;
  description: string;
  inputSchema: JsonSchema;       // JSON Schema 2020-12 object schema
  outputSchema?: JsonSchema;
  annotations: Required<NonNullable<McpMeta["mcp"]>>["annotations"];
  tags: string[];
  timeoutMs?: number;
  task?: "optional" | "required";
}

export type ToolErrorCode =
  | "BAD_REQUEST" | "UNAUTHORIZED" | "FORBIDDEN" | "NOT_FOUND"
  | "TIMEOUT" | "CANCELLED" | "TOO_MANY_REQUESTS" | "INTERNAL";

// Discriminated on `ok`; narrow before reading data or error.
export type ToolCallResult =
  | { ok: true; data: unknown; error?: never; durationMs: number }
  | { ok: false; error: { code: ToolErrorCode; message: string }; data?: never; durationMs: number }; // sanitized

export type ToolPolicy<Ctx> = (
  ctx: Ctx,
  tool: Pick<ToolDefinition, "name" | "path" | "type" | "tags">
) => boolean | Promise<boolean>;

export interface RegistryOptions<Router, Ctx> {
  router: Router;
  createContext: (info: TransportInfo) => Ctx | Promise<Ctx>;
  policy?: ToolPolicy<Ctx>;
  include?: string[];            // glob patterns on path
  exclude?: string[];
  nameStrategy?: (path: string) => string;
  errorFormatter?: (err: unknown) => { code: string; message: string };
}

export type TransportInfo =
  | { transport: "stdio"; env: NodeJS.ProcessEnv }
  | { transport: "http"; request: Request }
  | { transport: "ai-sdk"; options?: unknown };
```

### Durable task records (`TaskStore`)

| Field | Type | Notes |
|---|---|---|
| `taskId` | string | `crypto.randomUUID()`; unguessable, never sufficient for access |
| `ownerKey` | string | `principalKey(principal)`: JSON of `[tenantId ?? null, id]` |
| `tool`, `toolType` | string, `query` \| `mutation` | resolved again with policy at execution |
| `input` | JSON | deleted when the task becomes terminal |
| `principal` | `TaskPrincipal` | plain JSON, 4096 UTF-8 bytes max, no tokens |
| `status` | `working` \| `completed` \| `failed` \| `cancelled` | terminal states never change |
| `statusMessage` | string? | progress text, "Cancellation requested", "Task interrupted" |
| `result` | `ToolCallResult`? | `completed` only, sanitized, includes tool errors |
| `failure` | `{ code, message }`? | `failed` only (infrastructure) |
| `createdAt`, `lastUpdatedAt` | ms | exposed as ISO 8601 |
| `ttlMs` | number | finite; extended on settle to at least `retentionMs` after completion (a result can outlive the requested TTL; the input never does) |
| `claimedBy`, `leaseExpiresAt` | string?, ms? | set once by `claim`; a lapsed lease is settled `failed` by `reconcile` |
| `cancelRequested` | boolean | D5: running mutations keep working until they end |

**Quota (run 3).** A principal (ownership key) may own at most `maxActiveTasksPerPrincipal` working tasks at a time (store option, default `DEFAULT_MAX_ACTIVE_TASKS_PER_PRINCIPAL` = 10, `Infinity` turns it off). `create` throws `TaskQuotaExceededError` beyond it. Completed, failed, cancelled and expired tasks do not count; a running mutation whose cancellation was only requested still does.

### Naming rules
- Path `a.b.c` becomes `a_b_c`.
- Allowed characters: `[a-zA-Z0-9_-]`, max 64 chars.
- Collision or invalid name: throw at registry creation with both paths in the message.

---

## 2. Example backend: PostgreSQL (Drizzle)

**As implemented in `examples/backend` (Phase 7):**
- Better Auth creates and migrates its own tables (`user`, `session`, `account`, `verification`, `organization`, `member`, `invitation`) with camelCase columns (`"userId"`, `"organizationId"`). Roles: `owner`, `admin`, `member`, `viewer`.
- App tables come from Drizzle Kit (`examples/backend/drizzle/0000_init.sql`): `notes`, `tasks`, `tool_calls`. They reference Better Auth ids by value, without foreign keys (Better Auth owns those tables and their migrations).
- `report_jobs` is not used: durable tasks live in the Redis task store (`@trpc-mcp/tasks-bullmq`).
- `chat_threads` / `chat_messages` are not implemented: chat history stays in the browser.
- `tool_calls.source` values: `playground`, `chat`, `mcp-http`, `task`. `input` and `output` are nullable and only written with `LOG_TOOL_IO=1`.

The original design sketch follows.

Better Auth manages the identity tables. Table and column names below are the intended shape. Confirm against the Better Auth schema generator output when implementing.

### Auth (generated by Better Auth + organization plugin)
`user`, `session`, `account`, `verification`, `organization`, `member`, `invitation`

`member.role` values: `owner | admin | member | viewer`

### Application tables

```sql
-- Example domain: notes + tasks, used to demo tools
CREATE TABLE notes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  author_id     text NOT NULL REFERENCES "user"(id),
  title         text NOT NULL,
  body          text NOT NULL DEFAULT '',
  tags          text[] NOT NULL DEFAULT '{}',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notes_org_idx ON notes (organization_id, created_at DESC);

CREATE TABLE tasks (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  assignee_id   text REFERENCES "user"(id),
  title         text NOT NULL,
  status        text NOT NULL CHECK (status IN ('todo','doing','done')) DEFAULT 'todo',
  due_at        timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE report_jobs (            -- long-running tool demo
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  requested_by  text NOT NULL REFERENCES "user"(id),
  bullmq_job_id text,
  status        text NOT NULL CHECK (status IN ('queued','running','completed','failed','cancelled')) DEFAULT 'queued',
  progress      integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  result_url    text,
  error         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz
);
```

### Playground tables

```sql
CREATE TABLE tool_calls (             -- audit log of every tool invocation
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id text REFERENCES organization(id) ON DELETE SET NULL,
  user_id       text REFERENCES "user"(id) ON DELETE SET NULL,
  source        text NOT NULL CHECK (source IN ('playground','chat','mcp-http','mcp-stdio')),
  tool_name     text NOT NULL,
  input         jsonb NOT NULL,
  output        jsonb,
  status        text NOT NULL CHECK (status IN ('ok','error','denied')),
  error_code    text,
  duration_ms   integer NOT NULL,
  trace_id      text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tool_calls_org_time_idx ON tool_calls (organization_id, created_at DESC);
CREATE INDEX tool_calls_tool_idx ON tool_calls (tool_name, created_at DESC);

CREATE TABLE chat_threads (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  user_id       text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  title         text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chat_messages (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id     uuid NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  role          text NOT NULL CHECK (role IN ('user','assistant','tool','system')),
  parts         jsonb NOT NULL,        -- AI SDK message parts
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_messages_thread_idx ON chat_messages (thread_id, created_at);
```

### Role to tool visibility matrix (demo policy)

| Tool | owner | admin | member | viewer |
|---|---|---|---|---|
| `notes_search` | yes | yes | yes | yes |
| `notes_create` | yes | yes | yes | no |
| `tasks_update` | yes | yes | yes | no |
| `notes_delete` | yes | yes | no | no |
| `reports_generate` | yes | yes | no | no |

---

## 3. Redis

`RedisTaskStore` keys use the store's `prefix` (default `trpc-mcp:tasks:`; the demo backend uses `{TASKS_PREFIX}tasks:`, so `demo:tasks:` by default).

| Key / structure | Purpose | TTL |
|---|---|---|
| `{prefix}task:{taskId}` (hash) | One task: the fields of the table in section 1 | native key expiry at `createdAt + ttlMs`; extended on settle |
| `{prefix}working` (sorted set, score = created at) | Ids of working tasks, walked by `reconcile` in ZSCAN batches of `reconcileBatchSize` (default 100) | entries leave when the task ends or expires |
| `{prefix}owner:{sha1(ownerKey)}` (sorted set, score = deadline) | Working tasks of one principal, for the quota | expires with its longest task; entries leave when a task ends |
| `bull:{queueName}:*` | BullMQ queue internals (`queueName` default `trpc-mcp-tasks`; the demo uses `demo_tasks`) | managed by BullMQ |
| Socket.IO adapter channels | Fan-out of the live call log across backend instances | n/a |

### BullMQ job payload

```ts
interface TaskJobData {
  taskId: string; // the only payload: input and principal stay in the task store
}
```

## 4. Migrations

- Drizzle Kit generates SQL into `examples/backend/drizzle/`.
- Seed script creates: 1 org, 4 users (one per role), 20 notes, 10 tasks.