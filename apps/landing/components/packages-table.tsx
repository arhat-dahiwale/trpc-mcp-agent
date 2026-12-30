import { INSTALL_COMMAND, PACKAGES } from "../content";
import { Reveal } from "./reveal";
import { SectionHeading } from "./section-heading";

export function PackagesTable() {
  return (
    <section id="packages" className="relative bg-cream text-ink">
      <div className="mx-auto max-w-6xl px-6 py-24 md:py-32">
        <SectionHeading eyebrow="Packages" title="Small packages, sharp edges kept out.">
          Pick the adapters you need. Core has zero runtime dependencies — tRPC, Zod, the MCP SDK,
          and <code className="font-mono text-[0.9em]">ai</code> stay peer dependencies you already
          control.
        </SectionHeading>

        <Reveal delay={0.1} className="mt-14">
          {/* A table on wide screens, stacked rows on phones: same markup, no horizontal scroll. */}
          <table className="glass-light block w-full overflow-hidden rounded-2xl text-left md:table md:border-collapse">
            <thead className="sr-only md:not-sr-only md:table-header-group">
              <tr className="border-b border-ink/10">
                <th
                  scope="col"
                  className="px-6 py-4 font-mono text-xs font-medium uppercase tracking-[0.16em] text-ink/65"
                >
                  Package
                </th>
                <th
                  scope="col"
                  className="px-6 py-4 font-mono text-xs font-medium uppercase tracking-[0.16em] text-ink/65"
                >
                  Purpose
                </th>
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {PACKAGES.map((pkg) => (
                <tr
                  key={pkg.name}
                  className="block border-b border-ink/5 transition-colors last:border-b-0 hover:bg-brand/5 md:table-row"
                >
                  <th
                    scope="row"
                    className="block break-all px-6 pt-5 font-mono text-sm font-semibold text-brand md:table-cell md:whitespace-nowrap md:py-5"
                  >
                    <a
                      href={`https://www.npmjs.com/package/${pkg.name}`}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:underline hover:underline-offset-4"
                    >
                      {pkg.name}
                    </a>
                  </th>
                  <td className="block px-6 pb-5 pt-1.5 text-[15px] leading-relaxed text-ink/80 md:table-cell md:py-5">
                    {pkg.purpose}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Reveal>

        <Reveal delay={0.18}>
          <p className="mt-8 font-mono text-sm text-ink/70">
            {INSTALL_COMMAND.split("\n").map((line) => (
              <span
                key={line}
                className="block whitespace-pre-wrap break-words pl-[2ch] -indent-[2ch]"
              >
                <span className="text-brand" aria-hidden="true">
                  ${" "}
                </span>
                {line}
              </span>
            ))}
          </p>
        </Reveal>
      </div>
    </section>
  );
}
