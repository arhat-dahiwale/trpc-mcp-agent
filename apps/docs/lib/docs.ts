/**
 * Docs pages: Markdown from ./content, plus the repository's API.md (Part 1)
 * and ARCHITECTURE.md rendered at build time, so the reference never drifts
 * from the source of truth. All input is repository content (trusted).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadHighlight } from "./highlight";
import { renderMarkdown, type RenderedMarkdown } from "./markdown";

export interface PageDef {
  slug: string;
  title: string;
  file: string;
  group: "Guide" | "Reference";
  /** For repository docs: keep only the text before this heading. */
  until?: string;
}

const root = process.cwd();

export const PAGES: readonly PageDef[] = [
  { slug: "", title: "Overview", file: "content/index.md", group: "Guide" },
  { slug: "quickstart", title: "Quickstart", file: "content/quickstart.md", group: "Guide" },
  { slug: "concepts", title: "Concepts", file: "content/concepts.md", group: "Guide" },
  {
    slug: "durable-tasks",
    title: "Durable tasks",
    file: "content/durable-tasks.md",
    group: "Guide",
  },
  { slug: "recipes", title: "Recipes", file: "content/recipes.md", group: "Guide" },
  {
    slug: "observability",
    title: "Observability",
    file: "content/observability.md",
    group: "Guide",
  },
  {
    slug: "api",
    title: "API reference",
    file: "../../API.md",
    group: "Reference",
    until: "# Part 2",
  },
  {
    slug: "architecture",
    title: "Architecture",
    file: "../../ARCHITECTURE.md",
    group: "Reference",
  },
];

/** The sidebar: pages by group, in PAGES order. */
export const GROUPS: ReadonlyArray<{ title: PageDef["group"]; pages: readonly PageDef[] }> = (
  ["Guide", "Reference"] as const
).map((title) => ({ title, pages: PAGES.filter((p) => p.group === title) }));

export function pageFor(slug: string): PageDef | undefined {
  return PAGES.find((p) => p.slug === slug);
}

export function hrefFor(page: PageDef): string {
  return page.slug === "" ? "/" : `/${page.slug}`;
}

/** The page's Markdown file, relative to the repository root. */
export function sourcePath(page: PageDef): string {
  return page.file.startsWith("../../")
    ? page.file.slice("../../".length)
    : `apps/docs/${page.file}`;
}

/** The previous and next pages in reading order. */
export function neighbours(page: PageDef): { prev?: PageDef; next?: PageDef } {
  const at = PAGES.indexOf(page);
  return { prev: PAGES[at - 1], next: PAGES[at + 1] };
}

export function markdownFor(page: PageDef): string {
  const text = readFileSync(join(root, page.file), "utf8");
  if (page.until === undefined) return text;
  const end = text.indexOf(page.until);
  return end === -1 ? text : text.slice(0, end);
}

export async function renderPage(page: PageDef): Promise<RenderedMarkdown> {
  const highlight = await loadHighlight();
  // Repository files open with their file name ("# API.md"); the site shows the page title.
  const title = page.file.startsWith("../../") ? page.title : undefined;
  return renderMarkdown(markdownFor(page), { highlight, title });
}
