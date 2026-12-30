import { describe, expect, it, vi } from "vitest";
import type { ToolInfo } from "./api";
import { copyText, jsonTokens, mcpSnippets, progressOf, timeAgo, toolChips } from "./ui";

const tool = (over: Partial<ToolInfo>): ToolInfo => ({
  name: "x",
  description: "",
  type: "query",
  inputSchema: {},
  annotations: {},
  task: null,
  ...over,
});

describe("tool chips", () => {
  it("label a durable, destructive mutation", () => {
    const chips = toolChips(
      tool({
        name: "reports_generate",
        type: "mutation",
        task: "optional",
        annotations: { readOnlyHint: false, destructiveHint: true },
      }),
    );
    expect(chips.map((c) => c.label)).toEqual(["mutation", "task", "destructive"]);
  });

  it("label a read-only query, and never call it destructive", () => {
    const chips = toolChips(
      tool({ annotations: { readOnlyHint: true, destructiveHint: true, idempotentHint: true } }),
    );
    expect(chips.map((c) => c.label)).toEqual(["query", "read-only"]);
    expect(toolChips(tool({ task: "required" })).map((c) => c.label)).toContain("task only");
  });
});

describe("task progress", () => {
  it("reads the page count from the status message", () => {
    expect(progressOf("rendering page 3/8")).toBe(0.375);
    expect(progressOf("rendering page 8 / 8")).toBe(1);
    expect(progressOf("queued")).toBeNull();
    expect(progressOf(null)).toBeNull();
    expect(progressOf("0/0")).toBeNull();
  });
});

describe("relative time", () => {
  const now = Date.parse("2026-12-30T12:00:00Z");
  it("rounds to a readable unit", () => {
    expect(timeAgo("2026-12-30T11:59:58Z", now)).toBe("just now");
    expect(timeAgo("2026-12-30T11:59:18Z", now)).toBe("42 s ago");
    expect(timeAgo("2026-12-30T11:57:00Z", now)).toBe("3 min ago");
    expect(timeAgo("2026-12-30T10:00:00Z", now)).toBe("2 h ago");
    expect(timeAgo("2026-12-20T10:00:00Z", now)).toBe("2026-12-20");
    expect(timeAgo("not a date", now)).toBe("");
  });
});

describe("JSON highlighting", () => {
  it("keeps the text and tags keys, strings, numbers and literals", () => {
    const value = { url: "https://files.example.test/r.csv", pages: 8, ok: true, none: null };
    const tokens = jsonTokens(value);
    expect(tokens.map((t) => t.text).join("")).toBe(JSON.stringify(value, null, 2));
    const kinds = (kind: string) => tokens.filter((t) => t.kind === kind).map((t) => t.text);
    expect(kinds("key")).toEqual(['"url"', '"pages"', '"ok"', '"none"']);
    expect(kinds("string")).toEqual(['"https://files.example.test/r.csv"']);
    expect(kinds("number")).toEqual(["8"]);
    expect(kinds("literal")).toEqual(["true", "null"]);
  });
});

describe("MCP client snippets", () => {
  it("point at /mcp on this origin with the session token", () => {
    const s = mcpSnippets("http://localhost:3000/", "tok123");
    expect(s.url).toBe("http://localhost:3000/mcp");
    expect(s.header).toBe("Authorization: Bearer tok123");
    expect(s.claudeCode).toBe(
      'claude mcp add --transport http trpc-mcp-playground http://localhost:3000/mcp --header "Authorization: Bearer tok123"',
    );
    expect(JSON.parse(s.json)).toEqual({
      mcpServers: {
        "trpc-mcp-playground": {
          url: "http://localhost:3000/mcp",
          headers: { Authorization: "Bearer tok123" },
        },
      },
    });
  });

  it("use a visible placeholder without a token", () => {
    expect(mcpSnippets("https://demo.example", null).header).toBe(
      "Authorization: Bearer <session token>",
    );
  });
});

describe("copy buttons", () => {
  it("copy the exact text, or report a failure", async () => {
    const writeText = vi.fn(async () => undefined);
    await expect(copyText("a\nb", { writeText })).resolves.toBe("copied");
    expect(writeText).toHaveBeenCalledWith("a\nb");
    await expect(
      copyText("x", {
        writeText: async () => {
          throw new Error("denied");
        },
      }),
    ).resolves.toBe("failed");
    await expect(copyText("x", undefined)).resolves.toBe("failed");
  });
});
