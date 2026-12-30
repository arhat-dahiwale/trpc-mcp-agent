/**
 * Build-time syntax highlighting with shiki (4.8.3): the JavaScript regex
 * engine (no WASM) and only the grammars the docs use. The theme maps token
 * kinds to CSS variables (`--code-*`), which app/globals.css sets from the
 * shared palette, so the colours live in one place. Nothing here ships to
 * the browser.
 */

import { createHighlighterCore, type HighlighterCore, type ThemeRegistration } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import bash from "shiki/langs/bash.mjs";
import javascript from "shiki/langs/javascript.mjs";
import json from "shiki/langs/json.mjs";
import mermaid from "shiki/langs/mermaid.mjs";
import tsx from "shiki/langs/tsx.mjs";
import typescript from "shiki/langs/typescript.mjs";
import yaml from "shiki/langs/yaml.mjs";
import type { CodeLang, Highlight } from "./markdown";

const color = (name: string) => `var(--code-${name})`;
const THEME_NAME = "trpc-mcp";

/** Same mapping as the landing page's code: keywords red, strings cream, comments dim italic. */
export const CODE_THEME: ThemeRegistration = {
  name: THEME_NAME,
  type: "dark",
  colors: { "editor.foreground": color("plain"), "editor.background": color("bg") },
  tokenColors: [
    {
      scope: ["comment", "punctuation.definition.comment", "string.quoted.docstring"],
      settings: { foreground: color("comment"), fontStyle: "italic" },
    },
    {
      scope: [
        "string",
        "punctuation.definition.string",
        "constant",
        "support.constant",
        "variable.other.enummember",
      ],
      settings: { foreground: color("string") },
    },
    {
      scope: ["meta.template.expression", "punctuation.definition.template-expression"],
      settings: { foreground: color("plain") },
    },
    {
      scope: [
        "keyword",
        "storage",
        "keyword.operator.new",
        "keyword.operator.expression",
        "entity.name.tag",
      ],
      settings: { foreground: color("keyword") },
    },
    {
      scope: ["keyword.operator", "storage.type.function.arrow", "punctuation", "meta.brace"],
      settings: { foreground: color("muted") },
    },
    {
      scope: [
        "entity.name.function",
        "support.function",
        "entity.name.type",
        "entity.name.class",
        "support.type",
        "support.class",
        "entity.other.inherited-class",
        "entity.name.command",
      ],
      settings: { foreground: color("api") },
    },
    {
      // Plain: shell arguments and options, object keys, JSON and YAML keys.
      scope: [
        "string.unquoted.argument",
        "constant.other.option",
        "meta.object-literal.key",
        "support.type.property-name",
        "entity.name.tag.yaml",
        "variable",
      ],
      settings: { foreground: color("plain") },
    },
  ],
};

const SHIKI_LANGS: Record<Exclude<CodeLang, "text">, true> = {
  typescript: true,
  tsx: true,
  javascript: true,
  json: true,
  bash: true,
  yaml: true,
  mermaid: true,
};

let loading: Promise<HighlighterCore> | undefined;

function highlighter(): Promise<HighlighterCore> {
  loading ??= createHighlighterCore({
    themes: [CODE_THEME],
    langs: [typescript, tsx, javascript, json, bash, yaml, mermaid],
    engine: createJavaScriptRegexEngine(),
  });
  return loading;
}

/** A `Highlight` for renderMarkdown; "text" blocks get escaped lines, no colours. */
export async function loadHighlight(): Promise<Highlight> {
  const h = await highlighter();
  return (code, lang) =>
    h.codeToHtml(code, { lang: lang in SHIKI_LANGS ? lang : "text", theme: THEME_NAME });
}
