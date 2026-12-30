import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { GITHUB_BLOB_URL, GITHUB_URL } from "./content";
import { DEV_DOCS_URL, DOCS_PAGES, docsLink, linkProps, resolveDocsUrl } from "./site-links";

const source = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const readme = source("../../README.md");

describe("docs links (NEXT_PUBLIC_DOCS_URL)", () => {
  it("defaults to the local docs site in development and tests", () => {
    expect(resolveDocsUrl(undefined, "development")).toBe("http://localhost:3002");
    expect(resolveDocsUrl(undefined, "test")).toBe(DEV_DOCS_URL);
  });

  it("keeps the GitHub links in a production build without the variable", () => {
    expect(resolveDocsUrl(undefined, "production")).toBeNull();
    expect(resolveDocsUrl("  ", "production")).toBeNull();
    const api = DOCS_PAGES.find((p) => p.slug === "api")!;
    expect(docsLink(api, null)).toEqual({ href: `${GITHUB_BLOB_URL}/API.md`, external: true });
    for (const page of DOCS_PAGES) {
      expect(docsLink(page, null).href.startsWith(GITHUB_URL)).toBe(true);
    }
  });

  it("links every page to the configured docs site", () => {
    const url = resolveDocsUrl("https://docs.example/", "production");
    expect(url).toBe("https://docs.example");
    expect(DOCS_PAGES.map((p) => docsLink(p, url).href)).toEqual([
      "https://docs.example/",
      "https://docs.example/quickstart",
      "https://docs.example/concepts",
      "https://docs.example/durable-tasks",
      "https://docs.example/api",
      "https://docs.example/architecture",
    ]);
    expect(linkProps(docsLink(DOCS_PAGES[1]!, url))).toEqual({
      href: "https://docs.example/quickstart",
    });
    expect(linkProps(docsLink(DOCS_PAGES[1]!, null))).toMatchObject({ target: "_blank" });
  });

  it("only links to pages the docs site has", () => {
    const docsPages = source("../docs/lib/docs.ts");
    for (const page of DOCS_PAGES) {
      expect(docsPages).toContain(`slug: "${page.slug}"`);
    }
  });

  it("every docs link on the page goes through the setting", () => {
    for (const file of ["./components/nav.tsx", "./components/footer.tsx"]) {
      const code = source(file);
      expect(code).toContain("docsLink(");
      // The old hard-coded Markdown links are gone.
      expect(code).not.toMatch(/blob\/main\/(API|ARCHITECTURE|README)\.md/);
    }
  });

  it("README documents the variable, its defaults and pnpm dev:site", () => {
    expect(readme).toContain("NEXT_PUBLIC_DOCS_URL");
    expect(readme).toContain(DEV_DOCS_URL);
    expect(readme).toContain("pnpm dev:site");
    const root = JSON.parse(source("../../package.json")) as { scripts: Record<string, string> };
    expect(root.scripts["dev:site"]).toContain("@trpc-mcp/landing");
    expect(root.scripts["dev:site"]).toContain("@trpc-mcp/docs");
  });
});
