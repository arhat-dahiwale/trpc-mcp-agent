import { GITHUB_BLOB_URL, GITHUB_URL } from "../content";
import { DOCS_PAGES, docsLink, linkProps } from "../site-links";
import { GithubIcon } from "./icons";
import { LogoMark } from "./logo-mark";

const PROJECT = [
  { label: "GitHub — arhat-dahiwale/trpc-mcp-agent", href: GITHUB_URL },
  { label: "Product requirements (PRD.md)", href: `${GITHUB_BLOB_URL}/PRD.md` },
  { label: "Security policy", href: `${GITHUB_BLOB_URL}/SECURITY.md` },
  { label: "Contributing", href: `${GITHUB_BLOB_URL}/CONTRIBUTING.md` },
] as const;

const ECOSYSTEM = [
  { label: "Model Context Protocol", href: "https://modelcontextprotocol.io" },
  { label: "tRPC", href: "https://trpc.io" },
  { label: "Vercel AI SDK", href: "https://sdk.vercel.ai" },
] as const;

const heading = "font-mono text-xs uppercase tracking-[0.16em] text-cream/60";
const link = "rounded text-sm text-cream/80 transition-colors hover:text-cream";

export function Footer() {
  return (
    <footer className="relative border-t border-cream/10 bg-ink text-cream">
      <div className="mx-auto max-w-6xl px-6 py-16 md:py-20">
        <div className="grid gap-12 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <div className="flex items-center gap-3">
              <LogoMark className="h-8 w-8" />
              <span className="font-mono text-base font-semibold tracking-tight">trpc-mcp</span>
              <span className="chip !px-3 !py-1 !text-[10px]">pre-alpha</span>
            </div>
            <p className="mt-5 max-w-sm text-sm leading-relaxed text-cream/70">
              Your tRPC API, agent-ready. One line of setup, zero new permission systems, both Zod
              lines supported.
            </p>
          </div>

          <nav aria-label="Docs">
            <p className={heading}>Docs</p>
            <ul className="mt-4 space-y-3">
              {DOCS_PAGES.map((page) => (
                <li key={page.label}>
                  <a {...linkProps(docsLink(page))} className={link}>
                    {page.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-label="Project">
            <p className={heading}>Project</p>
            <ul className="mt-4 space-y-3">
              {PROJECT.map((item) => (
                <li key={item.label}>
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noreferrer"
                    className={`inline-flex items-center gap-2 ${link}`}
                  >
                    {item.href === GITHUB_URL && <GithubIcon className="h-3.5 w-3.5" />}
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-label="Ecosystem">
            <p className={heading}>Ecosystem</p>
            <ul className="mt-4 space-y-3">
              {ECOSYSTEM.map((item) => (
                <li key={item.label}>
                  <a href={item.href} target="_blank" rel="noreferrer" className={link}>
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="mt-16 flex flex-wrap items-center justify-between gap-4 border-t border-cream/10 pt-8">
          <p className="text-sm text-cream/65">© 2026 arhat-dahiwale. MIT License.</p>
          <p className="font-mono text-xs text-cream/60">
            Before 1.0, any minor release may change the API.
          </p>
        </div>
      </div>
    </footer>
  );
}
