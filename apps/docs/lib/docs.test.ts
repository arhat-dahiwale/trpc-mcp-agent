import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PAGES, markdownFor, renderPage } from "./docs";

describe("docs pages", () => {
  it.each(PAGES.map((p) => [p.title, p] as const))("%s renders", (_title, page) => {
    const html = renderPage(page);
    expect(html).toMatch(/<h1/);
    expect(html.length).toBeGreaterThan(500);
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
});
