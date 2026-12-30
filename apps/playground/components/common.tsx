"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Role } from "../lib/api";
import { ROLES } from "../lib/roles";
import { copyText, jsonTokens, type Chip } from "../lib/ui";
import { Icon, type IconName } from "./icons";

/** Copy button for light surfaces, with a status for screen readers. */
export function CopyButton({
  text,
  label,
  compact = false,
  testId,
}: {
  text: string;
  label: string;
  compact?: boolean;
  testId?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <>
      <button
        type="button"
        data-testid={testId}
        data-copy-state={state}
        aria-label={`Copy ${label}`}
        onClick={async () => {
          setState(await copyText(text));
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setState("idle"), 1800);
        }}
        className={`ui-btn ui-btn-ghost shrink-0 ${compact ? "min-h-8 px-2.5 py-1 text-xs" : ""}`}
      >
        <Icon name={state === "copied" ? "check" : "copy"} className="h-3.5 w-3.5" />
        <span aria-hidden="true">
          {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy"}
        </span>
      </button>
      <span role="status" className="sr-only">
        {state === "copied"
          ? `${label} copied`
          : state === "failed"
            ? `Could not copy ${label}`
            : ""}
      </span>
    </>
  );
}

export function RoleBadge({ role, testId }: { role: Role; testId?: string }) {
  return (
    <span
      data-testid={testId}
      className={`ui-chip uppercase tracking-[0.12em] ${ROLES[role].badge}`}
      title={ROLES[role].sees}
    >
      {role}
    </span>
  );
}

const CHIP_CLASS: Record<Chip["tone"], string> = {
  neutral: "",
  brand: "ui-chip-brand",
  solid: "ui-chip-solid",
};

/** Chips wrap onto new lines; they never push their card wider. */
export function ChipRow({ chips, className = "" }: { chips: Chip[]; className?: string }) {
  return (
    <ul className={`flex min-w-0 flex-wrap gap-1.5 ${className}`} data-testid="chips">
      {chips.map((chip) => (
        <li key={chip.label} className="min-w-0 max-w-full">
          <span className={`ui-chip ${CHIP_CLASS[chip.tone]}`} title={chip.title}>
            {chip.label}
          </span>
        </li>
      ))}
    </ul>
  );
}

const TOKEN_CLASS = {
  key: "text-ink",
  string: "text-brand-deep",
  number: "text-brand",
  literal: "text-ink/70 italic",
  punct: "text-ink/65",
} as const;

/** Pretty-printed, coloured JSON with a copy button. */
export function JsonView({
  value,
  label,
  testId,
  maxHeight = "max-h-80",
}: {
  value: unknown;
  label: string;
  testId?: string;
  maxHeight?: string;
}) {
  const text = JSON.stringify(value, null, 2) ?? String(value);
  return (
    <div className="relative min-w-0 overflow-hidden rounded-xl border border-ink/10 bg-cream-deep">
      <div className="absolute right-2 top-2 z-10">
        <CopyButton text={text} label={label} compact />
      </div>
      <pre
        data-testid={testId}
        tabIndex={0}
        aria-label={label}
        // Long strings (URLs, note bodies) wrap instead of hiding past the right edge.
        className={`${maxHeight} overflow-auto whitespace-pre-wrap wrap-anywhere p-3 pr-24 font-mono text-xs leading-relaxed`}
      >
        <code>
          {jsonTokens(value).map((token, i) => (
            <span key={i} className={TOKEN_CLASS[token.kind]}>
              {token.text}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: IconName;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand/8 text-brand ring-1 ring-brand/15">
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <p className="font-display text-base font-semibold">{title}</p>
      {children ? <div className="max-w-sm text-sm text-ink/70">{children}</div> : null}
      {action}
    </div>
  );
}

export function ErrorState({
  title,
  detail,
  onRetry,
}: {
  title: string;
  detail?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center"
    >
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand text-cream">
        <Icon name="alert" className="h-5 w-5" />
      </span>
      <p className="font-display text-base font-semibold">{title}</p>
      {detail ? <p className="max-w-sm text-sm text-ink/70">{detail}</p> : null}
      {onRetry ? (
        <button type="button" className="ui-btn ui-btn-ghost" onClick={onRetry}>
          <Icon name="refresh" />
          Try again
        </button>
      ) : null}
    </div>
  );
}

/** ok, error and denied: same palette, told apart by icon and word. */
export function StatusPill({ status, code }: { status: string; code?: string | null }) {
  const look =
    status === "ok"
      ? { cls: "ui-chip-solid", icon: "check" as const }
      : status === "denied"
        ? { cls: "border-brand-deep/50 text-brand-deep", icon: "lock" as const }
        : { cls: "ui-chip-solid-brand", icon: "x" as const };
  return (
    <span className={`ui-chip ${look.cls}`} title={code ?? undefined}>
      <Icon name={look.icon} className="h-3 w-3" />
      {status}
    </span>
  );
}
