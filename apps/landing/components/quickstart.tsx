import {
  INSPECTOR_COMMAND,
  INSTALL_COMMAND,
  MCP_SERVER_SNIPPET,
  REQUIREMENTS,
  ROUTER_SNIPPET,
} from "../content";
import { CodeBlock } from "./code-block";
import { Reveal } from "./reveal";
import { SectionHeading } from "./section-heading";

export function Quickstart() {
  return (
    <section id="quickstart" className="relative overflow-hidden bg-ink text-cream">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute left-1/2 top-0 h-72 w-[62rem] max-w-none -translate-x-1/2 rounded-full bg-brand/15 blur-3xl" />
        <div className="absolute -right-40 bottom-0 h-96 w-96 rounded-full bg-brand-deep/25 blur-3xl" />
      </div>

      <div className="relative mx-auto max-w-6xl px-6 py-24 md:py-32">
        <SectionHeading
          tone="dark"
          eyebrow="Live quickstart"
          title="From router to server in three files."
        >
          This is the actual quickstart from the README — the exact same code is kept compiling and
          tested in{" "}
          <a
            href="https://github.com/arhat-dahiwale/trpc-mcp-agent/tree/main/examples/quickstart"
            target="_blank"
            rel="noreferrer"
            className="text-brand-bright underline decoration-brand/50 underline-offset-4 hover:decoration-brand-bright"
          >
            examples/quickstart
          </a>
          , so these snippets can never drift from the docs.
        </SectionHeading>

        {/* min-w-0 everywhere: long code lines scroll inside their block, never widen the page. */}
        <div className="mt-14 grid min-w-0 grid-cols-1 gap-6">
          <Reveal delay={0.05} className="min-w-0">
            <CodeBlock code={INSTALL_COMMAND} lang="bash" label="install" step="1" />
            <p data-testid="requirements" className="mt-3 text-sm text-cream/70">
              {/* The README sentence: odd segments between backticks are code. */}
              {REQUIREMENTS.split("`").map((part, i) =>
                i % 2 === 1 ? (
                  <code key={i} className="font-mono text-[0.9em] text-cream/90">
                    {part}
                  </code>
                ) : (
                  part
                ),
              )}
            </p>
          </Reveal>

          <div className="grid min-w-0 gap-6 lg:grid-cols-2">
            <Reveal delay={0.1} className="h-full min-w-0">
              <CodeBlock code={ROUTER_SNIPPET} lang="ts" label="router.ts" step="2" fill />
            </Reveal>
            <Reveal delay={0.15} className="h-full min-w-0">
              <CodeBlock code={MCP_SERVER_SNIPPET} lang="ts" label="mcp-server.ts" step="3" fill />
            </Reveal>
          </div>

          <Reveal delay={0.2} className="min-w-0">
            <CodeBlock code={INSPECTOR_COMMAND} lang="bash" label="try it" step="4" />
          </Reveal>

          <Reveal delay={0.25} className="min-w-0">
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-cream/70">
              Any MCP client works — Claude Desktop, Cursor, or the Inspector above. Prefer HTTP?
              The same registry is served by{" "}
              <code className="font-mono text-[0.9em] text-cream/90">createHttpHandler()</code> on
              Hono, Express, Next.js, Bun, or Deno. Prefer agents?{" "}
              <code className="font-mono text-[0.9em] text-cream/90">toAiSdkTools()</code> hands it
              to the Vercel AI SDK.
            </p>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
