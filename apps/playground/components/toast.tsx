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
import { Icon } from "./icons";

type Tone = "success" | "error";
interface Toast {
  id: number;
  tone: Tone;
  title: string;
  detail?: string;
}

interface ToastApi {
  success(title: string, detail?: string): void;
  error(title: string, detail?: string): void;
}

const ToastContext = createContext<ToastApi>({ success: () => {}, error: () => {} });

export function useToast(): ToastApi {
  return useContext(ToastContext);
}

const LIFETIME_MS = { success: 3500, error: 7000 } as const;

/**
 * Toasts in the bottom corner: successes are announced politely, errors
 * assertively. Each closes on its own, on its close button, or with Escape.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((all) => all.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (tone: Tone, title: string, detail?: string) => {
      const id = next.current++;
      setToasts((all) => [...all.slice(-3), { id, tone, title, ...(detail ? { detail } : {}) }]);
      timers.current.set(
        id,
        window.setTimeout(() => dismiss(id), LIFETIME_MS[tone]),
      );
    },
    [dismiss],
  );

  useEffect(() => {
    const all = timers.current;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setToasts((list) => list.slice(0, -1));
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      for (const timer of all.values()) window.clearTimeout(timer);
    };
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      success: (title, detail) => push("success", title, detail),
      error: (title, detail) => push("error", title, detail),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-3 bottom-3 z-[70] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-5 sm:bottom-5"
        data-testid="toasts"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === "error" ? "alert" : "status"}
            className={`pointer-events-auto flex w-full max-w-sm animate-rise-in items-start gap-3 rounded-2xl border px-4 py-3 text-sm shadow-[0_18px_40px_-18px_color-mix(in_srgb,var(--color-ink)_45%,transparent)] ${
              toast.tone === "error"
                ? "border-brand/40 bg-cream text-ink"
                : "border-ink/10 bg-ink text-cream"
            }`}
          >
            <span
              className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ${
                toast.tone === "error" ? "bg-brand text-cream" : "bg-cream text-ink"
              }`}
            >
              <Icon name={toast.tone === "error" ? "x" : "check"} className="h-3 w-3" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{toast.title}</p>
              {toast.detail ? (
                <p
                  className={`mt-0.5 break-words ${toast.tone === "error" ? "text-ink/75" : "text-cream/75"}`}
                >
                  {toast.detail}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              className="-mr-1 grid h-6 w-6 shrink-0 place-items-center rounded-full opacity-70 hover:opacity-100"
              aria-label="Dismiss"
            >
              <Icon name="x" className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
