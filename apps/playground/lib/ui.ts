/**
 * Small pure helpers behind the playground UI (tested in ui.test.ts):
 * tool chips, task progress, relative times, JSON highlighting, the MCP
 * client snippets and the clipboard.
 */

import type { ToolInfo } from "./api";

export interface Chip {
  label: string;
  tone: "neutral" | "brand" | "solid";
  title: string;
}

/** The chips on a tool card: kind, task support, destructive, read-only. */
export function toolChips(tool: ToolInfo): Chip[] {
  const chips: Chip[] = [
    {
      label: tool.type,
      tone: "neutral",
      title: tool.type === "query" ? "A tRPC query" : "A tRPC mutation",
    },
  ];
  if (tool.task !== null) {
    chips.push({
      label: tool.task === "required" ? "task only" : "task",
      tone: "brand",
      title:
        tool.task === "required"
          ? "Runs only as a durable task"
          : "Can run as a durable task (MCP Tasks extension)",
    });
  }
  if (tool.annotations.readOnlyHint === true) {
    chips.push({ label: "read-only", tone: "neutral", title: "Does not change anything" });
  } else if (tool.annotations.destructiveHint === true) {
    chips.push({ label: "destructive", tone: "solid", title: "May change or delete data" });
  }
  return chips;
}

/** Progress from a status message such as "rendering page 3/8", or null. */
export function progressOf(message: string | null | undefined): number | null {
  const match = /(\d+)\s*\/\s*(\d+)/.exec(message ?? "");
  if (match === null) return null;
  const done = Number(match[1]);
  const total = Number(match[2]);
  if (!(total > 0)) return null;
  return Math.min(1, Math.max(0, done / total));
}

/** "just now", "42 s ago", "3 min ago", "2 h ago", else the date. */
export function timeAgo(iso: string, now: number = Date.now()): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(then).toISOString().slice(0, 10);
}

export type JsonToken = { text: string; kind: "key" | "string" | "number" | "literal" | "punct" };

/** Tokens of pretty-printed JSON, for colouring with the palette. */
export function jsonTokens(value: unknown): JsonToken[] {
  const text = JSON.stringify(value, null, 2) ?? String(value);
  const tokens: JsonToken[] = [];
  const pattern =
    /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) tokens.push({ text: text.slice(last, at), kind: "punct" });
    if (match[1] !== undefined) {
      tokens.push({ text: match[1], kind: match[2] !== undefined ? "key" : "string" });
      if (match[2] !== undefined) tokens.push({ text: match[2], kind: "punct" });
    } else if (match[3] !== undefined) {
      tokens.push({ text: match[3], kind: "number" });
    } else {
      tokens.push({ text: match[0], kind: "literal" });
    }
    last = at + match[0].length;
  }
  if (last < text.length) tokens.push({ text: text.slice(last), kind: "punct" });
  return tokens;
}

/** The MCP endpoint of this deployment and two ready-to-paste client snippets. */
export function mcpSnippets(origin: string, token: string | null) {
  const url = `${origin.replace(/\/+$/, "")}/mcp`;
  const bearer = `Bearer ${token ?? "<session token>"}`;
  return {
    url,
    header: `Authorization: ${bearer}`,
    // Claude Code: `claude mcp add --transport http <name> <url> --header "<header>"`.
    claudeCode: `claude mcp add --transport http trpc-mcp-playground ${url} --header "Authorization: ${bearer}"`,
    // Clients that read an mcpServers file with url and headers (Cursor's mcp.json, for example).
    json: JSON.stringify(
      { mcpServers: { "trpc-mcp-playground": { url, headers: { Authorization: bearer } } } },
      null,
      2,
    ),
  };
}

/** Copy with the async Clipboard API; "failed" when it is missing or refused. */
export async function copyText(
  text: string,
  clipboard: Pick<Clipboard, "writeText"> | undefined = globalThis.navigator?.clipboard,
): Promise<"copied" | "failed"> {
  if (clipboard === undefined) return "failed";
  try {
    await clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}
