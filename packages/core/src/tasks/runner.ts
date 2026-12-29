import type { ToolRegistry } from "../registry.js";
import type { ToolCallResult } from "../types.js";
import type {
  CreateTaskContext,
  TaskExecutor,
  TaskRunner,
  TaskStore,
  WorkerLease,
} from "./types.js";

/** @experimental */
export interface TaskRunnerOptions<Ctx> {
  store: TaskStore;
  // The runner only calls `call`; the router type is irrelevant here.
  registry: Pick<ToolRegistry<unknown, Ctx>, "call">;
  /** Rebuild a context from the stored principal. Never the request's `createContext`. */
  createTaskContext: CreateTaskContext<Ctx>;
  /** Default: a random id per runner. */
  workerId?: string;
  /** Lease length, ms, from 1 to 2147483647. Default 30 s. */
  leaseMs?: number;
  /** Heartbeat interval, ms: at least 1 and less than `leaseMs`. Default `leaseMs / 3`, at least 10. */
  heartbeatMs?: number;
}

/** The longest delay timers honour; Node turns a longer or NaN one into 1 ms. */
const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

const CONTEXT_FAILED: ToolCallResult = {
  ok: false,
  error: { code: "UNAUTHORIZED", message: "Task context could not be rebuilt." },
  durationMs: 0,
};

/**
 * Build the function that executes one task: claim it (once, ever), rebuild
 * a context from the stored principal, call the tool through the registry
 * (policy and tRPC middleware run again), and settle the actual outcome.
 *
 * - Tool errors are `completed` results; only infrastructure is `failed`.
 * - Cancellation: the heartbeat reports a cancel request, the runner aborts
 *   `ctx.mcp.signal` and waits for the procedure (D5).
 * - A lost lease means another party settled the task (`interrupted`); the
 *   runner then stops without writing.
 *
 * @throws RangeError when `leaseMs` is not from 1 to 2147483647 ms, or the
 *   heartbeat is not at least 1 ms and shorter than the lease.
 * @experimental
 */
export function createTaskRunner<Ctx>(options: TaskRunnerOptions<Ctx>): TaskRunner {
  const leaseMs = options.leaseMs ?? 30_000;
  // NaN fails both comparisons: its heartbeat would fire every millisecond,
  // and a NaN lease never compares as expired.
  if (!(leaseMs >= 1 && leaseMs <= MAX_TIMER_DELAY_MS)) {
    throw new RangeError(
      `createTaskRunner: leaseMs must be a number of milliseconds from 1 to ${MAX_TIMER_DELAY_MS}.`,
    );
  }
  const heartbeatMs = options.heartbeatMs ?? Math.max(10, Math.floor(leaseMs / 3));
  // A beat as long as the lease lets it lapse between beats.
  if (!(heartbeatMs >= 1 && heartbeatMs < leaseMs)) {
    throw new RangeError(
      "createTaskRunner: heartbeatMs must be at least 1 ms and less than leaseMs (by default it is a third of leaseMs, at least 10 ms).",
    );
  }
  const lease: WorkerLease = {
    workerId: options.workerId ?? `worker-${globalThis.crypto.randomUUID()}`,
    leaseMs,
  };
  const { store, registry } = options;

  return async (taskId: string): Promise<void> => {
    const claimed = await store.claim(taskId, lease);
    if (claimed === undefined) return; // unknown, terminal, or already claimed: never run twice

    const controller = new AbortController();
    let cancelRequested = false;
    let lost = false;
    let pendingMessage: string | undefined;

    const beat = async (): Promise<void> => {
      const message = pendingMessage;
      pendingMessage = undefined;
      try {
        const state = await store.heartbeat(
          taskId,
          lease,
          message !== undefined ? { statusMessage: message } : undefined,
        );
        if (state === "cancel-requested" && !cancelRequested) {
          cancelRequested = true;
          controller.abort();
        } else if (state === "lost" && !lost) {
          lost = true;
          controller.abort();
        }
      } catch {
        // A failing store heartbeat is treated like a missed beat; the lease
        // decides. Never crash the worker.
      }
    };
    const timer = setInterval(() => void beat(), heartbeatMs);
    timer.unref?.();

    try {
      let ctx: Ctx;
      try {
        ctx = await options.createTaskContext(claimed.principal, {
          taskId,
          tool: claimed.tool,
        });
      } catch {
        await store.settle(taskId, lease, { kind: "completed", result: CONTEXT_FAILED });
        return;
      }

      const result = await registry.call(claimed.tool, claimed.input, ctx, {
        signal: controller.signal,
        transport: "task",
        awaitProcedure: true,
        onProgress: (event) => {
          pendingMessage =
            event.message ??
            (event.total !== undefined
              ? `${event.progress}/${event.total}`
              : String(event.progress));
        },
      });

      // One last beat picks up a cancel request that raced with completion.
      await beat();
      if (lost) return;
      if (cancelRequested && !result.ok && result.error.code === "CANCELLED") {
        await store.settle(taskId, lease, { kind: "cancelled" });
      } else {
        await store.settle(taskId, lease, { kind: "completed", result });
      }
    } catch {
      // Store failure while settling: the lease will expire and the
      // reconciler settles the task `failed` ("interrupted").
    } finally {
      clearInterval(timer);
    }
  };
}

/** @experimental */
export interface ReconcilerOptions {
  store: TaskStore;
  executor: Pick<TaskExecutor, "submit">;
  /** Re-submit tasks not claimed for this long, ms. Default 30 s. */
  unclaimedAfterMs?: number;
  /** How often to reconcile, ms. Default 10 s. */
  intervalMs?: number;
}

/** @experimental */
export interface TaskReconciler {
  /** One pass; resolves with what it did. */
  runOnce(): Promise<{ resubmitted: number; interrupted: number; expired: number }>;
  stop(): void;
}

/**
 * Solves the two durable-task gaps (DURABLE_TASKS.md open problems A, B):
 * a crash between `store.create` and `executor.submit` (tasks never claimed
 * are re-submitted; safe because `claim` is once-only), and workers that
 * died holding a lease (the store settles them `failed`, "Task interrupted").
 * @experimental
 */
export function startTaskReconciler(options: ReconcilerOptions): TaskReconciler {
  const unclaimedAfterMs = options.unclaimedAfterMs ?? 30_000;
  const intervalMs = options.intervalMs ?? 10_000;
  let running: Promise<unknown> | undefined;

  const runOnce = async (): Promise<{
    resubmitted: number;
    interrupted: number;
    expired: number;
  }> => {
    const { unclaimed, interrupted, expired } = await options.store.reconcile({ unclaimedAfterMs });
    let resubmitted = 0;
    for (const taskId of unclaimed) {
      try {
        await options.executor.submit(taskId);
        resubmitted += 1;
      } catch {
        // Retried on the next pass.
      }
    }
    return { resubmitted, interrupted: interrupted.length, expired };
  };

  const timer = setInterval(() => {
    if (running !== undefined) return;
    running = runOnce()
      .catch(() => undefined)
      .finally(() => {
        running = undefined;
      });
  }, intervalMs);
  timer.unref?.();

  return { runOnce, stop: () => clearInterval(timer) };
}
