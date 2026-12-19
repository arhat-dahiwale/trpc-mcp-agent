"use client";

import { useEffect, useMemo, useState } from "react";
import { api, type TaskView, type ToolCallResult, type ToolInfo } from "../lib/api";
import { fieldsFor, inputFrom } from "../lib/form";
import { getSocket } from "../lib/socket";

interface JobState {
  taskId: string;
  status: string;
  message: string | null;
  result?: unknown;
}

export function ToolBrowser({ tools }: { tools: ToolInfo[] }) {
  const [selected, setSelected] = useState<string | null>(tools[0]?.name ?? null);
  const tool = tools.find((t) => t.name === selected) ?? null;

  return (
    <div className="grid gap-4 md:grid-cols-[220px_1fr]">
      <ul className="card space-y-1" data-testid="tool-list">
        {tools.map((t) => (
          <li key={t.name}>
            <button
              type="button"
              data-testid={`tool-${t.name}`}
              data-tool={t.name}
              onClick={() => setSelected(t.name)}
              className={`w-full rounded px-2 py-1 text-left font-mono text-sm ${t.name === selected ? "bg-black text-white" : "hover:bg-black/5"}`}
            >
              {t.name}
              {t.task !== null ? <span className="ml-1 text-xs opacity-60">task</span> : null}
              {t.annotations.destructiveHint === true ? (
                <span className="ml-1 text-xs text-red-600">destructive</span>
              ) : null}
            </button>
          </li>
        ))}
        {tools.length === 0 ? (
          <li className="text-sm text-black/50">No tools visible for this role.</li>
        ) : null}
      </ul>
      {tool !== null ? <ToolForm key={tool.name} tool={tool} /> : null}
    </div>
  );
}

function ToolForm({ tool }: { tool: ToolInfo }) {
  const fields = useMemo(() => fieldsFor(tool), [tool]);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f.name, f.initial])),
  );
  const [result, setResult] = useState<ToolCallResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState<JobState | null>(null);

  useEffect(() => {
    if (job === null || job.status !== "working") return;
    const socket = getSocket();
    const onProgress = (e: { jobId: string; status: string; message: string | null }) => {
      if (e.jobId === job.taskId)
        setJob((j) => (j === null ? j : { ...j, status: e.status, message: e.message }));
    };
    const onDone = (e: { jobId: string; result: unknown }) => {
      if (e.jobId === job.taskId)
        setJob((j) => (j === null ? j : { ...j, status: "completed", result: e.result }));
    };
    const onFailed = (e: { jobId: string; status?: string; error: string }) => {
      if (e.jobId === job.taskId)
        setJob((j) => (j === null ? j : { ...j, status: e.status ?? "failed", message: e.error }));
    };
    socket.on("job:progress", onProgress);
    socket.on("job:done", onDone);
    socket.on("job:failed", onFailed);
    socket.emit("job:subscribe", { jobId: job.taskId });
    return () => {
      socket.off("job:progress", onProgress);
      socket.off("job:done", onDone);
      socket.off("job:failed", onFailed);
    };
    // Subscribe once per task id (status updates must not re-subscribe).
  }, [job?.taskId]);

  const input = (): Record<string, unknown> | null => {
    try {
      setError(null);
      return inputFrom(fields, values);
    } catch {
      setError("A JSON field is not valid JSON.");
      return null;
    }
  };

  const run = async () => {
    const body = input();
    if (body === null) return;
    setBusy(true);
    try {
      setResult(await api.call(tool.name, body));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Call failed.");
    } finally {
      setBusy(false);
    }
  };

  const runAsTask = async () => {
    const body = input();
    if (body === null) return;
    try {
      const task: TaskView = await api.startTask(tool.name, body);
      setJob({ taskId: task.taskId, status: task.status, message: task.statusMessage ?? null });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start the task.");
    }
  };

  return (
    <div className="card space-y-3" data-testid="tool-form">
      <div>
        <h3 className="font-mono text-lg">{tool.name}</h3>
        <p className="text-sm text-black/60">{tool.description}</p>
      </div>
      {fields.map((f) => (
        <label key={f.name} className="block text-sm">
          <span className="font-mono">
            {f.name}
            {f.required ? " *" : ""}
          </span>
          {f.kind === "enum" ? (
            <select
              className="input"
              data-testid={`field-${f.name}`}
              value={values[f.name] ?? ""}
              onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
            >
              <option value="">(default)</option>
              {f.options?.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          ) : f.kind === "boolean" ? (
            <input
              type="checkbox"
              className="ml-2"
              data-testid={`field-${f.name}`}
              checked={values[f.name] === "true"}
              onChange={(e) => setValues({ ...values, [f.name]: String(e.target.checked) })}
            />
          ) : (
            <input
              className="input"
              data-testid={`field-${f.name}`}
              type={f.kind === "number" ? "number" : "text"}
              placeholder={f.placeholder}
              value={values[f.name] ?? ""}
              onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
            />
          )}
        </label>
      ))}
      <div className="flex gap-2">
        <button
          type="button"
          className="btn"
          data-testid="run-tool"
          disabled={busy}
          onClick={() => void run()}
        >
          {busy ? "Running…" : "Run"}
        </button>
        {tool.task !== null ? (
          <button
            type="button"
            className="btn-ghost"
            data-testid="run-task"
            onClick={() => void runAsTask()}
          >
            Run as durable task
          </button>
        ) : null}
      </div>
      {error !== null ? <p className="text-sm text-red-600">{error}</p> : null}
      {job !== null ? (
        <div className="rounded-md bg-black/5 p-2 text-sm" data-testid="task-status">
          <div>
            Task <span className="font-mono">{job.taskId.slice(0, 8)}</span>:{" "}
            <strong data-testid="task-state">{job.status}</strong>
            {job.message !== null ? (
              <span className="ml-2 text-black/60">{job.message}</span>
            ) : null}
          </div>
          {job.status === "working" ? (
            <button
              type="button"
              className="btn-ghost mt-1"
              onClick={() => void api.cancelTask(job.taskId)}
            >
              Cancel
            </button>
          ) : null}
          {job.result !== undefined ? (
            <pre className="mt-1 overflow-auto text-xs">{JSON.stringify(job.result, null, 2)}</pre>
          ) : null}
        </div>
      ) : null}
      {result !== null ? (
        <pre
          data-testid="tool-result"
          className={`max-h-72 overflow-auto rounded-md p-2 text-xs ${result.ok ? "bg-green-50" : "bg-red-50"}`}
        >
          {JSON.stringify(result.ok ? result.data : result.error, null, 2)}
        </pre>
      ) : null}
    </div>
  );
}
