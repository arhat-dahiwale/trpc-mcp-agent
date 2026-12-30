"use client";

import { useEffect, useState } from "react";
import { copyText } from "../lib/clipboard";

/**
 * One click handler for every code block's copy button. The buttons are
 * part of the build-time HTML (lib/markdown.ts) and stay hidden until this
 * runs, so a page without JavaScript shows no dead buttons.
 */
export function CodeCopy() {
  const [message, setMessage] = useState("");

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.copyReady = "";
    const timers = new Map<HTMLElement, number>();

    const onClick = async (event: MouseEvent) => {
      const button =
        event.target instanceof Element
          ? event.target.closest<HTMLButtonElement>("button[data-copy-code]")
          : null;
      if (button === null) return;
      const code = button.closest("figure")?.querySelector("pre")?.textContent ?? "";
      const ok = await copyText(code);
      const label = button.querySelector(".code-copy-text");
      button.dataset.state = ok ? "copied" : "failed";
      if (label !== null) label.textContent = ok ? "Copied" : "Copy failed";
      setMessage(ok ? "Code copied" : "Could not copy the code");
      window.clearTimeout(timers.get(button));
      timers.set(
        button,
        window.setTimeout(() => {
          delete button.dataset.state;
          if (label !== null) label.textContent = "Copy";
          setMessage("");
        }, 1800),
      );
    };

    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      for (const timer of timers.values()) window.clearTimeout(timer);
      delete root.dataset.copyReady;
    };
  }, []);

  return (
    <p role="status" className="sr-only">
      {message}
    </p>
  );
}
