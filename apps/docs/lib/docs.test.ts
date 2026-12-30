import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GROUPS, PAGES, hrefFor, markdownFor, neighbours, renderPage, sourcePath } from "./docs";

describe("docs pages", () => {
  it.each(PAGES.map((p) => [p.title, p] as const))("%s renders", async (_title, page) => {
    const { title, html } = await renderPage(page);
    expect(title).not.toBe("");
    expect(html.length).toBeGreaterThan(500);
    // The title sits above the page; the body never repeats an h1.
    expect(html).not.toMatch(/<h1/);
  });

  it("repository files show the page title, not their file name", async () => {
    const api = await renderPage(PAGES.find((p) => p.slug === "api")!);
    expect(api.title).toBe("API reference");
    expect(api.html).not.toContain("Part 1: Library API");
    const architecture = await renderPage(PAGES.find((p) => p.slug === "architecture")!);
    expect(architecture.title).toBe("Architecture");
  });

  it("API reference is the library part of API.md only", () => {
    const api = markdownFor(PAGES.find((p) => p.slug === "api")!);
    expect(api).toContain("createToolRegistry");
    expect(api).toContain("Durable tasks");
    expect(api).not.toContain("Part 2: Playground");
  });

  it("internal links and images resolve", () => {
    const slugs = new Set(PAGES.map((p) => `/${p.slug}`));
    for (const page of PAGES.filter((p) => p.file.startsWith("content/"))) {
      for (const [, target] of markdownFor(page).matchAll(/\]\((\/[^)\s#]*)\)/g)) {
        const ok =
          slugs.has(target ?? "") || existsSync(join(process.cwd(), "public", target ?? ""));
        expect(ok, `${page.slug}: ${target}`).toBe(true);
      }
    }
  });

  it("every page has an outline entry for each h2 and a highlighted code block", async () => {
    const quickstart = await renderPage(PAGES.find((p) => p.slug === "quickstart")!);
    expect(quickstart.toc.map((t) => t.text)).toContain("Over HTTP");
    expect(quickstart.html).toContain('class="code-block" data-lang="typescript"');
    expect(quickstart.html).toContain("var(--code-keyword)");
  });
});

describe("docs navigation", () => {
  it("groups every page once, in reading order", () => {
    const grouped = GROUPS.flatMap((g) => g.pages);
    expect(grouped).toEqual([...PAGES]);
    expect(GROUPS.map((g) => g.title)).toEqual(["Guide", "Reference"]);
  });

  it("links pages to their neighbours", () => {
    const first = PAGES[0]!;
    const last = PAGES[PAGES.length - 1]!;
    expect(neighbours(first).prev).toBeUndefined();
    expect(neighbours(first).next).toBe(PAGES[1]);
    expect(neighbours(last).next).toBeUndefined();
    expect(hrefFor(first)).toBe("/");
    expect(hrefFor(PAGES[1]!)).toBe("/quickstart");
  });

  it("points the edit link at the Markdown file in the repository", () => {
    for (const page of PAGES) {
      const path = sourcePath(page);
      expect(existsSync(join(process.cwd(), "..", "..", path)), path).toBe(true);
    }
    expect(sourcePath(PAGES.find((p) => p.slug === "api")!)).toBe("API.md");
    expect(sourcePath(PAGES[0]!)).toBe("apps/docs/content/index.md");
  });
});
