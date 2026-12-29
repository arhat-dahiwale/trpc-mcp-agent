/**
 * The MCP Tasks extension wiring, kept in one file (DURABLE_TASKS.md).
 *
 * The wire protocol (capability advertisement, `tasks/get|update|cancel`,
 * `-32021` for clients without the extension, `-32602` for unknown, expired
 * and foreign tasks, 2026-07-28 only) is the SDK's `TasksExtension` from
 * `@modelcontextprotocol/server/ext/tasks` (2.6.0, marked experimental).
 * This file adapts our protocol-agnostic core `TaskStore` to the SDK's store
 * interface and decides, per `tools/call`, whether a task is created.
 *
 * Verified against @modelcontextprotocol/server 2.6.0 type declarations and
 * source: `TasksExtension(store, { principal })`, `ext.create(ctx, opts)`,
 * `declaresTasksExtension(ctx)`, the SDK `TaskStore` (create/get/update/cancel
 * with `{ principal }` access), `MissingRequiredClientCapabilityError`.
 */

import {
  MissingRequiredClientCapabilityError,
  type ServerContext,
} from "@modelcontextprotocol/server";
import {
  declaresTasksExtension,
  TASKS_EXTENSION_ID,
  TasksExtension,
  type CreateTaskParams as SdkCreateTaskParams,
  type DetailedTask,
  type Task,
  type TaskAccess,
  type TaskStore as SdkTaskStore,
  type TaskToolResult,
} from "@modelcontextprotocol/server/ext/tasks";
import {
  assertValidTtl,
  normalizePrincipal,
  principalKey,
  TaskQuotaExceededError,
  taskQuotaMessage,
  type ProcedureType,
  type TaskPrincipal,
  type TaskStore,
  type TaskView,
  type ToolCallResult,
  type ToolDefinition,
} from "@trpc-mcp/core";
import type { McpTasksOptions } from "./types.js";

/**
 * Default task retention from creation, ms (1 hour).
 * @experimental
 */
export const DEFAULT_TASK_TTL_MS = 60 * 60 * 1000;
/**
 * Default suggested client polling interval, ms.
 * @experimental
 */
export const DEFAULT_TASK_POLL_INTERVAL_MS = 1000;

type CallToolWireResult = {
  content: Array<{ type: "text"; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

/** What the SDK stores in `context` for us: enough to run the tool later. */
interface StoredContext {
  tool: string;
  toolType: ProcedureType;
  input: unknown;
  principal: TaskPrincipal;
}

function isStoredContext(value: unknown): value is StoredContext {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.tool === "string" &&
    (v.toolType === "query" || v.toolType === "mutation") &&
    typeof v.principal === "object" &&
    v.principal !== null
  );
}

/**
 * Adapt a core `TaskStore` to the SDK's store interface. The SDK hands us
 * the ownership key as `principal`; a missing principal never matches.
 */
export function toSdkTaskStore(
  store: TaskStore,
  renderResult: (tool: string, result: ToolCallResult) => CallToolWireResult,
): SdkTaskStore {
  const render = (view: TaskView): DetailedTask => {
    const base = {
      taskId: view.taskId,
      createdAt: view.createdAt,
      lastUpdatedAt: view.lastUpdatedAt,
      ttlMs: view.ttlMs,
      ...(view.pollIntervalMs !== undefined ? { pollIntervalMs: view.pollIntervalMs } : {}),
      ...(view.statusMessage !== undefined ? { statusMessage: view.statusMessage } : {}),
    };
    if (view.status === "completed" && view.result !== undefined) {
      return {
        ...base,
        status: "completed",
        result: renderResult(view.tool, view.result),
      } as DetailedTask;
    }
    if (view.status === "failed") {
      const failure = view.failure ?? { code: -32603, message: "Task failed" };
      return {
        ...base,
        status: "failed",
        error: { code: failure.code, message: failure.message },
      } as DetailedTask;
    }
    return { ...base, status: view.status } as DetailedTask;
  };

  return {
    create: (params: SdkCreateTaskParams): Promise<Task> =>
      guarded(async () => {
        if (!isStoredContext(params.context) || params.principal === undefined) {
          throw new Error("Task creation without a tool context or principal.");
        }
        const principal = normalizePrincipal(params.context.principal);
        if (principalKey(principal) !== params.principal) {
          throw new Error("Task principal does not match the request principal.");
        }
        const ttlMs = params.ttlMs ?? DEFAULT_TASK_TTL_MS;
        assertValidTtl(ttlMs);
        const view = await store.create({
          tool: params.context.tool,
          toolType: params.context.toolType,
          input: params.context.input,
          principal,
          ttlMs,
          ...(params.pollIntervalMs !== undefined ? { pollIntervalMs: params.pollIntervalMs } : {}),
        });
        return render(view) as Task;
      }),
    get: (taskId: string, access?: TaskAccess): Promise<DetailedTask | undefined> =>
      guarded(async () => {
        if (access?.principal === undefined) return undefined;
        const view = await store.get(taskId, access.principal);
        return view === undefined ? undefined : render(view);
      }),
    // `input_required` is out of scope: acknowledge known tasks, ignore the answers.
    update: (taskId: string, _responses: unknown, access?: TaskAccess): Promise<boolean> =>
      guarded(async () =>
        access?.principal === undefined ? false : store.exists(taskId, access.principal),
      ),
    cancel: (taskId: string, access?: TaskAccess): Promise<boolean> =>
      guarded(async () =>
        access?.principal === undefined ? false : store.cancel(taskId, access.principal),
      ),
  };
}

/**
 * Run a store operation for the SDK. The SDK answers a thrown error with its
 * message, and a store error can carry a Redis URL or a driver's internals,
 * so the message is replaced with a fixed one (JSON-RPC -32603 on the wire).
 * A reached quota passes through: `maybeCreateTask` answers it.
 */
async function guarded<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (quotaLimit(error) !== undefined) throw error;
    throw new Error("Task store unavailable.");
  }
}

