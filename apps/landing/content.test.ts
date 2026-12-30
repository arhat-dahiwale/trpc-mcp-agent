import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ALTERNATIVES,
  DIFFERS_IN_SHORT,
  DIFFERS_INTRO,
  DIFFERS_SOURCE,
  FEATURES,
  HERO_HEADLINE,
  HERO_TAGLINE,
  INSPECTOR_COMMAND,
  INSTALL_COMMAND,
  MCP_SERVER_SNIPPET,
  PACKAGES,
  REQUIREMENTS,
  ROUTER_SNIPPET,
} from "./content";

const readme = readFileSync(fileURLToPath(new URL("../../README.md", import.meta.url)), "utf8");

const sourceOf = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

describe("landing content", () => {
  it("renders the six advertised features", () => {
    expect(FEATURES).toHaveLength(6);
    for (const feature of FEATURES) {
      expect(feature.title.length).toBeGreaterThan(10);
      expect(feature.body.length).toBeGreaterThan(40);
    }
  });

  it("lists exactly the five published packages, matching the README", () => {
    expect(PACKAGES.map((p) => p.name)).toEqual([
      "@trpc-mcp/core",
      "@trpc-mcp/mcp",
      "@trpc-mcp/ai-sdk",
      "@trpc-mcp/otel",
      "@trpc-mcp/tasks-bullmq",
    ]);
    // Same name and purpose as the README's packages table (inline-code ticks aside).
    const plain = readme.replaceAll("`", "");
    for (const pkg of PACKAGES) {
      expect(plain).toContain(`| ${pkg.name} | ${pkg.purpose} |`);
    }
  });

  it("quickstart snippets are copied verbatim from the README", () => {
    expect(readme).toContain(ROUTER_SNIPPET);
    expect(readme).toContain(MCP_SERVER_SNIPPET);
    expect(readme).toContain(INSPECTOR_COMMAND);
    expect(readme).toContain(INSTALL_COMMAND);
    expect(readme).toContain(REQUIREMENTS);
  });

  it("states the same Node requirement as the published packages' engines", () => {
    const engines = JSON.parse(sourceOf("../../packages/core/package.json")) as {
      engines: { node: string };
    };
    expect(engines.engines.node).toBe(">=22");
    expect(REQUIREMENTS).toContain("Node 22 or later");
  });

  it("hero copy matches the README positioning", () => {
    // The headline is the README's opening sentence.
    expect(readme).toContain(`**${HERO_HEADLINE}.**`);
    expect(HERO_HEADLINE).toContain("existing tRPC router");
    expect(HERO_HEADLINE).toContain("same auth and middleware");
    // Durable tasks are named as experimental and as the standard extension, never as new.
    expect(HERO_TAGLINE).toContain(
      "Experimental: durable tasks on the standard MCP Tasks extension",
    );
    expect(`${HERO_HEADLINE} ${HERO_TAGLINE}`.toLowerCase()).not.toMatch(/\bnew\b/);
  });
});

describe("landing page structure", () => {
  const page = sourceOf("./app/page.tsx");
  const hero = sourceOf("./components/hero.tsx");
  const quickstart = sourceOf("./components/quickstart.tsx");
  const footer = sourceOf("./components/footer.tsx");
  const features = sourceOf("./components/features.tsx");
  const packagesTable = sourceOf("./components/packages-table.tsx");
  const pipeline = sourceOf("./components/pipeline.tsx");
  const differs = sourceOf("./components/differs.tsx");

  it("mounts all key sections in order", () => {
    const order = [
      ["<Hero />", hero],
      ["<Features />", features],
      ["<Pipeline />", pipeline],
      ["<Quickstart />", quickstart],
      ["<Differs />", differs],
      ["<PackagesTable />", packagesTable],
      ["<Footer />", footer],
    ] as const;
    let cursor = -1;
    for (const [marker] of order) {
      const at = page.indexOf(marker);
      expect(at, `${marker} should appear on the page`).toBeGreaterThan(-1);
      expect(at, `${marker} should keep section order`).toBeGreaterThan(cursor);
      cursor = at;
    }
  });

  it("anchors referenced by the nav exist as section ids", () => {
    const nav = sourceOf("./components/nav.tsx");
    const all = [page, hero, features, pipeline, quickstart, differs, packagesTable].join("\n");
    const linked = [...nav.matchAll(/href: "#([a-z-]+)"/g)].map((m) => m[1]);
    expect(linked).toEqual(["features", "how", "quickstart", "differs", "packages"]);
    for (const id of [...linked, "top"]) {
      expect(all).toContain(`id="${id}"`);
    }
  });

  it("how-this-differs cards are the README's own words", () => {
    // README drift guard: the section is copied, never rewritten (inline-code ticks aside).
    const plain = readme.replaceAll("`", "");
    const section = plain.slice(
      plain.indexOf("## How this differs"),
      plain.indexOf("## Quickstart"),
    );
    expect(section).toContain(DIFFERS_INTRO);
    expect(section).toContain(`${DIFFERS_SOURCE}:`);
    expect(section).toContain(DIFFERS_IN_SHORT);
    expect(ALTERNATIVES.map((a) => a.name)).toEqual([
      "trpc-to-mcp",
      "@upstash/mcp-toolkit",
      "mcp-durable-tasks",
    ]);
    for (const alt of ALTERNATIVES) {
      expect(section).toContain(`**[${alt.name}](${alt.url})** (${alt.version}) ${alt.does}`);
      expect(section).toContain(alt.differs);
    }
    // Durable tasks are never presented as new here either.
    expect(differs).not.toMatch(/\bnew\b/i);
  });

  it("hero renders the headline and both CTAs", () => {
    expect(hero).toContain("{HERO_HEADLINE}");
    expect(hero).toContain("#quickstart");
    expect(hero).toContain("GitHub");
  });

  it("quickstart section embeds the real snippets", () => {
    expect(quickstart).toContain("ROUTER_SNIPPET");
    expect(quickstart).toContain("MCP_SERVER_SNIPPET");
    expect(quickstart).toContain("INSPECTOR_COMMAND");
  });

  it("the hero's 3D logo stays light and optional", () => {
    const heroLogo = sourceOf("./components/hero-logo.tsx");
    const logo3d = sourceOf("./components/logo-3d.tsx");
    // three.js is a separate chunk, loaded only when the 3D logo is shown.
    expect(heroLogo).toContain('dynamic(() => import("./logo-3d")');
    expect(heroLogo).toContain("prefers-reduced-motion: reduce");
    expect(heroLogo).toContain("prefersStaticMotion()");
    expect(heroLogo).toContain("<LogoMark");
    // Capped pixel ratio, and no drawing while off screen or in a hidden tab.
    expect(logo3d).toContain("Math.min(window.devicePixelRatio || 1, 2)");
    expect(logo3d).toContain("IntersectionObserver");
    expect(logo3d).toContain("visibilitychange");
    expect(logo3d).toContain("webglcontextlost");
  });

  it("no lorem ipsum anywhere", () => {
    const all = sourceOf("./app/page.tsx") + sourceOf("./content.ts");
    expect(all.toLowerCase()).not.toContain("lorem");
    expect(all.toLowerCase()).not.toContain("ipsum");
    expect(all.toLowerCase()).not.toContain("placeholder");
  });
});
