/**
 * Durable task contracts (DURABLE_TASKS.md). Protocol-agnostic: no MCP
 * types appear here. The mcp package maps these to the Tasks extension.
 *
 * Every export here is experimental: it follows the MCP SDK's Tasks
 * extension, itself experimental in 2.6.0, and may change in a minor release.
 */

import type { ProcedureType, ToolCallResult } from "../types.js";

/**
 * Statuses mirror the MCP Tasks extension (`input_required` is out of scope).
 * @experimental
 */
export type TaskStatus = "working" | "completed" | "failed" | "cancelled";

/**
 * A JSON value allowed in principal claims.
 * @experimental
 */
export type TaskClaimValue = string | number | boolean | readonly string[];

/**
 * Serializable identity stored with a task. Never a token, cookie, header or
 * Request object: it is persisted and later used to rebuild a context in a
 * worker. `id` plus `tenantId` form the ownership key.
 * @experimental
 */
export interface TaskPrincipal {
  readonly id: string;
  readonly tenantId?: string;
  readonly claims?: Readonly<Record<string, TaskClaimValue>>;
}

/**
 * What a client may see. `result` is set for `completed`, `failure` for `failed`.
 * @experimental
 */
export interface TaskView {
  taskId: string;
  /** Tool name the task runs (visible to the owner only). */
  tool: string;
  status: TaskStatus;
  statusMessage?: string;
  /** ISO 8601. */
  createdAt: string;
  /** ISO 8601. */
  lastUpdatedAt: string;
  /** Retention from creation, ms. Always finite. */
  ttlMs: number;
  pollIntervalMs?: number;
  /** The sanitized tool result, including tool-level errors. */
  result?: ToolCallResult;
  /** Infrastructure failure only (JSON-RPC error shape). */
  failure?: { code: number; message: string };
}

/**
 * What `TaskStore.create` stores.
 * @experimental
 */
export interface CreateTaskParams {
  /** Tool name; resolved again (with policy) at execution time. */
  tool: string;
  /** Procedure type, so cancellation can follow D5. */
  toolType: ProcedureType;
  /** JSON-serializable input. */
  input: unknown;
  principal: TaskPrincipal;
  /** Retention from creation, ms. Must be finite and positive. */
  ttlMs: number;
  pollIntervalMs?: number;
}

/**
 * A worker's claim on a running task.
 * @experimental
 */
export interface WorkerLease {
  workerId: string;
  leaseMs: number;
}

/**
 * What a worker gets from a successful `claim`.
 * @experimental
 */
export interface ClaimedTask {
  taskId: string;
  tool: string;
  toolType: ProcedureType;
  input: unknown;
  principal: TaskPrincipal;
}

/**
 * How a task ended, as written by the runner.
 * @experimental
 */
export type TaskOutcome =
  /** Any `ToolCallResult`, including errors, TIMEOUT and CANCELLED from a procedure that finished anyway. */
  | { kind: "completed"; result: ToolCallResult }
  /** The procedure honoured a requested cancellation. */
  | { kind: "cancelled" }
  /** Infrastructure failure only. */
  | { kind: "failed"; code: number; message: string };

/**
 * Answer to a worker heartbeat.
 * @experimental
 */
export type HeartbeatResult = "ok" | "cancel-requested" | "lost";

/**
 * What one `TaskStore.reconcile` pass did.
 * @experimental
 */
export interface ReconcileResult {
  /** Tasks never claimed within the timeout; safe to submit again because claim is once-only. */
  unclaimed: string[];
  /** Tasks whose worker lease expired; already settled `failed` ("interrupted"). */
  interrupted: string[];
  /** Expired tasks deleted with their inputs and results. */
  expired: number;
}

/**
 * A task store. Client-facing methods (`create`, `get`, `cancel`, `exists`)
 * are keyed by the principal's ownership key and answer `undefined`/`false`
 * for unknown, expired and foreign tasks alike. Execution-side methods are
 * called by the runner and reconciler only.
 * @experimental
 */
export interface TaskStore {
  /**
   * Must not resolve before `get(taskId)` would succeed. Throws
   * `TaskQuotaExceededError` when the principal already owns the maximum
   * number of working tasks (both built-in stores enforce a quota; a custom
   * store should too).
   */
  create(params: CreateTaskParams): Promise<TaskView>;
  get(taskId: string, ownerKey: string): Promise<TaskView | undefined>;
  /** Acknowledge-only lookup (for `tasks/update`). */
  exists(taskId: string, ownerKey: string): Promise<boolean>;
  /**
   * Cancellation intent (D5). A task not yet claimed, or a running query,
   * becomes `cancelled` now. A running mutation stays `working` with the
   * request recorded until its procedure ends. Idempotent on terminal tasks.
   */
  cancel(taskId: string, ownerKey: string): Promise<boolean>;

  /** Atomic and once-only: a task can be claimed a single time, ever (no automatic retries, D6). */
  claim(taskId: string, lease: WorkerLease): Promise<ClaimedTask | undefined>;
  /** Extends the lease and optionally updates `statusMessage`. */
  heartbeat(
    taskId: string,
    lease: WorkerLease,
    patch?: { statusMessage?: string },
  ): Promise<HeartbeatResult>;
  /** Compare-and-set from `working` with a matching lease. `false` if already terminal or the lease was lost. */
  settle(taskId: string, lease: WorkerLease, outcome: TaskOutcome): Promise<boolean>;
  /** Housekeeping: find unclaimed tasks, interrupt expired leases, delete expired tasks. */
  reconcile(opts: { unclaimedAfterMs: number }): Promise<ReconcileResult>;
}

/**
 * Runs one task by id. Provided by core (`createTaskRunner`).
 * @experimental
 */
export type TaskRunner = (taskId: string) => Promise<void>;

/**
 * Moves task ids from the request that created them to wherever they run.
 * @experimental
 */
export interface TaskExecutor {
  /** Resolves once the id is durably queued. Never runs the tool inside the caller's request. */
  submit(taskId: string): Promise<void>;
  start(run: TaskRunner): Promise<void>;
  stop(opts?: { drain?: boolean }): Promise<void>;
}

/**
 * Builds a context for a worker from a stored principal. Separate from `createContext` by design.
 * @experimental
 */
export type CreateTaskContext<Ctx> = (
  principal: TaskPrincipal,
  info: { taskId: string; tool: string },
) => Ctx | Promise<Ctx>;
