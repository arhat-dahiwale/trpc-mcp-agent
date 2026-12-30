import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PAGES, pageFor, renderPage } from "../../lib/docs";

export const dynamicParams = false;

export function generateStaticParams(): Array<{ slug: string[] }> {
  return PAGES.map((p) => ({ slug: p.slug === "" ? [] : [p.slug] }));
}

type Props = { params: Promise<{ slug?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = pageFor(slug?.join("/") ?? "");
  return { title: page === undefined ? "trpc-mcp docs" : `${page.title} · trpc-mcp docs` };
}

export default async function DocPage({ params }: Props) {
  const { slug } = await params;
  const page = pageFor(slug?.join("/") ?? "");
  if (page === undefined) notFound();
  // Rendered from repository Markdown at build time (trusted content).
  return <article className="prose" dangerouslySetInnerHTML={{ __html: renderPage(page) }} />;
}
