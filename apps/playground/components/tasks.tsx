"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, type TaskView } from "../lib/api";
import { getSocket } from "../lib/socket";
import { progressOf } from "../lib/ui";
import { JsonView } from "./common";
import { Icon } from "./icons";
import { useToast } from "./toast";

export type TaskStatus = TaskView["status"];

export interface TaskEntry {
  taskId: string;
  tool: string;
  status: TaskStatus;
  message: string | null;
  result?: unknown;
  startedAt: number;
}

interface TasksApi {
  tasks: TaskEntry[];
  start(tool: string, input: unknown): Promise<TaskEntry | null>;
  cancel(taskId: string): Promise<void>;
}

const TasksContext = createContext<TasksApi>({
  tasks: [],
  start: async () => null,
  cancel: async () => {},
});

export function useTasks(): TasksApi {
  return useContext(TasksContext);
}

/**
 * Durable tasks started from the playground, shared by the Tools and MCP
 * tabs. Progress arrives over Socket.IO (`job:subscribe`, then
 * `job:progress`, `job:done` or `job:failed`), as before the redesign.
 * Mounted per signed-in user, so a new user starts with an empty list.
 */
export function TasksProvider({ children }: { children: ReactNode }) {
  const [tasks, setTasks] = useState<TaskEntry[]>([]);
  const toast = useToast();
  const unsubscribe = useRef(new Map<string, () => void>());

  const update = useCallback((taskId: string, patch: Partial<TaskEntry>) => {
    setTasks((all) => all.map((t) => (t.taskId === taskId ? { ...t, ...patch } : t)));
  }, []);

  const watch = useCallback(
    (entry: TaskEntry) => {
      const socket = getSocket();
      const done = () => {
        unsubscribe.current.get(entry.taskId)?.();
        unsubscribe.current.delete(entry.taskId);
      };
      const onProgress = (e: { jobId: string; status: TaskStatus; message: string | null }) => {
        if (e.jobId === entry.taskId) update(e.jobId, { status: e.status, message: e.message });
      };
      const onDone = (e: { jobId: string; result: unknown }) => {
        if (e.jobId !== entry.taskId) return;
        update(e.jobId, { status: "completed", result: e.result });
        toast.success(`${entry.tool} completed`, `Task ${entry.taskId.slice(0, 8)}`);
        done();
      };
      const onFailed = (e: { jobId: string; status?: TaskStatus; error: string }) => {
        if (e.jobId !== entry.taskId) return;
        const status = e.status ?? "failed";
        update(e.jobId, { status, message: e.error });
        if (status === "cancelled") toast.success(`${entry.tool} cancelled`);
        else toast.error(`${entry.tool} ${status}`, e.error);
        done();
      };
      // The server forgets a socket's subscriptions when it disconnects, so subscribe
      // again on every reconnect; it answers with the current state right away.
      const subscribe = () => socket.emit("job:subscribe", { jobId: entry.taskId });
      socket.on("job:progress", onProgress);
      socket.on("job:done", onDone);
      socket.on("job:failed", onFailed);
      socket.io.on("reconnect", subscribe);
      subscribe();
      unsubscribe.current.set(entry.taskId, () => {
        socket.off("job:progress", onProgress);
        socket.off("job:done", onDone);
        socket.off("job:failed", onFailed);
        socket.io.off("reconnect", subscribe);
      });
    },
    [toast, update],
  );

  useEffect(() => {
    const all = unsubscribe.current;
    return () => {
      for (const off of all.values()) off();
      all.clear();
    };
  }, []);

  const start = useCallback(
    async (tool: string, input: unknown) => {
      try {
        const task = await api.startTask(tool, input);
        const entry: TaskEntry = {
          taskId: task.taskId,
          tool,
          status: task.status,
          message: task.statusMessage ?? null,
          startedAt: Date.now(),
        };
        setTasks((all) => [entry, ...all].slice(0, 10));
        toast.success(`${tool} started as a durable task`, `Task ${task.taskId.slice(0, 8)}`);
        watch(entry);
        return entry;
      } catch (error) {
        toast.error(
          "Could not start the task",
          error instanceof Error ? error.message : "Unknown error",
        );
        return null;
      }
    },
    [toast, watch],
  );

  const cancel = useCallback(
    async (taskId: string) => {
      const res = await api.cancelTask(taskId).catch(() => null);
      if (res === null || !res.ok) toast.error("Could not cancel the task");
    },
    [toast],
  );

  const value = useMemo(() => ({ tasks, start, cancel }), [tasks, start, cancel]);
  return <TasksContext.Provider value={value}>{children}</TasksContext.Provider>;
}

