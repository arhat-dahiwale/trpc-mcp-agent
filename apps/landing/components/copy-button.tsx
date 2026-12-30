"use client";

import { useEffect, useRef, useState } from "react";
import { copyLabels, copyText, type CopyState } from "../clipboard";

function CopyIcon({ done }: { done: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3.5 w-3.5 shrink-0"
      aria-hidden="true"
    >
      {done ? (
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      ) : (
        <>
          <rect x="8" y="8" width="12" height="12" rx="2.5" />
          <path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8" />
        </>
      )}
    </svg>
  );
}

/** Copy button for dark surfaces; `label` names what is copied, for assistive tech. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<CopyState>("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const words = copyLabels(label, state);

  return (
    <>
      <button
        type="button"
        data-copy-state={state}
        aria-label={`Copy ${label}`}
        onClick={async () => {
          setState(await copyText(text));
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setState("idle"), 1800);
        }}
        className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs transition-colors ${
          state === "copied"
            ? "border-brand-bright/60 bg-brand/20 text-cream"
            : "border-cream/20 text-cream/75 hover:border-cream/50 hover:text-cream"
        }`}
      >
        <CopyIcon done={state === "copied"} />
        <span aria-hidden="true">{words.text}</span>
      </button>
      <span role="status" className="sr-only">
        {words.announce}
      </span>
    </>
  );
}
