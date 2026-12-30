import { describe, expect, it } from "vitest";
import { loadHighlight } from "./highlight";
import { codeLang, escapeHtml, renderMarkdown, slugify, type Highlight } from "./markdown";

// A stand-in highlighter: escapes and tags the language, like shiki's <pre>.
const fake: Highlight = (code, lang) =>
  `<pre data-test-lang="${lang}"><code>${escapeHtml(code)}</code></pre>`;

const render = (markdown: string, title?: string) =>
  renderMarkdown(markdown, { highlight: fake, title });

describe("headings", () => {
  it("gives h2 to h4 ids and anchor links, and lists h2 and h3 in the outline", () => {
    const { html, toc } = render(
      "# Title\n\n## Getting started\n\n### `createToolRegistry(options)`\n\n#### Deep\n",
    );
    expect(html).toContain(
      '<h2 id="getting-started">Getting started<a class="heading-anchor" href="#getting-started"',
    );
    expect(html).toContain(
      '<h3 id="createtoolregistryoptions"><code>createToolRegistry(options)</code>',
    );
    expect(html).toContain('<h4 id="deep">');
    expect(toc).toEqual([
      { id: "getting-started", text: "Getting started", depth: 2 },
      { id: "createtoolregistryoptions", text: "createToolRegistry(options)", depth: 3 },
    ]);
  });

  it("names each anchor link after its section", () => {
    const { html } = render("## Errors\n");
    expect(html).toContain('aria-label="Link to this section: Errors"');
  });

  it("keeps ids unique the way GitHub does", () => {
    const { toc } = render("## `@trpc-mcp/core`\n\n## Usage\n\n### `@trpc-mcp/core`\n\n## Usage\n");
    expect(toc.map((t) => t.id)).toEqual(["trpc-mcpcore", "usage", "trpc-mcpcore-1", "usage-1"]);
  });

  it("takes the first h1 out as the title, optionally replaced, and drops later ones", () => {
    const own = render("# Durable *tasks*\n\nText.\n");
    expect(own.title).toBe("Durable <em>tasks</em>");
    expect(own.html).not.toContain("<h1");

    const replaced = render("# API.md\n\n# Part 1: Library API\n\nBody.\n", "API reference");
    expect(replaced.title).toBe("API reference");
    expect(replaced.html).not.toContain("Part 1");
    expect(replaced.html).toContain("<p>Body.</p>");
  });

  it("escapes a replacement title", () => {
    expect(render("# x\n", "<b>A & B</b>").title).toBe("&lt;b&gt;A &amp; B&lt;/b&gt;");
  });

  it("decodes entities in the outline text", () => {
    const { toc } = render("## Tom &amp; Jerry\n");
    expect(toc[0]?.text).toBe("Tom & Jerry");
  });
});

describe("code blocks", () => {
  it("highlights with the fence language and adds a copy button", () => {
    const { html } = render("```ts\nconst a = 1;\n```\n");
    expect(html).toContain('<figure class="code-block" data-lang="typescript">');
    expect(html).toContain("<span>TypeScript</span>");
    expect(html).toContain('<button type="button" class="code-copy" data-copy-code');
    expect(html).toContain('aria-label="Copy the TypeScript code"');
    expect(html).toContain('<pre data-test-lang="typescript"><code>const a = 1;</code></pre>');
  });

  it("treats untagged and unknown fences as plain text", () => {
    expect(render("```\n┌─┐\n```\n").html).toContain('data-lang="text"');
    expect(render("```brainfuck\n+\n```\n").html).toContain('data-lang="text"');
  });

  it("maps fence names to languages", () => {
    expect(codeLang("ts")).toBe("typescript");
    expect(codeLang("sh")).toBe("bash");
    expect(codeLang("bash title=install")).toBe("bash");
    expect(codeLang("mermaid")).toBe("mermaid");
    expect(codeLang(undefined)).toBe("text");
  });

  it("shiki colours tokens with the palette variables and escapes the code", async () => {
    const highlight = await loadHighlight();
    const ts = highlight('import { z } from "zod"; // <ok>', "typescript");
    expect(ts).toContain("var(--code-keyword)");
    expect(ts).toContain("var(--code-string)");
    expect(ts).toContain("var(--code-comment);font-style:italic");
    expect(ts).toContain("&#x3C;ok>");
    expect(ts).not.toContain("<ok>");
    const text = highlight("<script>alert(1)</script>", "text");
    expect(text).not.toContain("<script>");
  });
});

describe("tables, callouts and images", () => {
  it("wraps tables in a labelled, focusable scroll region", () => {
    const { html } = render("| Package | Purpose |\n| --- | --- |\n| core | registry |\n");
    expect(html).toMatch(
      /^<div class="table-wrap" role="region" aria-label="Table: Package, Purpose" tabindex="0"><table>/,
    );
  });

  it("turns blockquotes into callouts by their opening word", () => {
    const warning = render("> **Warning:** never share one toolset.\n").html;
    expect(warning).toContain(
      '<aside class="callout callout-warning" role="note" aria-label="Warning">',
    );
    expect(warning).toContain("<strong>Warning:</strong> never share one toolset.");
    expect(render("> **Experimental.** May change.\n").html).toContain("callout-experimental");
    expect(render("> Tip: use pnpm.\n").html).toContain("callout-tip");
    expect(render("> Signatures are the design target.\n").html).toContain("callout-note");
  });

  it("loads images lazily", () => {
    const { html } = render("![Durable task flow](/diagrams/durable-task.svg)\n");
    expect(html).toContain(
      '<img src="/diagrams/durable-task.svg" alt="Durable task flow" loading="lazy" decoding="async">',
    );
  });
});

describe("slugify", () => {
  it("lower-cases, drops punctuation and joins words with hyphens", () => {
    expect(slugify("Exposure, policy and authorization")).toBe("exposure-policy-and-authorization");
    expect(slugify("10. Key decisions (ADR summary)")).toBe("10-key-decisions-adr-summary");
    expect(slugify("snake_case stays")).toBe("snake_case-stays");
    expect(slugify("!!!")).toBe("section");
  });
});
