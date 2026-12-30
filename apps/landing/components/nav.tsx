"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useId, useState } from "react";
import { GITHUB_URL } from "../content";
import { DOCS_PAGES, docsLink, linkProps } from "../site-links";
import { GithubIcon } from "./icons";
import { LogoMark } from "./logo-mark";

const DOCS_HOME = docsLink(DOCS_PAGES[0]!);

const LINKS = [
  { href: "#features", label: "Features" },
  { href: "#how", label: "How it works" },
  { href: "#quickstart", label: "Quickstart" },
  { href: "#differs", label: "How it differs" },
  { href: "#packages", label: "Packages" },
] as const;

export function Nav() {
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <motion.header
      initial={reduced ? false : { y: -32, opacity: 0 }}
      animate={reduced ? undefined : { y: 0, opacity: 1 }}
      transition={{ duration: 0.7, ease: "easeOut" }}
      className="fixed inset-x-0 top-0 z-50"
    >
      {/* Opaque enough to stay dark over the cream sections too. */}
      <div className="border-b border-cream/10 bg-ink/85 backdrop-blur-xl backdrop-saturate-150">
        <nav
          aria-label="Main"
          className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-6"
        >
          <a href="#top" className="flex shrink-0 items-center gap-3 rounded-md">
            <LogoMark className="h-7 w-7" />
            <span className="font-mono text-sm font-semibold tracking-tight text-cream">
              trpc-mcp
            </span>
          </a>
          <div className="hidden items-center gap-7 lg:flex">
            {LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="rounded-md text-sm text-cream/75 transition-colors hover:text-cream"
              >
                {link.label}
              </a>
            ))}
            <a
              {...linkProps(DOCS_HOME)}
              className="rounded-md text-sm text-cream/75 transition-colors hover:text-cream"
            >
              Docs
            </a>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-2 rounded-full border border-cream/25 px-4 py-2 text-sm font-medium text-cream transition-colors hover:border-cream/50 hover:bg-cream/10"
            >
              <GithubIcon className="h-4 w-4" />
              <span className="hidden sm:inline">GitHub</span>
              <span className="sr-only sm:hidden">GitHub</span>
            </a>
            <button
              type="button"
              className="grid h-10 w-10 place-items-center rounded-full border border-cream/25 text-cream transition-colors hover:border-cream/50 hover:bg-cream/10 lg:hidden"
              aria-expanded={open}
              aria-controls={menuId}
              aria-label={open ? "Close menu" : "Open menu"}
              onClick={() => setOpen((value) => !value)}
            >
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                aria-hidden="true"
              >
                {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
            </button>
          </div>
        </nav>
        <div
          id={menuId}
          hidden={!open}
          className="border-t border-cream/10 px-6 pb-5 pt-2 lg:hidden"
        >
          <ul className="mx-auto grid max-w-6xl gap-1">
            {LINKS.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  onClick={() => setOpen(false)}
                  className="block rounded-lg px-3 py-2.5 text-base text-cream/85 hover:bg-cream/10 hover:text-cream"
                >
                  {link.label}
                </a>
              </li>
            ))}
            <li>
              <a
                {...linkProps(DOCS_HOME)}
                className="block rounded-lg px-3 py-2.5 text-base text-cream/85 hover:bg-cream/10 hover:text-cream"
              >
                Docs
              </a>
            </li>
          </ul>
        </div>
      </div>
    </motion.header>
  );
}
