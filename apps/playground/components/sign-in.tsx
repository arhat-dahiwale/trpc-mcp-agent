"use client";

import { useState } from "react";
import { DEMO_USERS, type Role } from "../lib/api";
import { ROLES } from "../lib/roles";
import { RoleBadge } from "./common";
import { Icon, Spinner } from "./icons";

/** Four demo accounts, one per role, each with what that role can see. */
export function SignIn({ onSignIn }: { onSignIn: (email: string) => Promise<void> }) {
  const [pending, setPending] = useState<Role | null>(null);
  return (
    <section className="mx-auto max-w-5xl py-6 sm:py-10" aria-labelledby="sign-in-heading">
      <div className="max-w-2xl">
        <p className="ui-chip ui-chip-brand uppercase tracking-[0.16em]">Demo</p>
        <h1
          id="sign-in-heading"
          className="mt-4 font-display text-3xl font-bold tracking-tight sm:text-4xl"
        >
          Sign in as a demo user
        </h1>
        <p className="mt-3 text-base leading-relaxed text-ink/75">
          One tRPC router serves this page, MCP clients and the AI chat. Each role sees a different
          set of tools, because the same policy and middleware decide for all three.
        </p>
      </div>

      <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="sign-in">
        {DEMO_USERS.map((user) => {
          const info = ROLES[user.role];
          return (
            <li key={user.email} className="min-w-0">
              <button
                type="button"
                data-testid={`sign-in-${user.role}`}
                disabled={pending !== null}
                onClick={async () => {
                  setPending(user.role);
                  try {
                    await onSignIn(user.email);
                  } finally {
                    setPending(null);
                  }
                }}
                className="ui-card group flex h-full w-full flex-col items-start gap-3 p-5 text-left transition-[border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-ink/25 disabled:cursor-wait"
              >
                <RoleBadge role={user.role} />
                <span>
                  <span className="block font-display text-lg font-semibold">{user.name}</span>
                  <span className="block font-mono text-xs text-ink/65">{user.email}</span>
                </span>
                <span className="text-sm leading-relaxed text-ink/80">{info.sees}</span>
                <span className="mt-auto inline-flex items-center gap-1.5 pt-2 text-sm font-semibold text-brand-deep">
                  {pending === user.role ? <Spinner /> : null}
                  {pending === user.role ? "Signing in…" : `Sign in as ${info.label.toLowerCase()}`}
                  {pending === user.role ? null : (
                    <Icon
                      name="arrowRight"
                      className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                    />
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-6 flex items-center gap-2 text-xs text-ink/65">
        <Icon name="lock" className="h-3.5 w-3.5" />
        Demo data only: the seeded users share a published password.
      </p>
    </section>
  );
}
