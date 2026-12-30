import { PIPELINE } from "../content";
import { Reveal } from "./reveal";
import { SectionHeading } from "./section-heading";

export function Pipeline() {
  return (
    <section id="how" className="relative bg-cream pb-24 text-ink md:pb-32">
      <div className="mx-auto max-w-6xl px-6">
        <SectionHeading eyebrow="How it works" title="One registry. Every protocol.">
          trpc-mcp introspects your router once and adapts it to MCP and the AI SDK. Every call
          executes through <code className="font-mono text-[0.9em] text-brand">createCaller</code> —
          your middleware remains the only permission system.
        </SectionHeading>

        <Reveal delay={0.1}>
          <ol className="mt-14 grid items-stretch gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr]">
            {PIPELINE.map((node, i) => {
              const isYours = node.title === "your tRPC router";
              const isCore = node.title === "@trpc-mcp/core";
              return (
                <li key={node.title} className="contents">
                  <div
                    className={`flex flex-col justify-center rounded-2xl px-6 py-5 ${
                      isYours
                        ? "border-2 border-brand bg-brand/5"
                        : isCore
                          ? "bg-ink text-cream shadow-[0_18px_40px_-24px_var(--color-ink)]"
                          : "glass-light"
                    }`}
                  >
                    <p
                      className={`font-mono text-sm font-semibold ${
                        isYours ? "text-brand" : isCore ? "text-brand-bright" : "text-ink"
                      }`}
                    >
                      {node.title}
                    </p>
                    <p className={`mt-1.5 text-sm ${isCore ? "text-cream/70" : "text-ink/70"}`}>
                      {node.sub}
                    </p>
                  </div>
                  {i < PIPELINE.length - 1 && (
                    <div
                      aria-hidden="true"
                      className="grid place-items-center py-0.5 text-brand md:py-0"
                    >
                      <span className="hidden text-xl md:block">→</span>
                      <span className="text-xl md:hidden">↓</span>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </Reveal>

        <Reveal delay={0.18}>
          <p className="mt-10 font-mono text-sm text-ink/70">
            createCaller · policy(ctx, tool) · Zod → JSON Schema · progress · cancellation
          </p>
        </Reveal>
      </div>
    </section>
  );
}