/**
 * The limit of a `TaskQuotaExceededError`, or `undefined` for any other
 * error. Also matched by name, for a store loaded from another copy of core
 * (CJS next to ESM). Only the number is used, never the error's message.
 */
function quotaLimit(error: unknown): number | undefined {
  const named =
    error instanceof TaskQuotaExceededError ||
    (error instanceof Error && error.name === "TaskQuotaExceededError");
  if (!named) return undefined;
  const limit = (error as { limit?: unknown }).limit;
  return typeof limit === "number" && Number.isSafeInteger(limit) && limit > 0 ? limit : undefined;
}

/** Per-connection task wiring: the SDK extension plus the `tools/call` decision. */
export interface TaskWiring<Ctx> {
  extension: TasksExtension;
  /**
   * Decide how a `tools/call` for `def` runs. Returns a task handle, throws
   * `-32021`, or returns `undefined` to run the call normally.
   */
  maybeCreateTask(args: {
    def: ToolDefinition;
    input: unknown;
    ctx: Ctx;
    sdkCtx: ServerContext;
  }): Promise<TaskToolResult | CallToolWireResult | undefined>;
}

const missingCapability = (tool: string): MissingRequiredClientCapabilityError =>
  new MissingRequiredClientCapabilityError(
    { requiredCapabilities: { extensions: { [TASKS_EXTENSION_ID]: {} } } },
    `Tool "${tool}" runs as a task and requires the "${TASKS_EXTENSION_ID}" extension on a 2026-07-28 request`,
  );

const anonymousTaskResult = (): CallToolWireResult => ({
  content: [
    {
      type: "text",
      text: JSON.stringify({
        code: "UNAUTHORIZED",
        message: "Sign in to run this tool as a task.",
      }),
    },
  ],
  isError: true,
});

// Same shape as other tool errors, so models and clients can back off and retry.
const quotaReachedResult = (limit: number): CallToolWireResult => ({
  content: [
    {
      type: "text",
      text: JSON.stringify({ code: "TOO_MANY_REQUESTS", message: taskQuotaMessage(limit) }),
    },
  ],
  isError: true,
});

const taskCreationFailedResult = (): CallToolWireResult => ({
  content: [
    {
      type: "text",
      text: JSON.stringify({ code: "INTERNAL", message: "Task could not be created." }),
    },
  ],
  isError: true,
});

/**
 * @internal Throws a `RangeError` for task options that cannot work. The
 * entry points call it when they are created, so a bad value fails at
 * startup instead of on every request. A NaN poll interval would otherwise
 * reach clients as `null`.
 */
export function assertValidTasksOptions(
  tasks: Pick<McpTasksOptions<unknown>, "ttlMs" | "pollIntervalMs"> | undefined,
): void {
  if (tasks === undefined) return;
  assertValidTtl(tasks.ttlMs ?? DEFAULT_TASK_TTL_MS);
  const pollIntervalMs = tasks.pollIntervalMs ?? DEFAULT_TASK_POLL_INTERVAL_MS;
  if (!(pollIntervalMs >= 1 && pollIntervalMs <= Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(
      "tasks.pollIntervalMs must be a finite number from 1 to Number.MAX_SAFE_INTEGER.",
    );
  }
}

export function createTaskWiring<Ctx>(
  options: McpTasksOptions<Ctx>,
  renderResult: (tool: string, result: ToolCallResult) => CallToolWireResult,
  /** The caller's ownership key once the context is known (sync, as the SDK requires). */
  currentOwnerKey: () => string | undefined,
): TaskWiring<Ctx> {
  assertValidTasksOptions(options);
  const ttlMs = options.ttlMs ?? DEFAULT_TASK_TTL_MS;
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_TASK_POLL_INTERVAL_MS;
  const extension = new TasksExtension(toSdkTaskStore(options.store, renderResult), {
    principal: () => currentOwnerKey(),
    defaultTtlMs: ttlMs,
    defaultPollIntervalMs: pollIntervalMs,
  });

  return {
    extension,
    async maybeCreateTask({ def, input, ctx, sdkCtx }) {
      if (def.task === undefined) return undefined;
      if (!declaresTasksExtension(sdkCtx)) {
        if (def.task === "required") throw missingCapability(def.name);
        return undefined; // "optional": today's behaviour, the call waits
      }
      let handle: TaskToolResult;
      try {
        const rawPrincipal = options.principal(ctx);
        if (rawPrincipal === undefined) {
          return def.task === "required" ? anonymousTaskResult() : undefined;
        }
        // Throws for identities that cannot be stored (too large, not plain JSON).
        const principal = normalizePrincipal(rawPrincipal);
        handle = await extension.create(sdkCtx, {
          ttlMs,
          pollIntervalMs,
          context: {
            tool: def.name,
            toolType: def.type,
            input: input as Record<string, unknown>,
            principal: principal as unknown as Record<string, unknown>,
          },
        });
      } catch (error) {
        const limit = quotaLimit(error);
        if (limit !== undefined) return quotaReachedResult(limit);
        // Nothing was stored (or the store is down). Say so without the cause.
        return taskCreationFailedResult();
      }
      try {
        await options.executor.submit(handle.taskId);
      } catch {
        // The task is durable; the reconciler re-submits unclaimed tasks.
      }
      return handle;
    },
  };
}
