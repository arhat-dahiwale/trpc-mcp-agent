/**
 * Where the landing page sends readers for documentation: the docs site
 * (apps/docs) at NEXT_PUBLIC_DOCS_URL.
 *
 * Next.js inlines NEXT_PUBLIC_* variables at build time, so a static export
 * keeps the value it was built with. Without the variable, development
 * builds link to the local docs site (`pnpm dev:site` serves it on 3002) and
 * production builds keep linking to the Markdown on GitHub, so a hosted
 * landing page never points at localhost.
 */

import { GITHUB_BLOB_URL, GITHUB_URL } from "./content";

export const DEV_DOCS_URL = "http://localhost:3002";

/** The docs site origin (no trailing slash), or null for the GitHub fallback. */
export function resolveDocsUrl(
  value: string | undefined,
  nodeEnv: string | undefined,
): string | null {
  const configured = value?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  return nodeEnv === "production" ? null : DEV_DOCS_URL;
}

export const DOCS_URL = resolveDocsUrl(process.env.NEXT_PUBLIC_DOCS_URL, process.env.NODE_ENV);

export type DocsPage = {
  label: string;
  /** Path on the docs site ("" is its home page). */
  slug: string;
  /** Where the same text lives on GitHub (the production fallback). */
  github: string;
};

/** The docs site's pages that the landing page links to, in its sidebar order. */
export const DOCS_PAGES: readonly DocsPage[] = [
  { label: "Overview", slug: "", github: `${GITHUB_URL}#readme` },
  { label: "Quickstart", slug: "quickstart", github: `${GITHUB_URL}#quickstart` },
  {
    label: "Concepts",
    slug: "concepts",
    github: `${GITHUB_BLOB_URL}/apps/docs/content/concepts.md`,
  },
  {
    label: "Durable tasks",
    slug: "durable-tasks",
    github: `${GITHUB_BLOB_URL}/apps/docs/content/durable-tasks.md`,
  },
  { label: "API reference", slug: "api", github: `${GITHUB_BLOB_URL}/API.md` },
  { label: "Architecture", slug: "architecture", github: `${GITHUB_BLOB_URL}/ARCHITECTURE.md` },
];

export type Link = { href: string; external: boolean };

/** A docs link: the docs site page when one is configured, else the GitHub copy. */
export function docsLink(page: DocsPage, docsUrl: string | null = DOCS_URL): Link {
  if (docsUrl === null) return { href: page.github, external: true };
  return { href: page.slug === "" ? `${docsUrl}/` : `${docsUrl}/${page.slug}`, external: false };
}

/** Attributes for an anchor: GitHub opens in a new tab, the docs site does not. */
export function linkProps(link: Link) {
  return link.external
    ? { href: link.href, target: "_blank", rel: "noreferrer" }
    : { href: link.href };
}
