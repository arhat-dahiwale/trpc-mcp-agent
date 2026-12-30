import type { Metadata } from "next";
import { PAGES } from "../lib/docs";
import "./globals.css";

export const metadata: Metadata = {
  title: "trpc-mcp docs",
  description: "Expose a tRPC router as an MCP server and AI SDK toolset, with durable tasks.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <div className="mx-auto flex max-w-6xl gap-8 p-6">
          <nav className="w-48 shrink-0 space-y-1 text-sm" aria-label="Docs">
            <a href="/" className="mb-3 block text-lg font-semibold">
              trpc-mcp
            </a>
            {PAGES.map((p) => (
              <a
                key={p.slug}
                href={`/${p.slug}`}
                className="block rounded px-2 py-1 hover:bg-black/5"
              >
                {p.title}
              </a>
            ))}
          </nav>
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </body>
    </html>
  );
}
