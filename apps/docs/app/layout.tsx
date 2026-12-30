import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Shared with the landing page and the playground (apps/theme/fonts).
const spaceGrotesk = localFont({
  src: "../../theme/fonts/space-grotesk.woff2",
  variable: "--font-space-grotesk",
  weight: "300 700",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: "../../theme/fonts/jetbrains-mono.woff2",
  variable: "--font-jetbrains-mono",
  weight: "100 800",
  display: "swap",
});

export const metadata: Metadata = {
  title: "trpc-mcp docs",
  description: "Expose a tRPC router as an MCP server and AI SDK toolset, with durable tasks.",
};

export const viewport: Viewport = {
  themeColor: "#0a0a0a",
};

// The page renders the shell (header, sidebar, outline): it knows which page is current.
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${spaceGrotesk.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-cream font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
