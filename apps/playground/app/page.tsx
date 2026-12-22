"use client";

import { useCallback, useEffect, useState } from "react";
import { CallLog } from "../components/call-log";
import { Charts } from "../components/charts";
import { Chat } from "../components/chat";
import { ToolBrowser } from "../components/tool-browser";
import { api, DEMO_PASSWORD, DEMO_USERS, type Me, type ToolInfo } from "../lib/api";
import { resetSocket } from "../lib/socket";

type Tab = "tools" | "chat" | "log" | "charts" | "mcp";

export default function Playground() {
  const [me, setMe] = useState<Me | null>(null);
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [tab, setTab] = useState<Tab>("tools");
  const [token, setToken] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const current = await api.me();
    setMe(current);
    setTools(current.user !== null ? (await api.tools()).tools : []);
  }, []);

  useEffect(() => {
    void load().catch(() => setError("The backend is not reachable."));
    setToken(sessionStorage.getItem("mcp-token"));
  }, [load]);

  const signIn = async (email: string) => {
    setError(null);
    try {
      resetSocket();
      const t = await api.signIn(email, DEMO_PASSWORD);
      if (t !== null) sessionStorage.setItem("mcp-token", t);
      setToken(t);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed.");
    }
  };

  const signOut = async () => {
    await api.signOut();
    resetSocket();
    sessionStorage.removeItem("mcp-token");
    setToken(null);
    setTab("tools");
    await load();
  };

  const bump = useCallback(() => setRefreshKey((k) => k + 1), []);

  return (
    <main className="mx-auto max-w-6xl space-y-4 p-6">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">trpc-mcp playground</h1>
          <p className="text-sm text-black/60">
            One tRPC router, served to the browser, MCP clients and an AI chat, with durable tasks.
          </p>
        </div>
        {me?.user != null ? (
          <div className="flex items-center gap-2 text-sm" data-testid="whoami">
            <span>
              {me.user.name} · <strong data-testid="role">{me.role ?? "no role"}</strong>
            </span>
            <button
              type="button"
              className="btn-ghost"
              data-testid="sign-out"
              onClick={() => void signOut()}
            >
              Sign out
            </button>
          </div>
        ) : null}
      </header>

      {error !== null ? <p className="text-sm text-red-600">{error}</p> : null}

      {me !== null && me.user === null ? (
        <section className="card space-y-2" data-testid="sign-in">
          <h2 className="font-medium">Sign in as a demo user</h2>
          <p className="text-sm text-black/60">
            Each role sees a different set of tools (DATA.md visibility matrix).
          </p>
          <div className="flex flex-wrap gap-2">
            {DEMO_USERS.map((u) => (
              <button
                key={u.email}
                type="button"
                className="btn"
                data-testid={`sign-in-${u.role}`}
                onClick={() => void signIn(u.email)}
              >
                {u.name} ({u.role})
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {me?.user != null ? (
        <>
          <nav className="flex gap-1">
            {(["tools", "chat", "log", "charts", "mcp"] as const).map((t) => (
              <button
                key={t}
                type="button"
                data-testid={`tab-${t}`}
                onClick={() => setTab(t)}
                className={`rounded-md px-3 py-1.5 text-sm ${tab === t ? "bg-black text-white" : "hover:bg-black/5"}`}
              >
                {{ tools: "Tools", chat: "Chat", log: "Call log", charts: "Charts", mcp: "MCP" }[t]}
              </button>
            ))}
          </nav>
          {tab === "tools" ? <ToolBrowser key={me.user.id} tools={tools} /> : null}
          {tab === "chat" ? <Chat key={me.user.id} /> : null}
          {tab === "log" ? <CallLog onNewCall={bump} /> : null}
          {tab === "charts" ? <Charts refreshKey={refreshKey} /> : null}
          {tab === "mcp" ? (
            <section className="card space-y-2 text-sm" data-testid="mcp-info">
              <p>Connect any MCP client to this deployment with your session token:</p>
              <pre className="overflow-auto rounded bg-black/5 p-2 text-xs">{`URL:    ${typeof window !== "undefined" ? window.location.origin : ""}/mcp
Header: Authorization: Bearer ${token ?? "<sign in again to show the token>"}`}</pre>
              <p className="text-black/60">
                Clients that declare the MCP Tasks extension get a task id for{" "}
                <code>reports_generate</code>.
              </p>
            </section>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
