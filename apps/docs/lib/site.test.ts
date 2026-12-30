import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEV_SITE_URL, GITHUB_URL, resolveSiteUrl } from "./site";

const readme = readFileSync(fileURLToPath(new URL("../../../README.md", import.meta.url)), "utf8");
const envExample = readFileSync(
  fileURLToPath(new URL("../../../.env.example", import.meta.url)),
  "utf8",
);

describe("link back to the landing page (NEXT_PUBLIC_SITE_URL)", () => {
  it("defaults to the local landing page in development and tests", () => {
    expect(resolveSiteUrl(undefined, "development")).toBe("http://localhost:3000");
    expect(resolveSiteUrl(undefined, "test")).toBe(DEV_SITE_URL);
    expect(resolveSiteUrl("", undefined)).toBe(DEV_SITE_URL);
  });

  it("never points a production build at localhost", () => {
    expect(resolveSiteUrl(undefined, "production")).toBe(GITHUB_URL);
    expect(resolveSiteUrl("   ", "production")).toBe(GITHUB_URL);
  });

  it("uses the configured origin, without a trailing slash", () => {
    expect(resolveSiteUrl("https://trpc-mcp.example/", "production")).toBe(
      "https://trpc-mcp.example",
    );
    expect(resolveSiteUrl(" http://localhost:4000 ", "development")).toBe("http://localhost:4000");
  });

  it("is documented with the same defaults in the README and .env.example", () => {
    expect(readme).toContain("NEXT_PUBLIC_SITE_URL");
    expect(readme).toContain(DEV_SITE_URL);
    expect(envExample).toContain("NEXT_PUBLIC_SITE_URL=");
  });
});
