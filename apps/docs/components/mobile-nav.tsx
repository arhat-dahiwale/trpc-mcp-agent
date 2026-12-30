"use client";

import { useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons";

/**
 * The sidebar as a modal drawer below 1024px. A native <dialog> opened with
 * showModal() keeps focus inside, closes on Escape and makes the page behind
 * it inert.
 */
export function MobileNav({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  const show = () => {
    dialog.current?.showModal();
    setOpen(true);
  };
  const close = () => dialog.current?.close();

  return (
    <>
      <button
        type="button"
        onClick={show}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="docs-menu"
        className="-ml-2 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-cream hover:bg-cream/10 lg:hidden"
      >
        <Icon name="menu" className="h-5 w-5" />
        <span className="sr-only">Open the docs menu</span>
      </button>
      <dialog
        ref={dialog}
        id="docs-menu"
        aria-label="Docs menu"
        className="docs-drawer"
        onClose={() => setOpen(false)}
        // A click on the backdrop lands on the <dialog> itself, not on its content.
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <div className="flex h-full flex-col">
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-ink/10 px-4">
            <span className="font-mono text-sm font-semibold">
              trpc-mcp <span className="font-sans font-normal text-ink/65">docs</span>
            </span>
            <button
              type="button"
              onClick={close}
              className="grid h-10 w-10 place-items-center rounded-lg hover:bg-ink/[0.06]"
            >
              <Icon name="x" className="h-5 w-5" />
              <span className="sr-only">Close the menu</span>
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-3 py-6">{children}</div>
        </div>
      </dialog>
    </>
  );
}
