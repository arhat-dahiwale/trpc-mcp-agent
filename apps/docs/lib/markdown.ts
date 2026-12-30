/**
 * Markdown to HTML for the docs site, at build time (marked 18): heading
 * ids with anchor links, the "On this page" outline, highlighted code blocks
 * with a copy button, scrollable tables, and blockquotes as callouts. The
 * input is repository Markdown (trusted); code text is escaped by the
 * highlighter.
 */

import { Marked, Renderer, type Token, type Tokens } from "marked";

export type CodeLang =
  "typescript" | "tsx" | "javascript" | "json" | "bash" | "yaml" | "mermaid" | "text";

/** Turns one code block into a `<pre>` element (lib/highlight.ts uses shiki). */
export type Highlight = (code: string, lang: CodeLang) => string;

export interface TocItem {
  id: string;
  text: string;
  depth: 2 | 3;
}

export interface RenderedMarkdown {
  /** The h1's inner HTML ("" when the Markdown has none); the page places it above the outline. */
  title: string;
  /** Everything after the title. */
  html: string;
  toc: TocItem[];
}

export interface RenderOptions {
  highlight: Highlight;
  /** Replaces the text of the page's h1 (repository files start with "# API.md"). */
  title?: string;
}

const LANG_ALIASES: Record<string, CodeLang> = {
  ts: "typescript",
  typescript: "typescript",
  tsx: "tsx",
  js: "javascript",
  javascript: "javascript",
  mjs: "javascript",
  json: "json",
  jsonc: "json",
  bash: "bash",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  yaml: "yaml",
  yml: "yaml",
  mermaid: "mermaid",
};

const LANG_LABELS: Record<CodeLang, string> = {
  typescript: "TypeScript",
  tsx: "TSX",
  javascript: "JavaScript",
  json: "JSON",
  bash: "Shell",
  yaml: "YAML",
  mermaid: "Mermaid",
  text: "Text",
};

export type CalloutKind = "note" | "warning" | "experimental" | "tip";

const CALLOUT_LABELS: Record<CalloutKind, string> = {
  note: "Note",
  warning: "Warning",
  experimental: "Experimental",
  tip: "Tip",
};

const svg = (paths: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const CALLOUT_ICONS: Record<CalloutKind, string> = {
  note: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/>'),
  warning: svg('<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.5"/>'),
  experimental: svg(
    '<path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3"/><path d="M7 15h10"/>',
  ),
  tip: svg(
    '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  ),
};

const COPY_ICON = svg(
  '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/>',
);

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};

/** The text renderer keeps entities from the source as written; outlines want the characters. */
function decodeEntities(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity);
}

/** The language of a fence info string; anything unknown is plain text. */
export function codeLang(info: string | undefined): CodeLang {
  const name = (info ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  return LANG_ALIASES[name] ?? "text";
}

/** GitHub-style heading id: lower case, punctuation dropped, spaces to hyphens. */
export function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s+/g, "-");
  return slug === "" ? "section" : slug;
}

/** "Warning", "Experimental", "Tip" or "Note", from a blockquote's opening words. */
export function calloutKind(tokens: Token[]): CalloutKind {
  const first = tokens[0];
  const lead = first?.type === "paragraph" ? (first as Tokens.Paragraph).text.trimStart() : "";
  const opening = lead.replace(/^[*_]+/, "");
  if (/^(warning|caution|danger)\b/i.test(opening)) return "warning";
  if (/^experimental\b/i.test(opening)) return "experimental";
  if (/^(tip|hint)\b/i.test(opening)) return "tip";
  return "note";
}

export function renderMarkdown(markdown: string, options: RenderOptions): RenderedMarkdown {
  const toc: TocItem[] = [];
  const used = new Set<string>();
  let title = "";
  let seenH1 = false;

  // Same scheme as GitHub: "usage", then "usage-1", "usage-2".
  const uniqueId = (base: string) => {
    let id = base;
    for (let n = 1; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  };

  const marked = new Marked({ gfm: true, async: false });
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        if (depth === 1) {
          // The first h1 is the page title. Later ones (API.md's "Part 1") would compete with it.
          if (!seenH1) title = options.title === undefined ? inner : escapeHtml(options.title);
          seenH1 = true;
          return "";
        }
        const text = decodeEntities(this.parser.parseInline(tokens, this.parser.textRenderer));
        const id = uniqueId(slugify(text));
        if (depth === 2 || depth === 3) toc.push({ id, text, depth });
        const label = escapeHtml(`Link to this section: ${text}`);
        return `<h${depth} id="${id}">${inner}<a class="heading-anchor" href="#${id}" aria-label="${label}">#</a></h${depth}>\n`;
      },

      code({ text, lang }) {
        const language = codeLang(lang);
        const label = LANG_LABELS[language];
        const pre = options.highlight(text.replace(/\n$/, ""), language);
        // The copy button works once components/code-copy.tsx has loaded; CSS hides it before.
        return (
          `<figure class="code-block" data-lang="${language}">` +
          `<figcaption class="code-head"><span>${label}</span>` +
          `<button type="button" class="code-copy" data-copy-code aria-label="Copy the ${label} code">` +
          `${COPY_ICON}<span class="code-copy-text">Copy</span></button></figcaption>` +
          `${pre}</figure>\n`
        );
      },

      blockquote({ tokens }) {
        const kind = calloutKind(tokens);
        return (
          `<aside class="callout callout-${kind}" role="note" aria-label="${CALLOUT_LABELS[kind]}">` +
          `${CALLOUT_ICONS[kind]}<div class="callout-body">${this.parser.parse(tokens)}</div></aside>\n`
        );
      },

      table(token) {
        const columns = token.header.map((cell) => cell.text).join(", ");
        const label = escapeHtml(`Table: ${decodeEntities(columns)}`);
        // Focusable, so a table wider than the page can be scrolled with the keyboard.
        return `<div class="table-wrap" role="region" aria-label="${label}" tabindex="0">${Renderer.prototype.table.call(this, token)}</div>\n`;
      },

      image({ href, title, text }) {
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
        return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}"${titleAttr} loading="lazy" decoding="async">`;
      },
    },
  });

  const html = marked.parse(markdown, { async: false });
  return { title, html, toc };
}
