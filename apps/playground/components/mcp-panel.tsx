"use client";

import { useEffect, useState } from "react";
import { mcpSnippets } from "../lib/ui";
import { CopyButton, EmptyState } from "./common";
import { Icon } from "./icons";
import { TaskFlow, useTasks } from "./tasks";

function Field({
  label,
  value,
  display,
  testId,
}: {
  label: string;
  value: string;
  display?: string;
  testId?: string;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium uppercase tracking-[0.1em] text-ink/65">{label}</p>
      <div className="flex min-w-0 items-center gap-2 rounded-xl border border-ink/12 bg-cream-deep p-1.5 pl-3">
        <code className="min-w-0 flex-1 truncate font-mono text-[13px]" title={display ?? value}>
          {display ?? value}
        </code>
        <CopyButton text={value} label={label.toLowerCase()} compact testId={testId} />
      </div>
    </div>
  );
}

/** A code block that shows `display` (the token masked) and copies `text` (the real one). */
function Snippet({
  label,
  text,
  display,
  wrap = false,
  testId,
}: {
  label: string;
  text: string;
  display: string;
  wrap?: boolean;
  testId: string;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-[0.1em] text-ink/65">{label}</p>
        <CopyButton text={text} label={label} compact testId={testId} />
      </div>
      <pre
        // A block that scrolls sideways takes focus, so the keyboard can scroll it too.
        tabIndex={wrap ? undefined : 0}
        aria-label={wrap ? undefined : label}
        className={`rounded-xl bg-ink p-4 font-mono text-xs leading-relaxed text-cream/90 ${
          wrap ? "whitespace-pre-wrap wrap-anywhere" : "overflow-x-auto"
        }`}
      >
        {display}
      </pre>
    </div>
  );
}

/**
 * Connect an MCP client to this deployment with the session token, and
 * follow the durable tasks started from the Tools tab.
 */
export function McpPanel({
  token,
  canRunReports,
  onOpenReports,
}: {
  token: string | null;
  canRunReports: boolean;
  onOpenReports: () => void;
}) {
  const [origin, setOrigin] = useState("");
  const [reveal, setReveal] = useState(false);
  const { tasks, cancel } = useTasks();
  useEffect(() => setOrigin(window.location.origin), []);

  const base = origin || "http://localhost:3000";
  const masked = token === null ? null : `${token.slice(0, 4)}${"•".repeat(12)}${token.slice(-4)}`;
  // Copy buttons always copy the real token; the page shows it only after "Show token".
  const s = mcpSnippets(base, token);
  const shown = reveal ? s : mcpSnippets(base, masked);
  const latest = tasks[0] ?? null;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-start">
      <section
        className="ui-card min-w-0 space-y-5 p-5"
        data-testid="mcp-info"
        aria-labelledby="mcp-heading"
      >
        <header>
          <h2 id="mcp-heading" className="font-display text-base font-semibold">
            Connect an MCP client
          </h2>
          <p className="mt-1 text-sm text-ink/70">
            The same tools, policy and middleware, over Streamable HTTP. Clients that declare the
            MCP Tasks extension get a task id for{" "}
            <code className="font-mono">reports_generate</code>.
          </p>
        </header>

        <Field label="Endpoint" value={s.url} testId="copy-endpoint" />

        {token === null ? (
          <p className="flex items-start gap-2 rounded-xl border border-brand/30 bg-brand/[0.05] p-3 text-sm">
            <Icon name="alert" className="mt-0.5 h-4 w-4 text-brand" />
            The session token is only shown right after signing in. Sign out and in again to show it
            here.
          </p>
        ) : (
          <div className="space-y-2">
            <Field
              label="Authorization header"
              value={s.header}
              display={shown.header}
              testId="copy-header"
            />
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded text-xs font-medium text-ink/75 hover:text-ink"
              aria-pressed={reveal}
              onClick={() => setReveal((v) => !v)}
            >
              <Icon name={reveal ? "eyeOff" : "eye"} className="h-3.5 w-3.5" />
              {reveal ? "Hide token" : "Show token"}
            </button>
          </div>
        )}

        <Snippet
          label="Claude Code"
          text={s.claudeCode}
          display={shown.claudeCode}
          wrap
          testId="copy-claude-code"
        />
        <Snippet
          label="mcp.json (url and headers)"
          text={s.json}
          display={shown.json}
          testId="copy-config"
        />
        <p className="text-xs text-ink/65">
          The token is your browser session: anyone with it acts as you until you sign out. Demo
          data only.
        </p>
      </section>

      <section className="ui-card min-w-0 space-y-4 p-5" aria-labelledby="tasks-heading">
        <header>
          <h2 id="tasks-heading" className="font-display text-base font-semibold">
            Durable tasks
          </h2>
          <p className="mt-1 text-sm text-ink/70">
            Submitted, then working with progress, then completed, failed or cancelled. The task
            survives a disconnect: its state lives in Redis.
          </p>
        </header>
        {latest === null ? (
          <EmptyState
            icon="clock"
            title="No task yet"
            action={
              canRunReports ? (
                <button type="button" className="ui-btn ui-btn-primary" onClick={onOpenReports}>
                  Run reports_generate
                  <Icon name="arrowRight" />
                </button>
              ) : undefined
            }
          >
            {canRunReports
              ? "Start reports_generate as a durable task from the Tools tab and watch it here."
              : "reports_generate is for owners and admins. Sign in as one to run a durable task."}
          </EmptyState>
        ) : (
          <div className="space-y-3">
            <TaskFlow task={latest} onCancel={() => void cancel(latest.taskId)} />
            {tasks.length > 1 ? (
              <details>
                <summary className="cursor-pointer text-sm font-medium text-ink/75">
                  Earlier tasks ({tasks.length - 1})
                </summary>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {tasks.slice(1).map((t) => (
                    <li key={t.taskId} className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs">
                        {t.tool} · {t.taskId.slice(0, 8)}
                      </span>
                      <span className="ui-chip">{t.status}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
