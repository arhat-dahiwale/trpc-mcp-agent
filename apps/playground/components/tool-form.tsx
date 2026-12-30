"use client";

import { useId, useMemo, useState } from "react";
import { api, type ToolCallResult, type ToolInfo } from "../lib/api";
import { fieldsFor, inputFrom, type Field } from "../lib/form";
import { toolChips } from "../lib/ui";
import { ChipRow, JsonView, StatusPill } from "./common";
import { Icon, Spinner } from "./icons";
import { TaskFlow, useTasks } from "./tasks";
import { useToast } from "./toast";

type Errors = Record<string, string>;

/** Client-side checks before a call; the backend's Zod schema still has the last word. */
function validate(fields: Field[], values: Record<string, string>): Errors {
  const errors: Errors = {};
  for (const field of fields) {
    const raw = (values[field.name] ?? "").trim();
    if (field.required && raw === "" && field.kind !== "boolean") {
      errors[field.name] = "Required.";
    } else if (field.kind === "number" && raw !== "" && !Number.isFinite(Number(raw))) {
      errors[field.name] = "Enter a number.";
    } else if (field.kind === "json" && raw !== "") {
      try {
        JSON.parse(raw);
      } catch {
        errors[field.name] = "Not valid JSON.";
      }
    } else if (
      field.placeholder === "YYYY-MM-DD" &&
      raw !== "" &&
      !/^\d{4}-\d{2}-\d{2}$/.test(raw)
    ) {
      errors[field.name] = "Use the YYYY-MM-DD format.";
    }
  }
  return errors;
}

function hint(field: Field): string {
  switch (field.kind) {
    case "enum":
      return `One of ${field.options?.join(", ")}`;
    case "list":
      return "Comma separated";
    case "json":
      return "JSON";
    case "number":
      return "Number";
    case "boolean":
      return "Yes or no";
    default:
      return field.placeholder === "YYYY-MM-DD" ? "Date, YYYY-MM-DD" : "Text";
  }
}

