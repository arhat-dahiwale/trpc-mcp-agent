/**
 * Docs pages: Markdown from ./content, plus the repository's API.md (Part 1)
 * and ARCHITECTURE.md rendered at build time, so the reference never drifts
 * from the source of truth. All input is repository content (trusted).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { marked } from "marked";

export interface PageDef {
  slug: string;
  title: string;
  file: string;
  /** For repository docs: keep only the text before this heading. */
  until?: string;
}

const root = process.cwd();

export const PAGES: readonly PageDef[] = [
  { slug: "", title: "Overview", file: "content/index.md" },
  { slug: "quickstart", title: "Quickstart", file: "content/quickstart.md" },
  { slug: "concepts", title: "Concepts", file: "content/concepts.md" },
  { slug: "durable-tasks", title: "Durable tasks", file: "content/durable-tasks.md" },
  { slug: "recipes", title: "Recipes", file: "content/recipes.md" },
  { slug: "observability", title: "Observability", file: "content/observability.md" },
  { slug: "api", title: "API reference", file: "../../API.md", until: "# Part 2" },
  { slug: "architecture", title: "Architecture", file: "../../ARCHITECTURE.md" },
];

export function pageFor(slug: string): PageDef | undefined {
  return PAGES.find((p) => p.slug === slug);
}

export function markdownFor(page: PageDef): string {
  const text = readFileSync(join(root, page.file), "utf8");
  if (page.until === undefined) return text;
  const end = text.indexOf(page.until);
  return end === -1 ? text : text.slice(0, end);
}

export function renderPage(page: PageDef): string {
  return marked(markdownFor(page), { async: false, gfm: true });
}
