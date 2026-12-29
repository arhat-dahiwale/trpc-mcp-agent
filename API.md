# API.md

Part 1 is the **public library API** (what gets published). Part 2 covers the **playground and example backend endpoints** (not published).

---

# Part 1: Library API

> Signatures are the design target. Adjust during implementation and update this file in the same change.

## `@trpc-mcp/core`

### `createToolRegistry(options)`
```ts
function createToolRegistry<TRouter extends AnyRouter, Ctx>(
  options: RegistryOptions<TRouter, Ctx>
): ToolRegistry<TRouter, Ctx>;

interface ToolRegistry<TRouter, Ctx> {
  /** All definitions, ignoring policy (for docs and startup logs) */
  definitions(): ToolDefinition[];
  /** Definitions visible to this caller after policy */
  list(ctx: Ctx): Promise<ToolDefinition[]>;
  /** Policy-aware lookup: the definition, or undefined for unknown and denied tools alike. */
  resolve(name: string, ctx: Ctx): Promise<ToolDefinition | undefined>;
  /** Invoke by tool name. Denied and unknown tools return the same error. Never throws. */
  call(name: string, input: unknown, ctx: Ctx, opts?: CallOptions): Promise<ToolCallResult>;
  /** The router the registry was built from. */
  readonly router: TRouter;
}

interface CallOptions {
  signal?: AbortSignal;
  onProgress?: (p: { progress: number; total?: number; message?: string }) => void;
  /**
   * Logical transport name; used for tracing attributes. The packages set
   * "stdio" and "http" (mcp), "ai-sdk" (ai-sdk) and "task" (task runner);
   * any other string comes from your own calls (the demo uses "playground").
   */
  transport?: "stdio" | "http" | "ai-sdk" | "task" | (string & {});
  /** @experimental Wait for the procedure to end after cancel/timeout and report what it did (task runner). */
  awaitProcedure?: boolean;
}

interface RegistryOptions<TRouter, Ctx> {
  router: TRouter;
  createContext: (info: TransportInfo) => Ctx | Promise<Ctx>;
  policy?: ToolPolicy<Ctx>;
  include?: string[];            // glob patterns on path
  exclude?: string[];
  nameStrategy?: (path: string) => string;
  errorFormatter?: (err: unknown) => { code: ToolErrorCode; message: string };
  /** Escape hatch: convert an input/output parser to JSON Schema yourself. */
  convertSchema?: (parser: unknown) => JsonSchema;
}
```

**Behavior**
- Only procedures with `meta.mcp.expose === true` are included (subscriptions are always skipped).
- `call` re-checks policy before invoking (list filtering alone is not security).
- Input is validated by the procedure's own Zod parser through the tRPC caller (`router.createCaller(ctx)`, verified equivalent to `t.createCallerFactory(router)(ctx)` in tRPC 11.23.0).
- The registry injects an `mcp` fragment (`{ progress, signal }`) into the context of every call; procedures observe `ctx.mcp.signal` and report via `ctx.mcp.progress`.
- Errors are sanitized: `TRPCError` codes the developer throws intentionally (BAD_REQUEST, PARSE, UNPROCESSABLE_CONTENT, PAYLOAD_TOO_LARGE, UNAUTHORIZED, FORBIDDEN, NOT_FOUND, TIMEOUT, CLIENT_CLOSED_REQUEST, TOO_MANY_REQUESTS) keep their message; everything else becomes `INTERNAL` with a generic message. Stacks and causes never cross the boundary.
- Unknown tool and denied tool return the identical `NOT_FOUND` result (`"Tool not found."`).
- `ToolCallResult` is discriminated on `ok`: `{ ok: true; data; durationMs }` or `{ ok: false; error: { code, message }; durationMs }`. The other branch's field is typed `never`, so narrow (`if (result.ok)`) before reading `data` or `error`.
- `outputSchema` is included when the procedure defines `.output(...)`.
- Name collisions, invalid names, and unconvertible schemas throw `ToolRegistryError` at creation time. So do (since run 6) a `meta.mcp.task` other than `"optional"` or `"required"`, and a `meta.mcp.timeoutMs` outside 1 to 2147483647 ms (2^31 - 1, about 24.8 days): Node fires a timer it cannot honour after 1 ms, so such a value timed every call out at once.
- `call` never throws (since run 6 this holds for a custom `errorFormatter` that throws, which falls back to `sanitizeError`, and for a context getter that throws when the context is spread into the caller, which becomes `INTERNAL`).
- A call whose `signal` is already aborted when the procedure would start (for example while the context or policy was awaited) answers `CANCELLED` and never starts the procedure, with or without `awaitProcedure` (since run 6).

### `zodToJsonSchema(schema, options?)`
Adapter handling Zod v3 and v4. Auto-detects the major (`_zod` marker for v4; v3 schemas are routed to the optional peer `zod-to-json-schema`). Options (`SchemaConversionOptions`): `{ zodMajor?: 3 | 4, io?: "input" | "output" }`. Both majors emit JSON Schema draft 2020-12.

