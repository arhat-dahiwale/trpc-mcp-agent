import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ToastProvider } from "../components/toast";
import "./globals.css";

// Shared with the landing page and the docs site (apps/theme/fonts).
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
  title: "trpc-mcp playground",
  description: "Browse and call tRPC tools as each role, chat with them, and run durable tasks.",
};

export const viewport: Viewport = {
  themeColor: "#0a0a0a",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${spaceGrotesk.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-cream-deep font-sans text-ink antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
