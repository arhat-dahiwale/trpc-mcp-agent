"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { CallLog } from "../components/call-log";
import { Charts } from "../components/charts";
import { Chat } from "../components/chat";
import { ErrorState, RoleBadge } from "../components/common";
import { Icon, LogoMark, Spinner, type IconName } from "../components/icons";
import { McpPanel } from "../components/mcp-panel";
import { SignIn } from "../components/sign-in";
import { TasksProvider } from "../components/tasks";
import { useToast } from "../components/toast";
import { ToolBrowser } from "../components/tool-browser";
import { api, DEMO_PASSWORD, type Me, type ToolInfo } from "../lib/api";
import { resetSocket } from "../lib/socket";

type Tab = "tools" | "chat" | "log" | "charts" | "mcp";

const TABS: ReadonlyArray<{ id: Tab; label: string; icon: IconName }> = [
  { id: "tools", label: "Tools", icon: "tools" },
  { id: "chat", label: "Chat", icon: "chat" },
  { id: "log", label: "Call log", icon: "log" },
  { id: "charts", label: "Charts", icon: "charts" },
  { id: "mcp", label: "MCP", icon: "plug" },
];

type Load = { state: "loading" } | { state: "error" } | { state: "ready"; me: Me };

export default function Playground() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [tab, setTab] = useState<Tab>("tools");
  const [token, setToken] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const toast = useToast();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const refresh = useCallback(async () => {
    const me = await api.me();
    setTools(me.user !== null ? (await api.tools()).tools : []);
    setLoad({ state: "ready", me });
  }, []);

  const retry = useCallback(() => {
    setLoad({ state: "loading" });
    void refresh().catch(() => setLoad({ state: "error" }));
  }, [refresh]);

  useEffect(() => {
    void refresh().catch(() => setLoad({ state: "error" }));
    setToken(sessionStorage.getItem("mcp-token"));
  }, [refresh]);

  const signIn = async (email: string) => {
    try {
      resetSocket();
      const t = await api.signIn(email, DEMO_PASSWORD);
      if (t !== null) sessionStorage.setItem("mcp-token", t);
      setToken(t);
      setTab("tools");
      await refresh();
    } catch (e) {
      toast.error("Sign-in failed", e instanceof Error ? e.message : undefined);
    }
  };

  const signOut = async () => {
    setSigningOut(true);
    try {
      await api.signOut();
      resetSocket();
      sessionStorage.removeItem("mcp-token");
      setToken(null);
      setTab("tools");
      await refresh();
    } catch {
      toast.error("Sign-out failed", "The backend did not answer.");
    } finally {
      setSigningOut(false);
    }
  };

  // Tabs pattern: arrow keys move between tabs, Home and End jump to the ends.
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const keys: Record<string, number> = {
      ArrowRight: (index + 1) % TABS.length,
      ArrowLeft: (index - 1 + TABS.length) % TABS.length,
      Home: 0,
      End: TABS.length - 1,
    };
    const next = keys[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setTab(TABS[next]!.id);
    tabRefs.current[next]?.focus();
  };

  const me = load.state === "ready" ? load.me : null;
  const user = me?.user ?? null;

  return (
    <div className="min-h-screen">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[80] focus:rounded-lg focus:bg-cream focus:px-4 focus:py-2 focus:text-ink"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-cream/10 bg-ink text-cream">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <LogoMark className="h-7 w-7 shrink-0" />
            <p className="min-w-0 truncate font-mono text-sm font-semibold">
              trpc-mcp <span className="font-sans font-normal text-cream/65">playground</span>
            </p>
          </div>
          {user !== null && me !== null ? (
            <div className="flex min-w-0 items-center gap-3" data-testid="whoami">
              <span className="hidden min-w-0 truncate text-sm text-cream/85 sm:inline">
                {user.name}
              </span>
              {me.role !== null ? (
                <RoleBadge role={me.role} testId="role" />
              ) : (
                <span data-testid="role" className="ui-chip border-cream/30 text-cream">
                  no role
                </span>
              )}
              <button
                type="button"
                data-testid="sign-out"
                disabled={signingOut}
                onClick={() => void signOut()}
                className="ui-btn min-h-9 border border-cream/25 px-3 text-cream hover:border-cream/50 hover:bg-cream/10"
              >
                {signingOut ? <Spinner /> : <Icon name="logout" />}
                <span className="hidden sm:inline">Sign out</span>
                <span className="sr-only sm:hidden">Sign out</span>
              </button>
            </div>
          ) : null}
        </div>
        {user !== null ? (
          <nav aria-label="Playground" className="mx-auto max-w-7xl px-2 sm:px-4">
            <div
              role="tablist"
              aria-label="Sections"
              className="-mb-px flex gap-1 overflow-x-auto [scrollbar-width:none]"
            >
              {TABS.map((t, i) => {
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    ref={(el) => {
                      tabRefs.current[i] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`tab-${t.id}`}
                    aria-selected={active}
                    aria-controls="panel"
                    tabIndex={active ? 0 : -1}
                    data-testid={`tab-${t.id}`}
                    onClick={() => setTab(t.id)}
                    onKeyDown={(e) => onTabKey(e, i)}
                    className={`flex shrink-0 items-center gap-2 rounded-t-lg border-b-2 px-2.5 py-3 text-sm font-medium transition-colors sm:px-3.5 ${
                      active
                        ? "border-brand-bright text-cream"
                        : "border-transparent text-cream/70 hover:text-cream"
                    }`}
                  >
                    {/* Icons from 640px up, so all five tabs fit a 390px phone. */}
                    <Icon name={t.icon} className="hidden h-4 w-4 sm:block" />
                    {t.label}
                  </button>
                );
              })}
            </div>
          </nav>
        ) : null}
      </header>

      <main id="main" className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        {load.state === "loading" ? (
          <div className="space-y-4" aria-busy="true" aria-label="Loading">
            <div className="ui-skeleton h-8 w-48" />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="ui-skeleton h-40 rounded-2xl" />
              ))}
            </div>
          </div>
        ) : load.state === "error" ? (
          <div className="ui-card mx-auto max-w-lg">
            <ErrorState
              title="The backend is not reachable"
              detail="The playground needs the demo backend (docker compose up, or pnpm dev with Postgres and Redis)."
              onRetry={retry}
            />
          </div>
        ) : user === null ? (
          <SignIn onSignIn={signIn} />
        ) : (
          <TasksProvider key={user.id}>
            {/* Keyed by tab, so the fade plays on every switch. */}
            <div
              key={tab}
              role="tabpanel"
              id="panel"
              aria-labelledby={`tab-${tab}`}
              className="animate-fade-in"
            >
              {tab === "tools" ? (
                <ToolBrowser key={user.id} tools={tools} role={me?.role ?? "no"} />
              ) : null}
              {tab === "chat" ? <Chat key={user.id} /> : null}
              {tab === "log" ? <CallLog userId={user.id} /> : null}
              {tab === "charts" ? <Charts /> : null}
              {tab === "mcp" ? (
                <McpPanel
                  token={token}
                  canRunReports={tools.some((t) => t.name === "reports_generate")}
                  onOpenReports={() => setTab("tools")}
                />
              ) : null}
            </div>
          </TasksProvider>
        )}
      </main>
    </div>
  );
}
