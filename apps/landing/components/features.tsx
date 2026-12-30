import { FEATURES } from "../content";
import { FeatureIcon } from "./icons";
import { Reveal } from "./reveal";
import { SectionHeading } from "./section-heading";

export function Features() {
  return (
    <section id="features" className="relative overflow-hidden bg-cream text-ink">
      {/* Soft red and cream glows give the glass cards something to refract. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -left-32 top-24 h-96 w-96 rounded-full bg-brand/12 blur-3xl" />
        <div className="absolute -right-28 top-1/2 h-80 w-80 rounded-full bg-brand-bright/10 blur-3xl" />
        <div className="absolute bottom-16 left-1/3 h-72 w-72 rounded-full bg-cream-dim/70 blur-3xl" />
      </div>

      <div className="relative mx-auto max-w-6xl px-6 py-24 md:py-32">
        <SectionHeading
          eyebrow="Why trpc-mcp"
          title={<>Everything agents need. Nothing you don&rsquo;t already have.</>}
        >
          Your tRPC router already has schemas, auth, and permissions. trpc-mcp adapts it to MCP and
          the Vercel AI SDK instead of making you rebuild any of it.
        </SectionHeading>

        <ul className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature, i) => (
            <Reveal as="li" key={feature.title} delay={(i % 3) * 0.08} className="h-full">
              <article className="glass-light group relative h-full overflow-hidden rounded-2xl p-7 transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[0_18px_40px_-24px_color-mix(in_srgb,var(--color-brand)_55%,transparent)]">
                <span
                  aria-hidden="true"
                  className="absolute inset-x-7 top-0 h-px bg-gradient-to-r from-transparent via-brand/45 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                />
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand/10 text-brand ring-1 ring-brand/15">
                  <FeatureIcon name={feature.icon} />
                </span>
                <h3 className="mt-5 font-display text-xl font-semibold tracking-tight">
                  {feature.title}
                </h3>
                <p className="mt-3 text-[15px] leading-relaxed text-ink/75">{feature.body}</p>
              </article>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}