### Types
```ts
type ToolCallResult = ToolCallSuccess | ToolCallFailure;
interface ToolCallSuccess { ok: true; data: unknown; error?: never; durationMs: number }
interface ToolCallFailure { ok: false; error: ToolCallError; data?: never; durationMs: number }
interface ToolCallError { code: ToolErrorCode; message: string } // sanitized
type ToolPolicy<Ctx> = (ctx: Ctx, tool: ToolInfo) => boolean | Promise<boolean>;
type ToolInfo = Pick<ToolDefinition, "name" | "path" | "type" | "tags">;
type ProcedureType = "query" | "mutation";
type ToolTaskMode = "optional" | "required"; // @experimental
interface ToolAnnotations { readOnlyHint?; destructiveHint?; idempotentHint?; openWorldHint? }
interface McpProgressEvent { progress: number; total?: number; message?: string }
```
`ToolDefinition`, `McpMeta`, `TransportInfo` and `ToolErrorCode` are listed with their fields in DATA.md section 1, and `McpToolContext` under "Long-running tools contract" below. `JsonSchema` is an object schema: `{ type: "object"; properties?; required?; [key: string]: unknown }`.

### Type inference helpers (Phase 6)
```ts
function mcpProcedure<P>(procedure: P): Branded<P>;
function mcpProcedure<P>(procedure: P, opts: { name: string }): Branded<P>;
function callTool<TRouter, Name extends ExposedToolNames<TRouter>>(
  registry: ToolRegistry<TRouter, Ctx>, name: Name,
  input: ToolInputForName<TRouter, Name>, ctx: Ctx, opts?: CallOptions
): Promise<ToolCallResult>;
type ExposedToolNames<TRouter>;          // union of exposed tool names
type ToolInputForName<TRouter, Name>;    // procedure input type for a tool name
type ToolPathForName<TRouter, Name>;     // procedure path for a tool name
type DotToUnderscore<S extends string>;  // default naming strategy at the type level
```
- `mcpProcedure()` is an identity function at runtime. It brands the procedure's type because tRPC v11 does not keep `.meta()` literals in the router type (see ARCHITECTURE.md section 6). Exposure must still be declared with `meta.mcp.expose`.
- `callTool()` rejects unknown or hidden names and wrong inputs at compile time and otherwise delegates to `registry.call`. No-input procedures take an explicit `undefined`.

### `ToolSource` and `resolveToolRegistry`
```ts
type ToolSource<TRouter, Ctx> =
  | (RegistryOptions<TRouter, Ctx> & { registry?: never })
  | { registry: ToolRegistry<TRouter, Ctx>; createContext: RegistryOptions<TRouter, Ctx>["createContext"] };
function resolveToolRegistry(source: ToolSource<TRouter, Ctx>): ToolRegistry<TRouter, Ctx>;
```
The adapters' options extend `ToolSource`: either registry options or a prebuilt `registry` (for example one wrapped with `withTracing`), never both.

### Other exports

`introspectRouter` is internal (not exported since run 2): it is the only reader of tRPC `_def`. Use `registry.definitions()` for tool metadata.
`defaultNameStrategy`, `MAX_TOOL_NAME_LENGTH`, `TOOL_NAME_PATTERN`, `pathMatchesGlob`, `pathMatchesGlobs`, `deriveAnnotations`, `sanitizeError`, `ToolRegistryError`, `isZodV4Schema`. These are public but low-level; signatures follow the source in `packages/core/src`.

### `McpMeta`
Type for `initTRPC.meta<McpMeta>()`. See DATA.md. Procedures have no description of their own in tRPC v11 (there is no `.description()` builder); the tool description comes from `meta.mcp.description` only.

---

## `@trpc-mcp/mcp`

```ts
function createMcpServer<TRouter extends AnyRouter, Ctx>(
  opts: McpServerOptions<TRouter, Ctx>,
  transportInfo: TransportInfo
): TrpcMcpServer<TRouter, Ctx>;

function serveStdio<TRouter extends AnyRouter, Ctx>(
  opts: McpServerOptions<TRouter, Ctx>
): Promise<void>;

function createHttpHandler<TRouter extends AnyRouter, Ctx>(
  opts: HttpHandlerOptions<TRouter, Ctx>
): (req: Request) => Promise<Response>;

// Tools come from a router (the adapter builds the registry) or a prebuilt registry.
type McpServerOptions<TRouter, Ctx> = ToolSource<TRouter, Ctx> & McpServerIdentity<Ctx>;

interface McpServerIdentity<Ctx> {
  name: string;           // reported to clients
  version: string;
  instructions?: string;
  tasks?: McpTasksOptions<Ctx>; // @experimental, see "Durable tasks" below
}

// "custom": createContext authenticates each request. "none": deliberately open.
type HttpAuthMode = "custom" | "none";

type HttpHandlerOptions<TRouter, Ctx> = McpServerOptions<TRouter, Ctx> & {
  auth: HttpAuthMode; // required; missing or unknown value -> TypeError at creation
  // DNS-rebinding protection (since run 6). Hostnames without scheme or port, IPv6 in brackets.
  allowedHosts?: readonly string[] | "any";   // default ["localhost", "127.0.0.1", "[::1]"]
  allowedOrigins?: readonly string[] | "any"; // default ["localhost", "127.0.0.1", "[::1]"]
};

interface TrpcMcpServer<TRouter, Ctx> {
  readonly server: Server;        // low-level MCP SDK server
  readonly registry: ToolRegistry<TRouter, Ctx>;
  readonly transportInfo: TransportInfo;
  connect(transport: Transport): Promise<void>;
  close(): Promise<void>;
}
```

