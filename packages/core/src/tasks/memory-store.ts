import type { ToolCallResult } from "../types.js";
import { principalKey } from "./principal.js";
import {
  assertValidTaskQuota,
  DEFAULT_MAX_ACTIVE_TASKS_PER_PRINCIPAL,
  TaskQuotaExceededError,
} from "./quota.js";
import type {
  ClaimedTask,
  CreateTaskParams,
  HeartbeatResult,
  ReconcileResult,
  TaskOutcome,
  TaskStatus,
  TaskStore,
  TaskView,
  WorkerLease,
} from "./types.js";

/** @experimental */
export interface InMemoryTaskStoreOptions {
  /** Clock, for tests. Default `Date.now`. */
  now?: () => number;
  /** Task id factory. Default `crypto.randomUUID()` (122 random bits). */
  createTaskId?: () => string;
  /**
   * How long a finished task stays readable, ms. Default 1 hour. The
   * constructor throws a `RangeError` unless it is finite and from 0 to
   * `Number.MAX_SAFE_INTEGER`.
   */
  retentionMs?: number;
  /**
   * Working tasks one principal may own at a time; `create` throws
   * `TaskQuotaExceededError` beyond it. Default 10; `Infinity` turns it off.
   */
  maxActiveTasksPerPrincipal?: number;
}

interface TaskRecord {
  taskId: string;
  ownerKey: string;
  tool: string;
  toolType: ClaimedTask["toolType"];
  input: unknown;
  principal: ClaimedTask["principal"];
  status: TaskStatus;
  statusMessage?: string;
  createdAt: number;
  lastUpdatedAt: number;
  ttlMs: number;
  pollIntervalMs?: number;
  result?: ToolCallResult;
  failure?: { code: number; message: string };
  claimedBy?: string;
  leaseExpiresAt?: number;
  cancelRequested: boolean;
  lastSubmittedCheckAt: number;
}

/**
 * How long a finished task stays readable by default, ms (1 hour).
 * @experimental
 */
export const DEFAULT_RETENTION_MS = 60 * 60 * 1000;

/**
 * Error code and message used for tasks whose worker went away.
 * @experimental
 */
export const INTERRUPTED_FAILURE = { code: -32603, message: "Task interrupted" } as const;

/**
 * Throws a `RangeError` unless `ttlMs` is finite and positive.
 * @experimental
 */
export function assertValidTtl(ttlMs: number): void {
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new RangeError("Task ttlMs must be a finite positive number.");
  }
}

/**
 * A copy of `result`, or, when it holds something that cannot be copied (a
 * function, a symbol), the fixed tool error the MCP adapter answers for a
 * result it cannot serialize. Throwing here instead would leave a finished
 * task to end "Task interrupted".
 */
function copyResult(result: ToolCallResult): ToolCallResult {
  try {
    return structuredClone(result);
  } catch {
    return {
      ok: false,
      error: { code: "INTERNAL", message: "The tool result could not be serialized." },
      durationMs: result.durationMs,
    };
  }
}

function toView(record: TaskRecord): TaskView {
  return {
    taskId: record.taskId,
    tool: record.tool,
    status: record.status,
    ...(record.statusMessage !== undefined ? { statusMessage: record.statusMessage } : {}),
    createdAt: new Date(record.createdAt).toISOString(),
    lastUpdatedAt: new Date(record.lastUpdatedAt).toISOString(),
    ttlMs: record.ttlMs,
    ...(record.pollIntervalMs !== undefined ? { pollIntervalMs: record.pollIntervalMs } : {}),
    ...(record.result !== undefined ? { result: structuredClone(record.result) } : {}),
    ...(record.failure !== undefined ? { failure: { ...record.failure } } : {}),
  };
}

/**
 * In-memory `TaskStore` for tests and local use. Not restart-safe: every
 * task is lost when the process exits.
 * @experimental
 */
export class InMemoryTaskStore implements TaskStore {
  readonly #records = new Map<string, TaskRecord>();
  readonly #now: () => number;
  readonly #createTaskId: () => string;
  readonly #retentionMs: number;
  readonly #maxActive: number;
  #lastSweepAt = Number.NEGATIVE_INFINITY;

