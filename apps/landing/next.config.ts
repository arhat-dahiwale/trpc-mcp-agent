import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  // `next dev` writes a managed AGENTS.md into the app folder unless both are off
  // (names checked in next 16.5.3, dist/server/config-shared.d.ts).
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