- **Registry source** (all three entry points and `toAiSdkTools`): pass registry options (`router`, `policy`, `include`, ...) and the adapter builds the registry, or pass `registry` (for example `withTracing(createToolRegistry(...))`) and it is used as is. The two are exclusive at the type level; `createContext` is required either way. `createHttpHandler` and `serveStdio` build the registry once, not per request.
- `createMcpServer` returns the connected-wrapped low-level SDK `Server`; pass it any MCP SDK transport (stdio, in-memory, Streamable HTTP). A hand-connected server serves the 2025 era only; use `serveStdio` / `createHttpHandler` to serve 2026-07-28 as well. The package's peer dependency is `@modelcontextprotocol/server` ~2.6.0 (2.6.x only while the SDK's Tasks extension is experimental). The context is built once per connection via `createContext` (create a fresh server per HTTP request for per-request contexts).
- `serveStdio` runs the SDK's `serveStdio` (era chosen from the connection's opening exchange: 2026-07-28 or the 2025 `initialize` handshake; one server and one context per connection), installs SIGINT/SIGTERM shutdown, and writes nothing to stdout (protocol channel only).
- **`createContext` failures** never reach the client as thrown: `tools/call` answers with an `isError` result carrying `sanitizeError`'s code and message (an intentional `TRPCError`, for example `UNAUTHORIZED` "Invalid token", keeps its message; anything else becomes `INTERNAL` "The request context could not be built."), and `tools/list` with JSON-RPC `-32603` and the same message. A failed build is not cached: the next request on the connection retries. Applies to all three entry points. With `tasks`, `createHttpHandler` and `serveStdio` build the context before the server, because the SDK needs the task principal synchronously; since run 6 a failure there is what the request answers, so `createContext` runs once per HTTP request, not twice.
- `createHttpHandler` returns a fetch-style handler built on the SDK's `createMcpHandler` (`@modelcontextprotocol/server` 2.6.0), which serves **both protocol eras from one endpoint**: the 2026-07-28 revision (per-request `_meta` envelope, no `initialize`) and 2025-era clients through the SDK's stateless legacy fallback. A fresh server per request; context per request from `info.request` headers. Runs unchanged on Node, Bun, Deno, Hono, Next.js Route Handlers, Cloudflare Workers. Clients must send `Accept: application/json, text/event-stream`. `GET` and `DELETE` are answered **405** by the handler itself (stateless mode has no session for an SSE stream to attach to or to terminate — and the SDK would otherwise open a never-completing SSE stream on `GET`; 405 is explicitly allowed by the MCP spec for servers without GET streams). Sessions (stateful mode) are out of scope for v0.x. `auth` is required and declares how the endpoint authenticates callers: `"custom"` means your `createContext` authenticates each request (the handler itself never authenticates anything), `"none"` makes an open endpoint an explicit choice. It replaces the earlier creation warning, which guessed from the `createContext` source text. A missing or unknown value throws a `TypeError` when the handler is created (JavaScript callers get no compile-time check). `auth: "none"` does not bypass middleware: tools still see the context `createContext` returns.

**Protocol mapping** (verified against @modelcontextprotocol/server 2.6.0; the table applies to both eras unless noted)

| MCP method | Behavior |
|---|---|
| `initialize` (2025-era) / `server/discover` (2026-07-28) | Handled by the SDK; declares `tools` capability, sends name/version/instructions |
| `tools/list` | `registry.list(ctx)`, annotations included |
| `tools/call` | `registry.call(...)`; success returns `content: [{type:"text", text: JSON}]` (plus `structuredContent` when the tool declares an `outputSchema`); failure returns `isError: true` with `content` text `{"code","message"}` (sanitized). A result that `JSON.stringify` cannot serialize (a `BigInt`, a cycle, a throwing `toJSON`, a function) returns `isError: true` with `{"code":"INTERNAL","message":"The tool result could not be serialized."}` (since run 5), and so does such a task result in `InMemoryTaskStore`; the serializer's own message never reaches the client. A task result that `InMemoryTaskStore` cannot copy (a function or a symbol, which `structuredClone` refuses) is stored as that same tool error, and so is one that `RedisTaskStore` cannot serialize (both since run 6; before, such a task ended `failed` "Task interrupted" once its lease lapsed) |
| `notifications/progress` | Sent via `ctx.mcpReq.notify` when the client supplies a progress token |
| cancellation | The SDK aborts the handler's `ctx.mcpReq.signal` (2025-era: `notifications/cancelled`; 2026-07-28 over HTTP: the client closes the request's response stream). Not delivered for 2025-era clients over **stateless HTTP**, because the cancel notification arrives as a separate request on a fresh server instance (same limit as SDK 1.x); the registry call returns `CANCELLED` and the late response is `isError: true` (the client has already moved on) |