  constructor(options: InMemoryTaskStoreOptions = {}) {
    this.#now = options.now ?? Date.now;
    this.#createTaskId = options.createTaskId ?? (() => globalThis.crypto.randomUUID());
    const retentionMs = options.retentionMs ?? DEFAULT_RETENTION_MS;
    // Infinity would reach the wire as a null ttlMs, and NaN would never expire.
    if (!(retentionMs >= 0 && retentionMs <= Number.MAX_SAFE_INTEGER)) {
      throw new RangeError(
        "retentionMs must be a finite number from 0 to Number.MAX_SAFE_INTEGER.",
      );
    }
    this.#retentionMs = retentionMs;
    this.#maxActive = options.maxActiveTasksPerPrincipal ?? DEFAULT_MAX_ACTIVE_TASKS_PER_PRINCIPAL;
    assertValidTaskQuota(this.#maxActive);
  }

  /** Number of stored tasks (including expired ones not yet swept). For tests. */
  get size(): number {
    return this.#records.size;
  }

  #live(taskId: string): TaskRecord | undefined {
    const record = this.#records.get(taskId);
    if (record === undefined) return undefined;
    if (this.#now() >= record.createdAt + record.ttlMs) {
      this.#records.delete(taskId);
      return undefined;
    }
    return record;
  }

  /**
   * Delete every expired record, input and result included. Runs on create,
   * so expired data does not wait for a read or a reconciler pass to leave
   * memory; at most once per second of store time.
   */
  #sweep(now: number): void {
    if (now - this.#lastSweepAt < 1000) return;
    this.#lastSweepAt = now;
    for (const [taskId, record] of this.#records) {
      if (now >= record.createdAt + record.ttlMs) this.#records.delete(taskId);
    }
  }

