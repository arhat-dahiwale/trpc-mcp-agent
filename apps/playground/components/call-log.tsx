"use client";

import { useEffect, useState } from "react";
import { api, type ToolCallRow } from "../lib/api";
import { getSocket } from "../lib/socket";

/** Live audit log: initial page from REST, then `toolcall:new` events. */
export function CallLog({ onNewCall }: { onNewCall?: () => void }) {
  const [rows, setRows] = useState<ToolCallRow[]>([]);

  useEffect(() => {
    void api
      .calls()
      .then((r) => setRows(r.items))
      .catch(() => undefined);
    const socket = getSocket();
    const onCall = (row: ToolCallRow) => {
      setRows((prev) => [row, ...prev.filter((r) => r.id !== row.id)].slice(0, 100));
      onNewCall?.();
    };
    socket.on("toolcall:new", onCall);
    return () => {
      socket.off("toolcall:new", onCall);
    };
  }, [onNewCall]);

  return (
    <div className="card overflow-auto">
      <table className="w-full text-left text-sm" data-testid="call-log">
        <thead className="text-xs uppercase text-black/50">
          <tr>
            <th>Time</th>
            <th>Tool</th>
            <th>Source</th>
            <th>Status</th>
            <th className="text-right">ms</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-black/5" data-testid="call-row">
              <td className="whitespace-nowrap">{new Date(r.createdAt).toLocaleTimeString()}</td>
              <td className="font-mono">{r.toolName}</td>
              <td>{r.source}</td>
              <td
                className={
                  r.status === "ok"
                    ? "text-green-700"
                    : r.status === "denied"
                      ? "text-amber-700"
                      : "text-red-700"
                }
              >
                {r.status}
                {r.errorCode !== null ? ` (${r.errorCode})` : ""}
              </td>
              <td className="text-right">{r.durationMs}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 ? <p className="text-sm text-black/50">No calls yet.</p> : null}
    </div>
  );
}
