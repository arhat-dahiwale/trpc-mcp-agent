"use client";

import { useMemo } from "react";
import { CopyButton } from "./copy-button";

type Lang = "ts" | "bash";

// comment | string | keyword | known APIs | t./z. methods
const TS_TOKEN =
  /(\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(import|from|export|const|await|async|type|return|new)\b|\b(initTRPC|serveStdio|appRouter|McpMeta)\b|\b(t\.router|t\.procedure|z\.object|z\.string)\b/g;

type Token = { text: string; cls: string };

/** Tiny presentational highlighter for the fixed quickstart snippets. */
function tokenizeTs(code: string): Token[] {
  const tokens: Token[] = [];
  let last = 0;
  for (const match of code.matchAll(TS_TOKEN)) {
    const full = match[0];
    const index = match.index ?? 0;
    if (!full) continue;
    if (index > last) tokens.push({ text: code.slice(last, index), cls: "tok-plain" });
    const cls = match[1]
      ? "tok-comment"
      : match[2]
        ? "tok-string"
        : match[3]
          ? "tok-keyword"
          : match[4] || match[5]
            ? "tok-api"
            : "tok-plain";
    tokens.push({ text: full, cls });
    last = index + full.length;
  }
  if (last < code.length) tokens.push({ text: code.slice(last), cls: "tok-plain" });
  return tokens;
}

function BashCode({ code }: { code: string }) {
  return (
    <>
      {/* Commands wrap with a hanging indent instead of scrolling; the copy button keeps the original. */}
      {code.split("\n").map((line, i) => (
        <span key={i} className="block whitespace-pre-wrap break-words pl-[2ch] -indent-[2ch]">
          {/^(?:pnpm|npx)\b/.test(line) ? (
            <>
              <span className="tok-prompt" aria-hidden="true">
                ${" "}
              </span>
              <span className="text-cream/90">{line}</span>
            </>
          ) : (
            <span className="tok-plain">{line}</span>
          )}
        </span>
      ))}
    </>
  );
}

function TsCode({ code }: { code: string }) {
  const tokens = useMemo(() => tokenizeTs(code), [code]);
  return (
    <>
      {tokens.map((token, i) => (
        <span key={i} className={token.cls}>
          {token.text}
        </span>
      ))}
    </>
  );
}

export function CodeBlock({
  code,
  lang,
  label,
  step,
  fill = false,
}: {
  code: string;
  lang: Lang;
  /** File or command name, also what the copy button announces. */
  label: string;
  step?: string;
  /** Stretch to the parent's height (blocks side by side). */
  fill?: boolean;
}) {
  return (
    <figure
      className={`glass-dark flex min-w-0 flex-col overflow-hidden rounded-2xl ${fill ? "h-full" : ""}`}
    >
      <figcaption className="flex items-center justify-between gap-4 border-b border-cream/10 px-5 py-3">
        <span className="flex min-w-0 items-center gap-3 font-mono text-xs">
          {step ? (
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand text-[11px] font-semibold text-cream">
              {step}
            </span>
          ) : null}
          <span className="truncate uppercase tracking-[0.16em] text-cream/75">{label}</span>
        </span>
        <CopyButton text={code} label={label} />
      </figcaption>
      <pre className="flex-1 overflow-x-auto px-5 py-4 font-mono text-[13px] leading-relaxed">
        <code>{lang === "bash" ? <BashCode code={code} /> : <TsCode code={code} />}</code>
      </pre>
    </figure>
  );
}