export function ToolForm({ tool, onClose }: { tool: ToolInfo; onClose?: () => void }) {
  const fields = useMemo(() => fieldsFor(tool), [tool]);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f.name, f.initial])),
  );
  const [errors, setErrors] = useState<Errors>({});
  const [result, setResult] = useState<ToolCallResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [taskId, setTaskId] = useState<string | null>(null);
  const { tasks, start, cancel } = useTasks();
  const toast = useToast();
  const formId = useId();
  const task = tasks.find((t) => t.taskId === taskId) ?? null;

  const input = (): Record<string, unknown> | null => {
    const found = validate(fields, values);
    setErrors(found);
    if (Object.keys(found).length > 0) return null;
    try {
      return inputFrom(fields, values);
    } catch {
      return null;
    }
  };

  const run = async () => {
    const body = input();
    if (body === null) return;
    setBusy(true);
    try {
      const res = await api.call(tool.name, body);
      setResult(res);
      if (res.ok) toast.success(`${tool.name} returned`, `${Math.round(res.durationMs)} ms`);
      else toast.error(`${tool.name}: ${res.error.code}`, res.error.message);
    } catch (e) {
      toast.error("The call failed", e instanceof Error ? e.message : "Unknown error");
    } finally {
      setBusy(false);
    }
  };

  const runAsTask = async () => {
    const body = input();
    if (body === null) return;
    setStarting(true);
    const entry = await start(tool.name, body);
    setStarting(false);
    if (entry !== null) setTaskId(entry.taskId);
  };

  const set = (name: string, value: string) => {
    setValues((v) => ({ ...v, [name]: value }));
    if (errors[name]) setErrors(({ [name]: _gone, ...rest }) => rest);
  };

  return (
    <div className="flex min-w-0 flex-col gap-5 p-5" data-testid="tool-form">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words font-mono text-lg font-semibold">{tool.name}</h3>
          <p className="mt-1 text-sm text-ink/75">{tool.description}</p>
          <ChipRow chips={toolChips(tool)} className="mt-3" />
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="ui-btn ui-btn-ghost h-9 min-h-9 w-9 shrink-0 p-0"
            aria-label="Close"
          >
            <Icon name="x" />
          </button>
        ) : null}
      </header>

      <form
        id={formId}
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        {fields.length === 0 ? (
          <p className="text-sm text-ink/70">This tool takes no input.</p>
        ) : null}
        {fields.map((f) => {
          const id = `${formId}-${f.name}`;
          const error = errors[f.name];
          const described = `${id}-hint${error ? ` ${id}-error` : ""}`;
          return (
            <div key={f.name} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <label htmlFor={id} className="font-mono text-sm font-medium">
                  {f.name}
                  {f.required ? (
                    <span className="text-brand" aria-hidden="true">
                      {" "}
                      *
                    </span>
                  ) : null}
                  {f.required ? <span className="sr-only"> (required)</span> : null}
                </label>
                <span id={`${id}-hint`} className="text-xs text-ink/65">
                  {hint(f)}
                </span>
              </div>
              {f.kind === "enum" ? (
                <select
                  id={id}
                  className="ui-input"
                  data-testid={`field-${f.name}`}
                  aria-describedby={described}
                  aria-invalid={error ? true : undefined}
                  value={values[f.name] ?? ""}
                  onChange={(e) => set(f.name, e.target.value)}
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
                  id={id}
                  type="checkbox"
                  className="h-5 w-5 accent-brand"
                  data-testid={`field-${f.name}`}
                  aria-describedby={described}
                  checked={values[f.name] === "true"}
                  onChange={(e) => set(f.name, String(e.target.checked))}
                />
              ) : f.kind === "json" ? (
                <textarea
                  id={id}
                  rows={3}
                  className="ui-input font-mono"
                  data-testid={`field-${f.name}`}
                  aria-describedby={described}
                  aria-invalid={error ? true : undefined}
                  value={values[f.name] ?? ""}
                  onChange={(e) => set(f.name, e.target.value)}
                />
              ) : (
                <input
                  id={id}
                  className="ui-input"
                  data-testid={`field-${f.name}`}
                  aria-describedby={described}
                  aria-invalid={error ? true : undefined}
                  type={f.kind === "number" ? "number" : "text"}
                  inputMode={f.kind === "number" ? "decimal" : undefined}
                  placeholder={f.placeholder}
                  value={values[f.name] ?? ""}
                  onChange={(e) => set(f.name, e.target.value)}
                />
              )}
              {error ? (
                <p id={`${id}-error`} className="flex items-center gap-1.5 text-xs text-brand-deep">
                  <Icon name="alert" className="h-3.5 w-3.5" />
                  {error}
                </p>
              ) : null}
            </div>
          );
        })}

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="submit"
            className="ui-btn ui-btn-primary"
            data-testid="run-tool"
            disabled={busy}
          >
            {busy ? <Spinner /> : <Icon name="arrowRight" />}
            {busy ? "Running…" : "Run"}
          </button>
          {tool.task !== null ? (
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              data-testid="run-task"
              disabled={starting}
              onClick={() => void runAsTask()}
            >
              {starting ? <Spinner /> : <Icon name="clock" />}
              Run as durable task
            </button>
          ) : null}
        </div>
      </form>

      {task !== null ? (
        <TaskFlow task={task} testIds onCancel={() => void cancel(task.taskId)} />
      ) : null}

      {result !== null ? (
        <section className="space-y-2" aria-label="Result" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <StatusPill status={result.ok ? "ok" : "error"} />
            {!result.ok ? (
              <span className="font-mono text-xs text-brand-deep">{result.error.code}</span>
            ) : null}
            <span className="ml-auto font-mono text-xs tabular-nums text-ink/65">
              {Math.round(result.durationMs)} ms
            </span>
          </div>
          <JsonView
            value={result.ok ? result.data : result.error}
            label={`${tool.name} result`}
            testId="tool-result"
          />
        </section>
      ) : null}
    </div>
  );
}