**HTTP handler notes**
- Context is built per request from `TransportInfo.http.request` (headers, cookies, bearer token).
- Works with Express (via adapter), Hono, Next.js Route Handlers, and any fetch-style runtime.
- **Host and Origin (DNS rebinding, since run 6).** Before anything else runs, including the 405 for `GET`, the handler answers HTTP **403** with `{"jsonrpc":"2.0","error":{"code":-32000,"message":"Forbidden: the Host header is not in allowedHosts."},"id":null}` when the `Host` header names a host outside `allowedHosts`, and with "Forbidden: the Origin header is not in allowedOrigins." when an `Origin` header is present and names a host outside `allowedOrigins`. The messages are fixed and never echo the refused value. The MCP spec (2026-07-28, Streamable HTTP, "Security & Endpoint") requires servers to validate `Origin` against DNS rebinding and to answer a present, invalid `Origin` with 403.
  - Both lists default to loopback, `["localhost", "127.0.0.1", "[::1]"]`, the same names as the SDK's `localhostAllowedHostnames()`. **A deployment on any other name must list it**, for example `allowedHosts: ["mcp.example.com"]`. A list replaces the default. `"any"` turns a check off, for example behind a proxy or platform that already routes only your own names.
  - Entries are hostnames without scheme, port or path (IPv6 in brackets), compared case-insensitively and port-agnostically; `allowedOrigins` also takes `"<scheme>://*"` for a non-web scheme (`"moz-extension://*"`). An entry that could never match (`"https://x"`, `"x:443"`, `"*.x"`, `"::1"`) throws a `TypeError` when the handler is created.
  - A request without `Origin` passes the Origin check: MCP clients that are not browsers do not send one. A request without a `Host` header (a `Request` built in-process, as in tests) is not Host-checked; browsers always send `Host`.
  - Behind a proxy that rewrites `Host` (Next.js rewrites to another host do), list the name the proxy sends. The Host check then sees that name, not the browser's, so the Origin check is what refuses a rebinding page. Checked in run 6 on the compose stack: through the playground's rewrites, a request with `Host: rebind.attacker.example:3000` was served, because the rewrite gives the backend its own name (`backend:3001`) as Host, while a request with that domain as `Origin` got the 403.
  - Parsing uses the SDK's `validateHostHeader` and `validateOriginHeader` (`@modelcontextprotocol/server` 2.6.0), so a `null` or unparsable `Origin` is refused, as there. The response body is this package's own, so it carries no request value.
  - Why both: a page on an attacker's domain that resolves to 127.0.0.1 sends that domain as `Host` and as `Origin`. Cross-site requests from other pages were already refused, because the SDK requires `Content-Type: application/json` (415 otherwise) and the handler never answers a CORS preflight.

---

## `@trpc-mcp/ai-sdk`

```ts
async function toAiSdkTools<TRouter extends AnyRouter, Ctx>(
  opts: AiSdkToolsOptions<TRouter, Ctx>
): Promise<ToolSet>;

type AiSdkToolsOptions<TRouter, Ctx> = ToolSource<TRouter, Ctx> & {
  /** Use this context instead of calling createContext (lists tools; runs calls unless createCallContext is set). */
  context?: Ctx;
  /** Build the context for each tool call. The tool list still comes from context/createContext. */
  createCallContext?: (call: AiSdkToolCall) => Ctx | Promise<Ctx>;
  /** Receives progress events emitted via ctx.mcp.progress. */
  onProgress?: (event: { progress: number; total?: number; message?: string }) => void;
};

interface AiSdkToolCall {
  toolName: string;
  /** ai's ToolExecutionOptions: toolCallId, messages, abortSignal, context (= toolsContext[toolName]). */
  options: ToolExecutionOptions<unknown>;
}
```

> **Warning: the context decides who the caller is.** Without `createCallContext`, every call runs with the context the toolset was built with. Never cache one toolset and share it across users or requests: every user would act as the first one. Build the toolset per request, or pass `createCallContext`.

