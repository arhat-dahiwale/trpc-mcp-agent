"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ToolInfo } from "../lib/api";
import { toolChips } from "../lib/ui";
import { ChipRow, EmptyState } from "./common";
import { Icon } from "./icons";
import { ToolForm } from "./tool-form";

/** True from 1024px up; null until the first client render has measured it. */
function useWide(): boolean | null {
  const [wide, setWide] = useState<boolean | null>(null);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const sync = () => setWide(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return wide;
}

/**
 * Tool cards, and the selected tool's form: a sticky side panel on wide
 * screens, a slide-over drawer on narrow ones.
 */
export function ToolBrowser({ tools, role }: { tools: ToolInfo[]; role: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const tool = tools.find((t) => t.name === selected) ?? null;
  const lastCard = useRef<HTMLButtonElement | null>(null);
  const filterId = useId();
  const wide = useWide();

  // As before the redesign, the first tool's form is open from the start, where
  // it fits beside the list. On a phone the form is a drawer, so it waits for a tap.
  useEffect(() => {
    if (wide === true) setSelected((current) => current ?? tools[0]?.name ?? null);
  }, [wide, tools]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q === ""
      ? tools
      : tools.filter((t) => t.name.includes(q) || t.description.toLowerCase().includes(q));
  }, [filter, tools]);

  // Stable, so the drawer's focus and Escape handling run once per opening.
  const close = useCallback(() => {
    setSelected(null);
    lastCard.current?.focus();
  }, []);

  return (
    <div
      className={`grid gap-6 lg:items-start ${tools.length > 0 ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]" : ""}`}
    >
      <section aria-labelledby="tools-heading" className="min-w-0">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="tools-heading" className="font-display text-xl font-semibold">
              Tools
            </h2>
            <p className="mt-1 text-sm text-ink/70">
              {tools.length} {tools.length === 1 ? "tool is" : "tools are"} visible to the{" "}
              <strong className="font-semibold">{role}</strong> role. Pick one to call it.
            </p>
          </div>
          {tools.length > 3 ? (
            <div className="w-full sm:w-56">
              <label htmlFor={filterId} className="sr-only">
                Filter tools
              </label>
              <input
                id={filterId}
                className="ui-input"
                placeholder="Filter tools"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>
          ) : null}
        </div>

        {tools.length === 0 ? (
          <div className="ui-card mt-5" data-testid="tool-list">
            <EmptyState icon="lock" title="No tools for this role">
              The policy hides every tool from this role, so agents signed in like this see none
              either.
            </EmptyState>
          </div>
        ) : (
          <ul
            className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
            data-testid="tool-list"
            aria-label="Visible tools"
          >
            {shown.map((t) => {
              const active = t.name === selected;
              return (
                <li key={t.name} className="min-w-0">
                  <button
                    type="button"
                    data-testid={`tool-${t.name}`}
                    data-tool={t.name}
                    aria-pressed={active}
                    onClick={(e) => {
                      lastCard.current = e.currentTarget;
                      setSelected(t.name);
                    }}
                    className={`ui-card group flex h-full w-full min-w-0 flex-col items-start gap-2 overflow-hidden p-4 text-left transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-ink/25 ${
                      active ? "!border-brand ring-2 ring-brand/25" : ""
                    }`}
                  >
                    <span className="flex w-full min-w-0 items-center justify-between gap-2">
                      <span className="min-w-0 truncate font-mono text-sm font-semibold">
                        {t.name}
                      </span>
                      <Icon
                        name="arrowRight"
                        className={`h-4 w-4 transition-transform ${active ? "text-brand" : "text-ink/40 group-hover:translate-x-0.5"}`}
                      />
                    </span>
                    <span className="line-clamp-2 text-sm text-ink/75">{t.description}</span>
                    <ChipRow chips={toolChips(t)} className="mt-auto pt-1" />
                  </button>
                </li>
              );
            })}
            {shown.length === 0 ? (
              <li className="text-sm text-ink/70 sm:col-span-2 xl:col-span-3">
                No tool matches “{filter}”.
              </li>
            ) : null}
          </ul>
        )}
      </section>

      {tools.length > 0 ? <ToolPanel tool={tool} wide={wide !== false} onClose={close} /> : null}
    </div>
  );
}

function ToolPanel({
  tool,
  wide,
  onClose,
}: {
  tool: ToolInfo | null;
  wide: boolean;
  onClose: () => void;
}) {
  const panel = useRef<HTMLElement | null>(null);

  // The drawer (narrow screens) is modal: focus it, keep Tab inside it, close
  // on Escape, keep the page behind it from scrolling.
  const drawer = tool !== null && !wide;
  useEffect(() => {
    if (!drawer) return;
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "Tab" && panel.current !== null) trapTab(event, panel.current);
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [drawer, onClose]);

  if (tool === null) {
    return (
      <aside className="ui-card hidden lg:sticky lg:top-36 lg:block" aria-label="Tool details">
        <EmptyState icon="tools" title="Pick a tool">
          Its form, generated from the tool&rsquo;s JSON Schema, opens here. Results and durable
          task progress appear below it.
        </EmptyState>
      </aside>
    );
  }

  if (!drawer) {
    return (
      <aside
        ref={panel}
        tabIndex={-1}
        aria-label={`${tool.name} details`}
        className="ui-card min-w-0 outline-none lg:sticky lg:top-36 lg:max-h-[calc(100vh-10rem)] lg:overflow-y-auto"
      >
        <ToolForm key={tool.name} tool={tool} />
      </aside>
    );
  }

  // Portalled to <body>: the animated tab panel is a stacking context, and
  // inside it the drawer would sit under the sticky header whatever its z-index.
  return createPortal(
    <>
      <div
        className="fixed inset-0 z-40 animate-fade-in bg-ink/40 backdrop-blur-[2px]"
        aria-hidden="true"
        onClick={onClose}
      />
      <aside
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={`${tool.name} details`}
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md animate-slide-in-right flex-col overflow-y-auto bg-cream shadow-2xl outline-none"
      >
        <ToolForm key={tool.name} tool={tool} onClose={onClose} />
      </aside>
    </>,
    document.body,
  );
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** Wraps Tab and Shift+Tab around the focusable elements inside `root`. */
function trapTab(event: KeyboardEvent, root: HTMLElement) {
  const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.getClientRects().length > 0,
  );
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (first === undefined || last === undefined) {
    event.preventDefault();
    return;
  }
  if (!root.contains(active)) {
    event.preventDefault();
    first.focus();
  } else if (event.shiftKey && (active === first || active === root)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}
