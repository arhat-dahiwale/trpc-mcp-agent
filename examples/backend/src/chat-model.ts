/**
 * A scripted "demo model" so the chat works with no API key and no network:
 * it picks one of the tools it was offered from keywords in the last user
 * message, then summarizes the tool result. chat-provider.ts uses a real
 * model instead when ANTHROPIC_API_KEY or OPENAI_API_KEY is set.
 *
 * Implements the LanguageModelV4 shape (verified against @ai-sdk/provider
 * 4.0.35 via ai 7.0.161: specificationVersion "v4", doGenerate/doStream,
 * stream parts stream-start, tool-call, text-start/-delta/-end, finish).
 */

import type { LanguageModel } from "ai";

type Model = Exclude<LanguageModel, string>;
type CallOptions = Parameters<Model["doStream"]>[0];
type Part = { type: string; [key: string]: unknown };

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

function lastMessage(options: CallOptions): { role: string; text: string; toolOutput?: unknown } {
  const message = options.prompt[options.prompt.length - 1];
  if (message === undefined) return { role: "user", text: "" };
  if (message.role === "tool") {
    const part = message.content.find((p) => p.type === "tool-result") as
      { output?: { type?: string; value?: unknown } } | undefined;
    return { role: "tool", text: "", toolOutput: part?.output?.value ?? part?.output };
  }
  const content = message.content;
  const text =
    typeof content === "string"
      ? content
      : (content as Array<{ type: string; text?: string }>)
          .filter((p) => p.type === "text")
          .map((p) => p.text ?? "")
          .join(" ");
  return { role: message.role, text };
}

function pick(text: string, available: Set<string>): { tool: string; input: unknown } | string {
  const lower = text.toLowerCase();
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 8)}01`;
  const want = (tool: string, input: unknown) =>
    available.has(tool) ? { tool, input } : `The ${tool} tool is not available for your role.`;
  if (lower.includes("report"))
    return want("reports_generate", { from: monthStart, to: today, pages: 3 });
  if (/\b(tasks?|todos?)\b/.test(lower)) return want("tasks_list", {});
  const create = /(?:create|add|new) note[:\s]+(.+)/i.exec(text);
  if (create?.[1] !== undefined)
    return want("notes_create", { title: create[1].trim().slice(0, 200) });
  const words = lower.replace(/\b(find|search|notes?|about|for|the|my|me|show)\b/g, " ").trim();
  return want("notes_search", { query: words.split(/\s+/)[0] || "demo" });
}

function textParts(text: string): Part[] {
  return [
    { type: "text-start", id: "t1" },
    { type: "text-delta", id: "t1", delta: text },
    { type: "text-end", id: "t1" },
  ];
}

function respond(options: CallOptions): { parts: Part[]; finish: "stop" | "tool-calls" } {
  const available = new Set((options.tools ?? []).map((t) => t.name));
  const last = lastMessage(options);
  if (last.role === "tool") {
    const summary = JSON.stringify(last.toolOutput).slice(0, 600);
    return { parts: textParts(`Here is what the tool returned: ${summary}`), finish: "stop" };
  }
  const choice = pick(last.text, available);
  if (typeof choice === "string") return { parts: textParts(choice), finish: "stop" };
  return {
    parts: [
      {
        type: "tool-call",
        toolCallId: `call-${globalThis.crypto.randomUUID().slice(0, 8)}`,
        toolName: choice.tool,
        input: JSON.stringify(choice.input),
      },
    ],
    finish: "tool-calls",
  };
}

export const demoModel: Model = {
  specificationVersion: "v4",
  provider: "trpc-mcp-demo",
  modelId: "scripted-tools",
  supportedUrls: {},
  async doGenerate(options) {
    const { parts, finish } = respond(options);
    const content = parts
      .filter((p) => p.type === "tool-call" || p.type === "text-delta")
      .map((p) =>
        p.type === "text-delta" ? { type: "text" as const, text: String(p.delta) } : (p as never),
      );
    return {
      content,
      finishReason: { unified: finish, raw: finish },
      usage,
      warnings: [],
    };
  },
  async doStream(options) {
    const { parts, finish } = respond(options);
    const stream = new ReadableStream<Part>({
      start(controller) {
        controller.enqueue({ type: "stream-start", warnings: [] });
        for (const part of parts) controller.enqueue(part);
        controller.enqueue({
          type: "finish",
          finishReason: { unified: finish, raw: finish },
          usage,
        });
        controller.close();
      },
    });
    return { stream: stream as never };
  },
};