const STEPS: Array<{ key: "submitted" | "working" | "end"; label: string }> = [
  { key: "submitted", label: "Submitted" },
  { key: "working", label: "Working" },
  { key: "end", label: "Done" },
];

/**
 * One task's status flow: submitted, working (with a progress bar when the
 * status message carries "n/m"), then completed, failed or cancelled.
 */
export function TaskFlow({
  task,
  onCancel,
  testIds = false,
}: {
  task: TaskEntry;
  onCancel?: () => void;
  /** The Tools tab keeps the task-status and task-state test ids. */
  testIds?: boolean;
}) {
  const fraction = progressOf(task.message);
  const finished = task.status !== "working";
  const endLabel =
    task.status === "completed" ? "Completed" : task.status === "working" ? "Done" : task.status;
  const percent =
    task.status === "completed" ? 100 : fraction === null ? null : Math.round(fraction * 100);

  return (
    <section
      className="space-y-3 rounded-2xl border border-ink/10 bg-cream-deep p-4"
      data-testid={testIds ? "task-status" : undefined}
      aria-label={`Task ${task.taskId.slice(0, 8)}`}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-sm">
          <span className="font-mono font-semibold">{task.tool}</span>{" "}
          <span className="font-mono text-xs text-ink/65">task {task.taskId.slice(0, 8)}</span>
        </p>
        <span
          className={`ui-chip ${
            task.status === "completed"
              ? "ui-chip-solid"
              : task.status === "working"
                ? "ui-chip-brand"
                : "ui-chip-solid-brand"
          }`}
        >
          {task.status === "working" ? (
            <span className="h-1.5 w-1.5 rounded-full bg-brand motion-safe:animate-pulse-dot" />
          ) : null}
          <span data-testid={testIds ? "task-state" : undefined}>{task.status}</span>
        </span>
      </header>

      <ol className="grid grid-cols-3 gap-2" aria-label="Status flow">
        {STEPS.map((step, i) => {
          // Submitted and working are reached as soon as the task exists; the last step at the end.
          const reached = i < 2 || finished;
          const current = (i === 1 && !finished) || (i === 2 && finished);
          return (
            <li key={step.key} className="min-w-0">
              <div
                className={`h-1 rounded-full ${reached ? (step.key === "end" && task.status !== "completed" ? "bg-brand" : "bg-ink") : "bg-ink/12"}`}
              />
              <p
                className={`mt-1.5 truncate text-xs ${current ? "font-semibold text-ink" : "text-ink/65"}`}
                aria-current={current ? "step" : undefined}
              >
                {step.key === "end" ? (finished ? endLabel : "Done") : step.label}
              </p>
            </li>
          );
        })}
      </ol>

      <div>
        <div className="flex items-baseline justify-between gap-3 text-xs text-ink/70">
          <span className="min-w-0 truncate">{task.message ?? (finished ? "" : "Queued…")}</span>
          {percent !== null ? <span className="font-mono tabular-nums">{percent}%</span> : null}
        </div>
        <div
          className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink/10"
          role="progressbar"
          aria-label="Task progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
          aria-valuetext={percent === null ? task.status : `${percent}%`}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-500 ${
              task.status === "completed"
                ? "bg-ink"
                : finished
                  ? "bg-brand"
                  : percent === null
                    ? "ui-skeleton w-full"
                    : "bg-brand"
            }`}
            style={percent === null ? undefined : { width: `${percent}%` }}
          />
        </div>
      </div>

      {task.result !== undefined ? (
        <JsonView value={task.result} label={`${task.tool} task result`} maxHeight="max-h-56" />
      ) : null}

      {task.status === "working" && onCancel ? (
        <button
          type="button"
          className="ui-btn ui-btn-ghost min-h-8 px-3 text-xs"
          onClick={onCancel}
        >
          <Icon name="x" className="h-3.5 w-3.5" />
          Cancel task
        </button>
      ) : null}
    </section>
  );
}
