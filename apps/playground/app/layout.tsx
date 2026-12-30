import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "trpc-mcp playground",
  description: "Browse and call tRPC tools as each role, chat with them, and run durable tasks.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans antialiased">{children}</body>
    </html>
  );
}
