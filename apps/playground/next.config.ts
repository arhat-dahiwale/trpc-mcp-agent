import type { NextConfig } from "next";

// The playground talks to the demo backend through same-origin rewrites, so
// Better Auth session cookies work without CORS. Rewrites forward request
// headers unchanged; server.ts sets X-Forwarded-For before they run.
const backend = process.env.BACKEND_URL ?? "http://localhost:3001";

// Rewrites are fixed at build time: set BACKEND_URL when building.
const nextConfig: NextConfig = {
  // Self-contained server bundle for the Docker image only.
  ...(process.env.NEXT_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  // engine.io only answers `/socket.io/` (with the slash); Next would
  // otherwise redirect it to `/socket.io` and the backend answers 404.
  skipTrailingSlashRedirect: true,
  // `next dev` writes a managed AGENTS.md into the app folder unless both are off
  // (names checked in next 16.5.3, dist/server/config-shared.d.ts).
  agentRules: false,
  experimental: { agentUpgrade: false },
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${backend}/api/:path*` },
      { source: "/mcp", destination: `${backend}/mcp` },
      { source: "/health", destination: `${backend}/health` },
      { source: "/socket.io/", destination: `${backend}/socket.io/` },
      { source: "/socket.io/:path+", destination: `${backend}/socket.io/:path+` },
    ];
  },
};

export default nextConfig;
