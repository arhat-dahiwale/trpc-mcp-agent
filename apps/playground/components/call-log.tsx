"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type ToolCallRow } from "../lib/api";
import { getSocket } from "../lib/socket";
import { timeAgo } from "../lib/ui";
import { EmptyState, ErrorState, StatusPill } from "./common";

type Load = "loading" | "ready" | "error";

/** Rows carry only a user id: "You" for the signed-in user, else a short id. */
function Who({ id, me }: { id: string | null; me: string | null }) {
  if (id === null) return <span className="text-ink/65">anonymous</span>;
  if (id === me) return <span>You</span>;
  return (
    <span className="font-mono text-xs" title={id}>
      {id.slice(0, 8)}
    </span>
  );
}

/** Live audit log: the first page over REST, then `toolcall:new` events over Socket.IO. */
export function CallLog({ userId }: { userId: string | null }) {
  const [rows, setRows] = useState<ToolCallRow[]>([]);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [load, setLoad] = useState<Load>("loading");
  const [live, setLive] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const fetchRows = useCallback(() => {
    setLoad("loading");
    api
      .calls()
      .then((r) => {
        setRows(r.items);
        setLoad("ready");
      })
      .catch(() => setLoad("error"));
  }, []);

  useEffect(() => {
    fetchRows();
    const socket = getSocket();
    const onCall = (row: ToolCallRow) => {
      setRows((prev) => [row, ...prev.filter((r) => r.id !== row.id)].slice(0, 100));
      setFresh((ids) => new Set(ids).add(row.id));
      window.setTimeout(
        () =>
          setFresh((ids) => {
            const next = new Set(ids);
            next.delete(row.id);
            return next;
          }),
        1500,
      );
    };
    const onConnect = () => setLive(true);
    const onDisconnect = () => setLive(false);
    setLive(socket.connected);
    socket.on("toolcall:new", onCall);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    const clock = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      socket.off("toolcall:new", onCall);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      window.clearInterval(clock);
    };
  }, [fetchRows]);

  return (
    <section className="ui-card overflow-hidden" aria-labelledby="log-heading">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 px-5 py-4">
        <div>
          <h2 id="log-heading" className="font-display text-base font-semibold">
            Call log
          </h2>
          <p className="text-xs text-ink/70">
            Tool calls in your organization from the playground, the chat and MCP clients, newest
            first.
          </p>
        </div>
        <span
          className={`ui-chip ${live ? "ui-chip-solid" : ""}`}
          title={live ? "Receiving new calls over Socket.IO" : "Not connected"}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${live ? "bg-brand-bright motion-safe:animate-pulse-dot" : "bg-ink/40"}`}
          />
          {live ? "live" : "offline"}
        </span>
      </header>

      {load === "error" ? (
        <ErrorState
          title="Could not load the call log"
          detail="The backend did not answer. New calls still appear here when it is back."
          onRetry={fetchRows}
        />
      ) : (
        // Scrolls inside the card (up to 100 rows), with the column names kept in view.
        // Below 640px the user and duration move under the tool name, so no column is cut off.
        <div className="max-h-[min(70vh,44rem)] overflow-auto">
          <table className="w-full text-left text-sm sm:min-w-[36rem]" data-testid="call-log">
            <caption className="sr-only">Recent tool calls, newest first</caption>
            <thead className="sticky top-0 z-10 bg-cream-deep text-xs uppercase tracking-[0.08em] text-ink/65 shadow-[inset_0_-1px_0_0_color-mix(in_srgb,var(--color-ink)_10%,transparent)]">
              <tr>
                <th scope="col" className="py-2.5 pl-4 pr-2 font-medium sm:pl-5 sm:pr-3">
                  Status
                </th>
                <th scope="col" className="px-2 py-2.5 font-medium sm:px-3">
                  Tool
                </th>
                <th scope="col" className="hidden px-3 py-2.5 font-medium sm:table-cell">
                  User
                </th>
                <th scope="col" className="hidden px-3 py-2.5 font-medium md:table-cell">
                  Source
                </th>
                <th scope="col" className="hidden px-3 py-2.5 text-right font-medium sm:table-cell">
                  Duration
                </th>
                <th scope="col" className="py-2.5 pl-2 pr-4 text-right font-medium sm:pl-3 sm:pr-5">
                  Time
                </th>
              </tr>
            </thead>
            <tbody>
              {load === "loading" && rows.length === 0
                ? [0, 1, 2, 3].map((i) => (
                    <tr key={i} className="border-t border-ink/5" aria-hidden="true">
                      {[16, 28, 14, 14, 10, 12].map((w, j) => (
                        <td
                          key={j}
                          className={`px-3 py-3.5 first:pl-5 last:pr-5 ${
                            j === 3
                              ? "hidden md:table-cell"
                              : j === 2 || j === 4
                                ? "hidden sm:table-cell"
                                : ""
                          }`}
                        >
                          <span
                            className="ui-skeleton block h-3.5"
                            style={{ width: `${w * 4}px` }}
                          />
                        </td>
                      ))}
                    </tr>
                  ))
                : rows.map((r) => (
                    <tr
                      key={r.id}
                      data-testid="call-row"
                      className={`border-t border-ink/5 transition-colors hover:bg-ink/[0.03] ${
                        fresh.has(r.id) ? "animate-rise-in bg-brand/[0.06]" : ""
                      }`}
                    >
                      <td className="py-3 pl-4 pr-2 sm:pl-5 sm:pr-3">
                        <StatusPill status={r.status} code={r.errorCode} />
                      </td>
                      <td className="min-w-0 px-2 py-3 sm:px-3">
                        <span className="break-all font-mono text-[13px] font-medium">
                          {r.toolName}
                        </span>
                        {r.errorCode !== null ? (
                          <span className="ml-2 font-mono text-[11px] text-ink/65">
                            {r.errorCode}
                          </span>
                        ) : null}
                        <span className="mt-0.5 flex flex-wrap gap-x-1.5 text-xs text-ink/70 sm:hidden">
                          <Who id={r.userId} me={userId} />
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{r.durationMs} ms</span>
                        </span>
                      </td>
                      <td className="hidden px-3 py-3 text-ink/80 sm:table-cell">
                        <Who id={r.userId} me={userId} />
                      </td>
                      <td className="hidden px-3 py-3 text-ink/75 md:table-cell">{r.source}</td>
                      <td className="hidden px-3 py-3 text-right font-mono text-xs tabular-nums text-ink/80 sm:table-cell">
                        {r.durationMs} ms
                      </td>
                      <td
                        className="whitespace-nowrap py-3 pl-2 pr-4 text-right text-xs text-ink/70 sm:pl-3 sm:pr-5"
                        title={new Date(r.createdAt).toLocaleString()}
                      >
                        <time dateTime={r.createdAt}>{timeAgo(r.createdAt, now)}</time>
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
          {load === "ready" && rows.length === 0 ? (
            <EmptyState icon="log" title="No calls yet">
              Run a tool or ask the chat something: each call shows up here as it happens.
            </EmptyState>
          ) : null}
        </div>
      )}
    </section>
  );
}