  #owned(taskId: string, ownerKey: string): TaskRecord | undefined {
    const record = this.#live(taskId);
    return record !== undefined && record.ownerKey === ownerKey ? record : undefined;
  }

  #terminate(record: TaskRecord, status: Exclude<TaskStatus, "working">): void {
    const now = this.#now();
    record.status = status;
    record.lastUpdatedAt = now;
    record.input = undefined;
    record.leaseExpiresAt = undefined;
    // Keep the result readable for the retention window (the spec lets ttlMs change).
    record.ttlMs = Math.max(record.ttlMs, now - record.createdAt + this.#retentionMs);
  }

  async create(params: CreateTaskParams): Promise<TaskView> {
    assertValidTtl(params.ttlMs);
    const now = this.#now();
    this.#sweep(now);
    const ownerKey = principalKey(params.principal);
    // Counted and inserted with no await in between, so concurrent creates
    // cannot both pass the check.
    if (this.#maxActive !== Number.POSITIVE_INFINITY) {
      let active = 0;
      for (const other of this.#records.values()) {
        if (
          other.ownerKey === ownerKey &&
          other.status === "working" &&
          now < other.createdAt + other.ttlMs
        ) {
          active += 1;
        }
      }
      if (active >= this.#maxActive) throw new TaskQuotaExceededError(this.#maxActive);
    }
    const record: TaskRecord = {
      taskId: this.#createTaskId(),
      ownerKey,
      tool: params.tool,
      toolType: params.toolType,
      input: structuredClone(params.input),
      principal: structuredClone(params.principal),
      status: "working",
      createdAt: now,
      lastUpdatedAt: now,
      ttlMs: params.ttlMs,
      ...(params.pollIntervalMs !== undefined ? { pollIntervalMs: params.pollIntervalMs } : {}),
      cancelRequested: false,
      lastSubmittedCheckAt: now,
    };
    if (this.#records.has(record.taskId)) throw new Error("Task id collision.");
    this.#records.set(record.taskId, record);
    return toView(record);
  }

  async get(taskId: string, ownerKey: string): Promise<TaskView | undefined> {
    const record = this.#owned(taskId, ownerKey);
    return record === undefined ? undefined : toView(record);
  }

  async exists(taskId: string, ownerKey: string): Promise<boolean> {
    return this.#owned(taskId, ownerKey) !== undefined;
  }

  async cancel(taskId: string, ownerKey: string): Promise<boolean> {
    const record = this.#owned(taskId, ownerKey);
    if (record === undefined) return false;
    if (record.status !== "working") return true;
    record.cancelRequested = true;
    record.lastUpdatedAt = this.#now();
    if (record.claimedBy === undefined || record.toolType === "query") {
      // D5: queued tasks and running queries are cancelled immediately.
      this.#terminate(record, "cancelled");
    } else {
      // D5: a running mutation stays working until its procedure ends.
      record.statusMessage = "Cancellation requested";
    }
    return true;
  }

  async claim(taskId: string, lease: WorkerLease): Promise<ClaimedTask | undefined> {
    const record = this.#live(taskId);
    if (record === undefined || record.status !== "working" || record.claimedBy !== undefined) {
      return undefined;
    }
    record.claimedBy = lease.workerId;
    record.leaseExpiresAt = this.#now() + lease.leaseMs;
    record.lastUpdatedAt = this.#now();
    return {
      taskId: record.taskId,
      tool: record.tool,
      toolType: record.toolType,
      input: structuredClone(record.input),
      principal: structuredClone(record.principal),
    };
  }

  async heartbeat(
    taskId: string,
    lease: WorkerLease,
    patch?: { statusMessage?: string },
  ): Promise<HeartbeatResult> {
    const record = this.#live(taskId);
    if (record === undefined || record.claimedBy !== lease.workerId) return "lost";
    if (record.status === "cancelled") return "cancel-requested";
    if (record.status !== "working") return "lost";
    const now = this.#now();
    if (record.leaseExpiresAt !== undefined && now > record.leaseExpiresAt) return "lost";
    record.leaseExpiresAt = now + lease.leaseMs;
    if (patch?.statusMessage !== undefined && !record.cancelRequested) {
      record.statusMessage = patch.statusMessage;
      record.lastUpdatedAt = now;
    }
    return record.cancelRequested ? "cancel-requested" : "ok";
  }

  async settle(taskId: string, lease: WorkerLease, outcome: TaskOutcome): Promise<boolean> {
    const record = this.#live(taskId);
    if (
      record === undefined ||
      record.status !== "working" ||
      record.claimedBy !== lease.workerId
    ) {
      return false;
    }
    if (record.leaseExpiresAt !== undefined && this.#now() > record.leaseExpiresAt) return false;
    if (outcome.kind === "completed") {
      const result = copyResult(outcome.result);
      record.result = result;
      record.statusMessage = result.ok ? "Completed" : "Completed with a tool error";
      this.#terminate(record, "completed");
    } else if (outcome.kind === "cancelled") {
      record.statusMessage = "Cancelled";
      this.#terminate(record, "cancelled");
    } else {
      record.failure = { code: outcome.code, message: outcome.message };
      record.statusMessage = outcome.message;
      this.#terminate(record, "failed");
    }
    return true;
  }

  async reconcile(opts: { unclaimedAfterMs: number }): Promise<ReconcileResult> {
    const now = this.#now();
    const result: ReconcileResult = { unclaimed: [], interrupted: [], expired: 0 };
    for (const [taskId, record] of this.#records) {
      if (now >= record.createdAt + record.ttlMs) {
        this.#records.delete(taskId);
        result.expired += 1;
        continue;
      }
      if (record.status !== "working") continue;
      if (record.claimedBy === undefined) {
        if (now - record.lastSubmittedCheckAt >= opts.unclaimedAfterMs) {
          record.lastSubmittedCheckAt = now;
          result.unclaimed.push(taskId);
        }
      } else if (record.leaseExpiresAt !== undefined && now > record.leaseExpiresAt) {
        record.failure = { ...INTERRUPTED_FAILURE };
        record.statusMessage = INTERRUPTED_FAILURE.message;
        this.#terminate(record, "failed");
        result.interrupted.push(taskId);
      }
    }
    return result;
  }
}
