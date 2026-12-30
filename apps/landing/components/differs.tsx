import { ALTERNATIVES, DIFFERS_INTRO, DIFFERS_IN_SHORT, DIFFERS_SOURCE } from "../content";
import { Reveal } from "./reveal";
import { SectionHeading } from "./section-heading";

/** The README's "How this differs", as cards: what each project does, and where this one differs. */
export function Differs() {
  return (
    <section id="differs" className="relative bg-cream-deep text-ink">
      <div className="mx-auto max-w-6xl px-6 py-24 md:py-32">
        <SectionHeading eyebrow="How this differs" title="Overlaps, said plainly.">
          {DIFFERS_INTRO} {DIFFERS_SOURCE}.
        </SectionHeading>

        <ul className="mt-14 grid gap-5 lg:grid-cols-3">
          {ALTERNATIVES.map((alt, i) => (
            <Reveal as="li" key={alt.name} delay={i * 0.08} className="h-full">
              <article className="flex h-full flex-col rounded-2xl border border-ink/10 bg-cream p-7 shadow-[0_1px_0_0_rgb(255_255_255/0.7)_inset]">
                <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h3 className="min-w-0 break-words font-mono text-[15px] font-semibold">
                    <a
                      href={alt.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-brand"
                    >
                      {alt.name}
                    </a>
                  </h3>
                  <span className="font-mono text-xs text-ink/65">v{alt.version}</span>
                </header>
                <p className="mt-4 text-[15px] leading-relaxed text-ink/80">
                  <span className="font-medium text-ink">{alt.name}</span> {alt.does}
                </p>
                <div className="mt-5 flex-1 border-t border-ink/10 pt-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-brand-deep">
                    Where trpc-mcp differs
                  </p>
                  <p className="mt-2 text-[15px] leading-relaxed text-ink/80">{alt.differs}</p>
                </div>
              </article>
            </Reveal>
          ))}
        </ul>

        <Reveal delay={0.2}>
          <p className="mt-10 max-w-3xl border-l-2 border-brand pl-5 text-lg leading-relaxed text-ink/85">
            {DIFFERS_IN_SHORT}
          </p>
        </Reveal>
      </div>
    </section>
  );
}
