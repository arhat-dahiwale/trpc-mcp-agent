import type { ReactNode } from "react";
import { Reveal } from "./reveal";

/** Eyebrow chip, title and lead: the same opening for every section. */
export function SectionHeading({
  eyebrow,
  title,
  children,
  tone = "light",
}: {
  eyebrow: string;
  title: ReactNode;
  children?: ReactNode;
  tone?: "light" | "dark";
}) {
  return (
    <Reveal className="max-w-2xl">
      <p className={tone === "light" ? "chip chip-on-light" : "chip"}>{eyebrow}</p>
      <h2 className="section-title">{title}</h2>
      {children ? (
        <div
          className={`mt-5 text-lg leading-relaxed ${tone === "light" ? "text-ink/75" : "text-cream/75"}`}
        >
          {children}
        </div>
      ) : null}
    </Reveal>
  );
}