- Each exposed, policy-visible procedure becomes `tool({ description, inputSchema, execute })`. The list is computed once, when the toolset is built, from `context` or `createContext({ transport: "ai-sdk" })`.
- `inputSchema` is the procedure's JSON Schema via the AI SDK `jsonSchema()` helper (no client-side validation; tRPC validates on call).
- `execute` calls `registry.call` with the call's context and forwards the model loop's `abortSignal`. The call's context is `createCallContext(call)` when given (once per `execute`), otherwise the toolset's context.
- `createCallContext`: policy and middleware run again with the per-call context, so a caller with fewer rights than the build-time context gets `NOT_FOUND` or `UNAUTHORIZED` results; the model still sees the names and schemas visible to the build-time context, so build the toolset with the least privileged caller who should see them. Derive identity only from trusted server-side data (a closure over the request's session, or `toolsContext` you set), never from `options.messages`. If it throws, the procedure does not run and the model gets `{ error: { code: "UNAUTHORIZED", message: "Tool call context could not be built." } }`. ai 7 passes `toolsContext[toolName]` as `options.context`, but types `toolsContext` only for tools that declare a `contextSchema` (these tools do not), so passing it needs a cast.
- Success returns the procedure's data as-is; failures return a structured `{ error: { code, message } }` result so the model can recover, rather than throwing.
- Verified against `ai@7.0.161` (`tool({ inputSchema })`, `jsonSchema()`, `ToolSet`, `ToolExecutionOptions`, `toolsContext`, `MockLanguageModelV4`).

---

## `@trpc-mcp/otel`

```ts
function withTracing<TRegistry extends ToolRegistry>(
  registry: TRegistry,
  opts?: TracingOptions
): TRegistry;

interface TracingOptions {
  tracerName?: string;       // default "@trpc-mcp/otel"
  recordIo?: boolean;        // default false
  ioAttributeLimit?: number; // default 4096
}
```

**Span:** `trpc-mcp.tool.call` (one per `registry.call`)

| Attribute | Value |
|---|---|
| `trpc_mcp.tool.name` | tool name |
| `trpc_mcp.tool.path` | procedure path |
| `trpc_mcp.tool.type` | query or mutation |
| `trpc_mcp.transport` | stdio, http, ai-sdk, task, or your own value (from CallOptions.transport) |
| `trpc_mcp.result` | ok, error, denied |
| `trpc_mcp.error.code` | on failure |
| `trpc_mcp.io.input` / `trpc_mcp.io.output` | only with `recordIo: true`, truncated at `ioAttributeLimit` |

Tool input and output are **not** recorded by default. Exceptions are recorded by code only — raw messages and stacks never reach spans. The wrapper preserves the registry's type.

---

## Durable tasks (T2)

Protocol: MCP Tasks extension `io.modelcontextprotocol/tasks` (spec 2026-07-28), served through the SDK's `TasksExtension` (`@modelcontextprotocol/server/ext/tasks`, 2.6.0, experimental). Design and rules: DURABLE_TASKS.md.

> **Experimental.** Every durable-task export (`meta.mcp.task`, `ToolDefinition.task`, `CallOptions.awaitProcedure`, the task types and classes in core, `McpServerIdentity.tasks` and `McpTasksOptions` in mcp, and all of `@trpc-mcp/tasks-bullmq`) is tagged `@experimental` and may change in a minor release while the SDK's Tasks extension is experimental.

### Opt-in per tool
```ts
.meta({ mcp: { expose: true, task: "optional" | "required" } })
```
- `"optional"`: a 2026-07-28 request that declares the extension gets a task handle (`resultType: "task"`); any other request runs the call normally.
- `"required"`: requests without the extension (including every 2025-era request) get JSON-RPC `-32021` (Missing Required Client Capability).
- Anonymous callers (`principal(ctx)` returns `undefined`) never get a task: `"optional"` runs normally, `"required"` returns an `UNAUTHORIZED` tool error.
- Tools hidden by policy return the usual `NOT_FOUND` tool result, never a task or `-32021`.
- `toAiSdkTools` omits `"required"` tools and runs `"optional"` ones normally.

### `@trpc-mcp/core`
```ts
interface TaskPrincipal { id: string; tenantId?: string; claims?: Record<string, string | number | boolean | readonly string[]> }

interface TaskStore {
  create(p: CreateTaskParams): Promise<TaskView>;          // durable before resolving
  get(taskId: string, ownerKey: string): Promise<TaskView | undefined>;
  exists(taskId: string, ownerKey: string): Promise<boolean>;
  cancel(taskId: string, ownerKey: string): Promise<boolean>;
  claim(taskId: string, lease: WorkerLease): Promise<ClaimedTask | undefined>; // once-only
  heartbeat(taskId: string, lease: WorkerLease, patch?: { statusMessage?: string }): Promise<"ok" | "cancel-requested" | "lost">;
  settle(taskId: string, lease: WorkerLease, outcome: TaskOutcome): Promise<boolean>; // compare-and-set
  reconcile(opts: { unclaimedAfterMs: number }): Promise<ReconcileResult>;
}
interface TaskExecutor { submit(taskId: string): Promise<void>; start(run: TaskRunner): Promise<void>; stop(opts?: { drain?: boolean }): Promise<void> }

class InMemoryTaskStore implements TaskStore    // options (InMemoryTaskStoreOptions): { now?, createTaskId?, retentionMs?, maxActiveTasksPerPrincipal? }; not restart-safe; .size for tests
                                                // retentionMs: RangeError unless finite and 0 to Number.MAX_SAFE_INTEGER (run 6)
class InProcessTaskExecutor implements TaskExecutor // options (InProcessTaskExecutorOptions): { concurrency? } (default 4); not restart-safe
function createTaskRunner<Ctx>(o: TaskRunnerOptions<Ctx>): TaskRunner;
// TaskRunnerOptions: { store; registry: Pick<ToolRegistry, "call">; createTaskContext: CreateTaskContext<Ctx>; workerId?; leaseMs? (30 s); heartbeatMs? (leaseMs / 3, at least 10) }
// Since run 6: RangeError unless leaseMs is 1 to 2147483647 ms and heartbeatMs is at least 1 ms and less than leaseMs.
type CreateTaskContext<Ctx> = (principal: TaskPrincipal, info: { taskId: string; tool: string }) => Ctx | Promise<Ctx>;
function startTaskReconciler(o: ReconcilerOptions): TaskReconciler;
// ReconcilerOptions: { store; executor: Pick<TaskExecutor, "submit">; unclaimedAfterMs? (30 s); intervalMs? (10 s) }
// TaskReconciler: { runOnce(): Promise<{ resubmitted; interrupted; expired }>; stop(): void }
function normalizePrincipal(value: unknown): TaskPrincipal; // plain JSON only, <= MAX_PRINCIPAL_SIZE (4096 UTF-8 bytes), no claim named "__proto__" (run 6); else TaskPrincipalError
function principalKey(p: TaskPrincipal): string;          // ownership key: tenantId + id
const MAX_PRINCIPAL_SIZE = 4096;
class TaskPrincipalError extends Error {}

const DEFAULT_RETENTION_MS = 3_600_000;                   // stores keep finished results this long
const INTERRUPTED_FAILURE = { code: -32603, message: "Task interrupted" };
function assertValidTtl(ttlMs: number): void;             // RangeError unless finite and positive

const DEFAULT_MAX_ACTIVE_TASKS_PER_PRINCIPAL = 10;
class TaskQuotaExceededError extends Error { readonly name: "TaskQuotaExceededError"; readonly limit: number }
function taskQuotaMessage(limit: number): string;         // the caller-facing message
function assertValidTaskQuota(limit: number): void;       // RangeError unless a positive integer or Infinity
```
- Other exported task types: `TaskStatus` (`working` | `completed` | `failed` | `cancelled`), `TaskView`, `TaskOutcome`, `CreateTaskParams`, `ClaimedTask`, `WorkerLease`, `HeartbeatResult`, `ReconcileResult`, `TaskClaimValue`, `TaskRunner`. Field-level notes are in DATA.md.
- `registry.resolve(name, ctx)`: policy-aware lookup; unknown and denied both give `undefined`.
- `CallOptions.awaitProcedure`: wait for the procedure to really end after an abort and report the real outcome (used by the runner, D5). `CallOptions.transport` accepts `"task"`.
- `ToolDefinition.task` carries the mode.
- Results: any `ToolCallResult` (including tool errors, `TIMEOUT`, `CANCELLED`) is stored as `completed`; `failed` is only infrastructure, today `{ code: -32603, message: "Task interrupted" }` for an expired worker lease.
- Cancellation (D5): a queued task or a running query becomes `cancelled` immediately; a running mutation stays `working` ("Cancellation requested") until the procedure ends, then records `cancelled` (if it gave up via `CLIENT_CLOSED_REQUEST`) or its actual result.
- No automatic retries (D6): `claim` succeeds once per task, ever. The reconciler re-submits tasks never claimed within `unclaimedAfterMs` and settles expired leases `failed`.
- TTL: finite, from creation, chosen by the server (`tasks.ttlMs`), never by the client. Inputs are deleted as soon as a task ends. On settle the TTL is extended to at least the store's `retentionMs` (default 1 hour) after completion so the result stays readable, so **a result can outlive `tasks.ttlMs`**: set `retentionMs` on the store too if the TTL is a data-retention limit. Execution timeout stays `meta.mcp.timeoutMs`. Expired tasks are deleted with inputs and results: natively by Redis key expiry in `RedisTaskStore`, and in `InMemoryTaskStore` on the next `create` (at most once per second) or read.
- Errors on the wire: a failing `TaskStore` answers task requests with JSON-RPC `-32603` "Task store unavailable." and a failed task creation with the tool error `{ code: "INTERNAL", message: "Task could not be created." }`; the store's own error message never reaches the client. A principal over `MAX_PRINCIPAL_SIZE` (4096 UTF-8 bytes of JSON) or not plain JSON is refused the same way, and owns nothing (`tasks/get` answers `-32602`).
- Progress in task mode becomes `statusMessage` only (the spec carries no progress on tasks).
- Quota: a principal may own at most `maxActiveTasksPerPrincipal` working tasks (store option on both stores; default 10, `Infinity` turns it off). Beyond it `store.create` throws `TaskQuotaExceededError`; finished, cancelled and expired tasks do not count, a running mutation with a pending cancellation does. Over MCP the call answers the tool error `{ code: "TOO_MANY_REQUESTS", message: "Task quota reached: at most 10 active tasks per caller. Wait for one to finish or cancel one, then try again." }` and creates nothing. A custom `TaskStore` should enforce a quota too; the adapter recognizes the error by class or by `name`.

### `@trpc-mcp/mcp`
```ts
// McpServerIdentity.tasks
interface McpTasksOptions<Ctx> {
  store: TaskStore;
  executor: Pick<TaskExecutor, "submit">;
  principal: (ctx: Ctx) => TaskPrincipal | undefined; // undefined = anonymous: never gets a task
  ttlMs?: number;          // default 1 hour (DEFAULT_TASK_TTL_MS); finite and positive
  pollIntervalMs?: number; // default 1000 (DEFAULT_TASK_POLL_INTERVAL_MS); finite and at least 1
  // Since run 6 both are checked when createHttpHandler, serveStdio or createMcpServer is
  // called, and a bad value throws a RangeError there (before: per request, or never).
}
const DEFAULT_TASK_TTL_MS = 3_600_000;
const DEFAULT_TASK_POLL_INTERVAL_MS = 1000;
```
- With `tasks`, `createHttpHandler` and `serveStdio` build the context before the server (the principal must be known synchronously for `tasks/*`). The server is an SDK `McpServer` carrying `TasksExtension`; our low-level `tools/*` handlers are unchanged.
- `tasks/get`, `tasks/update` (acknowledge only), `tasks/cancel`: 2026-07-28 only (`-32601` on 2025-era); `-32021` without the extension; `-32602` for unknown, expired and foreign tasks (identical answers).
- Without `tasks`, `meta.mcp.task` is ignored and the extension is not advertised.
- Over stateless HTTP every poll is a new request: the owner is re-derived from that request's context.
## `@trpc-mcp/tasks-bullmq` (T3)

```ts
class RedisTaskStore implements TaskStore {
  constructor(o: RedisTaskStoreOptions);
}
interface RedisTaskStoreOptions {
  redis: RedisLike;
  prefix?: string;                     // default "trpc-mcp:tasks:"
  retentionMs?: number;                // default 1 hour; rounded down; RangeError unless finite and 0 to Number.MAX_SAFE_INTEGER (run 5)
  createTaskId?: () => string;         // default crypto.randomUUID(); ids must match [A-Za-z0-9_-]{1,128} and not be an integer such as "123" (BullMQ refuses those as job ids; run 6)
  maxActiveTasksPerPrincipal?: number; // default 10; Infinity turns the quota off
  reconcileBatchSize?: number;         // ZSCAN COUNT per reconcile script, default 100
}
// RedisTaskStore.create also throws a RangeError for ttlMs above Number.MAX_SAFE_INTEGER (run 5) or under 1 ms (run 6), before anything is written.
// settle stores the fixed tool error "The tool result could not be serialized." for a result JSON cannot hold (run 6).
interface RedisLike { eval(script, numKeys, ...args): Promise<unknown>; hgetall(key): Promise<Record<string, string>> }
class BullMqTaskExecutor implements TaskExecutor {
  constructor(o: BullMqTaskExecutorOptions);
}
interface BullMqTaskExecutorOptions {
  connection: ConnectionOptions; // BullMQ's; an ioredis client needs maxRetriesPerRequest: null
  queueName?: string;            // default "trpc-mcp-tasks"
  prefix?: string;               // BullMQ key prefix
  concurrency?: number;          // default 4
  onError?: (e: Error) => void;
}
```
- Store: one Redis hash per task (`{prefix}task:{id}`), a sorted set of working ids (`{prefix}working`), and one sorted set per principal of its working tasks scored by deadline (`{prefix}owner:{sha1(ownerKey)}`, for the quota; it expires with its longest task). Each state change is a Lua script using the Redis clock, so create (quota check included), claim, heartbeat, settle and cancel are atomic across processes. Native key expiry implements the TTL. Single instance only (scripts touch keys they do not declare).
- `reconcile` runs one short script per ZSCAN batch of about `reconcileBatchSize` working ids (a set of 128 or fewer comes back in one batch), so Redis serves other clients between batches; measured on Redis 8.10 with 20,000 working tasks, the longest script took 12 ms (one script over the whole set: 135 ms). No code path uses `KEYS`.
- Executor: job data `{ taskId }` only (`TaskJobData`), `jobId = taskId` (a re-submit of a waiting task is a no-op), `attempts: 1`, `maxStalledCount: 0`, `removeOnComplete: true`, `removeOnFail: { count: 1000 }`. Defaults: `queueName` `trpc-mcp-tasks`, `concurrency` 4, BullMQ's own key prefix. `stop({ drain: true })` waits for running jobs.
- `submit` removes a failed job with the same id before adding (since run 6). A job can fail before its task is claimed (the claim rejected, or the worker died first), and BullMQ ignores `add` while that job exists, so the task stayed `working` until its TTL. Now the reconciler's next re-submission runs it. A task that was claimed is still never run again: the store refuses a second claim.
- Verified against bullmq 6.5.4, ioredis 6.0.0, Redis 8.10.2. Restart behaviour is covered by `packages/tasks-bullmq/test/restart.test.ts` (real processes, SIGKILL, optional Redis container restart).

## Error codes (sanitized)

`BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `TIMEOUT`, `CANCELLED`, `TOO_MANY_REQUESTS`, `INTERNAL`

Unknown tool and denied tool both return `NOT_FOUND` to avoid leaking hidden tool names. `TOO_MANY_REQUESTS` (since run 3) comes from a `TRPCError` with that code (for example your rate-limit middleware; its message is kept) and from the task quota.

---

## Long-running tools contract (Phases 5)

The registry injects an `mcp` fragment into the context of EVERY call:

```ts
interface McpToolContext {
  /** Report progress; no-op unless the transport provided a sink. */
  progress: (value: number, total?: number, message?: string) => void;
  /** Aborts on client cancellation or when timeoutMs elapses. */
  signal: AbortSignal;
}
```

- Procedures read it via their context type (`ctx.mcp?.progress(...)`); declare
  `mcp?: McpToolContext` in your tRPC context type.
- `meta.mcp.timeoutMs` bounds the call. (`meta.mcp.longRunning` was removed: nothing read it. Use `meta.mcp.task` for work that should outlive the request.)
- MCP: progress flows as `notifications/progress` when the client sent a
  `progressToken`; client cancellation aborts the handler's `ctx.mcpReq.signal`,
  which the registry links to `ctx.mcp.signal`; the call then returns `CANCELLED`.
- AI SDK: the model loop's `abortSignal` is forwarded; progress reaches
  `toAiSdkTools`' `onProgress` option.
- Timeouts: the registry races the call and returns `TIMEOUT` even if the
  procedure ignores the signal; `ctx.mcp.signal` is aborted so well-behaved
  procedures stop early.
- See `examples/bullmq-jobs` for a queue-backed example (contract is
  BullMQ-independent).

---

# Part 2: Playground and example backend

Base URL (dev): `http://localhost:3001` (backend), `http://localhost:3000` (playground).

## Auth
Better Auth routes mounted at `/api/auth/*` (sign-in, sign-up, session, organization endpoints).

## tRPC (`/trpc`)
Application procedures used as tools:

| Procedure | Type | Exposed | Notes |
|---|---|---|---|
| `notes.search` | query | yes | `{ query: string, limit?: number }` (1-50, default 10) |
| `notes.create` | mutation | yes | `{ title, body?, tags? }`, not viewers |
| `notes.delete` | mutation | yes | `{ id }` (uuid); destructive hint, admin and owner only |
| `tasks.list` | query | yes | `{ status? }` (`todo`, `doing`, `done`) |
| `tasks.update` | mutation | yes | `{ id, status }`, not viewers |
| `reports.generate` | mutation | yes | durable task (`task: "optional"`), owners and admins; `{ from, to, format?, pages? }` (dates; `csv` or `pdf`; 1-20 pages, default 5) |
| `reports.status` | query | no | `meta.mcp.expose: false`: never a tool |

Implemented in `examples/backend` (Phase 7). Visibility follows the DATA.md matrix (`src/policy.ts`); middleware enforces the same roles.

## REST (playground support)

| Method | Path | Description |
|---|---|---|
| GET | `/api/tools` | Tools visible to the current session (after policy) |
| POST | `/api/tools/:name/call` | Invoke a tool with JSON body; logs to `tool_calls` |
| GET | `/api/tool-calls` | Paginated call log (`?tool=&status=&cursor=`) |
| GET | `/api/stats/latency` | Aggregated latency per tool for ECharts |
| GET | `/api/stats/usage` | Call counts over time |
| POST | `/api/chat` | AI SDK streaming chat endpoint (`streamText` with exposed tools; UI message stream). Uses a real model when `ANTHROPIC_API_KEY` (`claude-haiku-4-5`) or `OPENAI_API_KEY` (`gpt-5-mini`) is set (Anthropic first; `CHAT_MODEL` overrides the id), otherwise a scripted demo model that needs no key |
| GET | `/api/me` | Current user, organization and role |
| POST | `/api/tasks` | Start a durable task `{ tool, input }` (tools with `meta.mcp.task` only); 202 with the task; 429 `{ error }` when the caller already has 10 working tasks |
| GET | `/api/tasks/:id` | Task status (owner only; others get 404) |
| POST | `/api/tasks/:id/cancel` | Cancel (D5 semantics) |
| GET | `/health` | Liveness and readiness |

## MCP over HTTP

| Method | Path | Description |
|---|---|---|
| POST | `/mcp` | Streamable HTTP MCP endpoint, both protocol eras, durable tasks. Auth: `Authorization: Bearer <session token>` (Better Auth bearer plugin; the token is the `set-auth-token` header of sign-in). GET/DELETE answer 405 (stateless) |

## Socket.IO (`/socket.io`)

| Event | Direction | Payload |
|---|---|---|
| `job:subscribe` | client to server | `{ jobId }` |
| `job:progress` | server to client | `{ jobId, status, message }` (task `statusMessage`) |
| `job:done` | server to client | `{ jobId, result }` (the stored `ToolCallResult`) |
| `job:failed` | server to client | `{ jobId, error }` |
| `toolcall:new` | server to client | `ToolCallRow` (live log) |

Rooms: `org:{organizationId}` (tool-call log). Job events go to the subscribing socket after an owner check. The Redis adapter handles multi-instance fan-out.