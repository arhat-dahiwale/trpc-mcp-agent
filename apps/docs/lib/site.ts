/**
 * Links from the docs site back to the landing page (NEXT_PUBLIC_SITE_URL)
 * and to the repository.
 *
 * Next.js inlines NEXT_PUBLIC_* variables at build time. Without the
 * variable, development builds link to the local landing page (`pnpm
 * dev:site` serves it on 3000) and production builds link to the GitHub
 * repository, so a hosted docs site never points at localhost.
 */

export const GITHUB_URL = "https://github.com/arhat-dahiwale/trpc-mcp-agent";
export const DEV_SITE_URL = "http://localhost:3000";

/** The landing page origin (no trailing slash). */
export function resolveSiteUrl(value: string | undefined, nodeEnv: string | undefined): string {
  const configured = value?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  return nodeEnv === "production" ? GITHUB_URL : DEV_SITE_URL;
}

export const SITE_URL = resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL, process.env.NODE_ENV);
