import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CodeCopy } from "../../components/code-copy";
import { GithubIcon, Icon, LogoMark } from "../../components/icons";
import { MobileNav } from "../../components/mobile-nav";
import { SideNav } from "../../components/side-nav";
import { Toc } from "../../components/toc";
import { PAGES, hrefFor, neighbours, pageFor, renderPage, sourcePath } from "../../lib/docs";
import { GITHUB_URL, SITE_URL } from "../../lib/site";

export const dynamicParams = false;

export function generateStaticParams(): Array<{ slug: string[] }> {
  return PAGES.map((p) => ({ slug: p.slug === "" ? [] : [p.slug] }));
}

type Props = { params: Promise<{ slug?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = pageFor(slug?.join("/") ?? "");
  return { title: page === undefined ? "trpc-mcp docs" : `${page.title} · trpc-mcp docs` };
}

const headerLink =
  "inline-flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-medium text-cream/85 transition-colors hover:bg-cream/10 hover:text-cream";

export default async function DocPage({ params }: Props) {
  const { slug } = await params;
  const page = pageFor(slug?.join("/") ?? "");
  if (page === undefined) notFound();
  // Rendered from repository Markdown at build time (trusted content).
  const { title, html, toc } = await renderPage(page);
  const { prev, next } = neighbours(page);
  const outline = toc.length > 1;

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-cream focus:px-4 focus:py-2 focus:text-ink"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 border-b border-cream/10 bg-ink text-cream">
        <div className="mx-auto flex h-16 max-w-[88rem] items-center gap-3 px-4 sm:px-6">
          <MobileNav>
            <SideNav current={page.slug} />
          </MobileNav>
          <a href="/" className="flex min-w-0 items-center gap-2.5 rounded-lg">
            <LogoMark className="h-7 w-7 shrink-0" />
            <span className="truncate font-mono text-sm font-semibold">
              trpc-mcp <span className="font-sans font-normal text-cream/65">docs</span>
            </span>
          </a>
          <nav aria-label="Site" className="ml-auto flex items-center gap-1 sm:gap-2">
            <a href={SITE_URL} data-testid="site-link" className={headerLink}>
              <Icon name="home" />
              <span className="hidden sm:inline">trpc-mcp home</span>
              <span className="sr-only sm:hidden">trpc-mcp home</span>
            </a>
            <a
              href={GITHUB_URL}
              data-testid="github-link"
              className={`${headerLink} border border-cream/25 hover:border-cream/50`}
            >
              <GithubIcon />
              <span className="hidden sm:inline">GitHub</span>
              <span className="sr-only sm:hidden">GitHub</span>
            </a>
          </nav>
        </div>
      </header>

      <div
        className={`mx-auto max-w-[88rem] px-4 sm:px-6 lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-10 ${
          outline ? "xl:grid-cols-[14rem_minmax(0,1fr)_13rem]" : ""
        }`}
      >
        <aside className="hidden lg:block">
          <div className="sticky top-16 max-h-[calc(100vh-4rem)] overflow-y-auto py-10 pr-1">
            <SideNav current={page.slug} />
          </div>
        </aside>

        <main id="main" className="min-w-0 scroll-mt-16 py-8 sm:py-10 lg:py-12">
          <div className="mx-auto max-w-3xl">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.16em] text-brand-deep">
              {page.group}
            </p>
            {title === "" ? (
              <h1 className="doc-title">{page.title}</h1>
            ) : (
              <h1 className="doc-title" dangerouslySetInnerHTML={{ __html: title }} />
            )}

            {outline ? (
              <details className="group mt-6 rounded-2xl border border-ink/10 bg-cream-deep xl:hidden">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center gap-2">
                    <Icon name="list" />
                    On this page
                  </span>
                  <Icon
                    name="arrowRight"
                    className="h-4 w-4 transition-transform group-open:rotate-90"
                  />
                </summary>
                <ul className="space-y-1 border-t border-ink/10 px-4 py-3 text-sm">
                  {toc.map((item) => (
                    <li key={item.id} className={item.depth === 3 ? "pl-4" : ""}>
                      <a
                        href={`#${item.id}`}
                        className="block py-1 text-ink/75 underline-offset-2 wrap-anywhere hover:text-brand-deep hover:underline"
                      >
                        {item.text}
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}

            <article className="doc mt-6" dangerouslySetInnerHTML={{ __html: html }} />

            <footer className="mt-16 border-t border-ink/10 pt-6">
              <a
                href={`${GITHUB_URL}/blob/main/${sourcePath(page)}`}
                className="inline-flex items-center gap-2 rounded text-sm font-medium text-ink/75 hover:text-brand-deep"
              >
                <Icon name="pencil" />
                Edit this page on GitHub
              </a>
              <nav aria-label="Previous and next pages" className="mt-6 grid gap-3 sm:grid-cols-2">
                {prev ? (
                  <a
                    href={hrefFor(prev)}
                    rel="prev"
                    className="group rounded-2xl border border-ink/10 p-4 transition-colors hover:border-brand/40 hover:bg-brand/[0.03]"
                  >
                    <span className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-ink/65">
                      <Icon name="arrowLeft" className="h-3.5 w-3.5" />
                      Previous
                    </span>
                    <span className="mt-1 block font-display text-base font-semibold group-hover:text-brand-deep">
                      {prev.title}
                    </span>
                  </a>
                ) : null}
                {next ? (
                  <a
                    href={hrefFor(next)}
                    rel="next"
                    className="group rounded-2xl border border-ink/10 p-4 text-right transition-colors hover:border-brand/40 hover:bg-brand/[0.03] sm:col-start-2"
                  >
                    <span className="flex items-center justify-end gap-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-ink/65">
                      Next
                      <Icon name="arrowRight" className="h-3.5 w-3.5" />
                    </span>
                    <span className="mt-1 block font-display text-base font-semibold group-hover:text-brand-deep">
                      {next.title}
                    </span>
                  </a>
                ) : null}
              </nav>
            </footer>
          </div>
        </main>

        {outline ? (
          <aside className="hidden xl:block">
            <div className="sticky top-16 max-h-[calc(100vh-4rem)] overflow-y-auto py-12">
              <Toc items={toc} />
            </div>
          </aside>
        ) : null}
      </div>

      <CodeCopy />
    </>
  );
}
