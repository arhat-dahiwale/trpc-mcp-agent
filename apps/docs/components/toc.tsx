"use client";

import { useEffect, useState } from "react";
import type { TocItem } from "../lib/markdown";

/**
 * Heading tops above this line (px from the viewport top) count as read. A
 * heading reached through a link stops at its scroll-margin-top (5.5rem, 88px,
 * in app/globals.css), so the line sits a little lower.
 */
const READ_LINE = 120;

/**
 * "On this page": the h2 and h3 headings, with the section being read
 * marked as it scrolls by.
 */
export function Toc({ items }: { items: TocItem[] }) {
  const [active, setActive] = useState(items[0]?.id ?? "");

  useEffect(() => {
    const headings = items
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null);
    if (headings.length === 0) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      let current = headings[0]!.id;
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top > READ_LINE) break;
        current = heading.id;
      }
      // At the very bottom the last sections can never reach the line: mark the last one.
      const atEnd =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      setActive(atEnd ? headings[headings.length - 1]!.id : current);
    };
    const onScroll = () => {
      if (frame === 0) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.cancelAnimationFrame(frame);
    };
  }, [items]);

  return (
    <nav aria-label="On this page">
      <p className="mb-3 font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-ink/65">
        On this page
      </p>
      <ul className="space-y-1 border-l border-ink/10 text-sm">
        {items.map((item) => {
          const current = item.id === active;
          return (
            <li key={item.id}>
              <a
                href={`#${item.id}`}
                aria-current={current ? "true" : undefined}
                className={`-ml-px block border-l-2 py-1 leading-snug wrap-anywhere transition-colors ${
                  item.depth === 3 ? "pl-6" : "pl-3"
                } ${
                  current
                    ? "border-brand font-medium text-brand-deep"
                    : "border-transparent text-ink/70 hover:border-ink/30 hover:text-ink"
                }`}
              >
                {item.text}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
