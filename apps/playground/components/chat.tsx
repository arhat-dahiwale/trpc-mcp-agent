"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from "ai";
import { useEffect, useRef, useState } from "react";
import { EmptyState, JsonView } from "./common";
import { Icon, Spinner } from "./icons";
import { useToast } from "./toast";

const EXAMPLES = [
  "Find notes about pricing",
  "List my tasks",
  "Generate a report",
  "Create note: Q3 planning",
] as const;

type ToolPart = Extract<UIMessage["parts"][number], { toolCallId: string }>;

function ToolCallCard({ part }: { part: ToolPart }) {
  const name = getToolName(part);
  const failed = part.state === "output-error" || part.state === "output-denied";
  const done = part.state === "output-available";
  const output = part.state === "output-available" ? part.output : undefined;
  return (
    <div
      className="w-full min-w-0 overflow-hidden rounded-2xl border border-ink/10 bg-cream"
      data-testid="chat-tool"
    >
      <div className="flex items-center gap-2 border-b border-ink/10 px-3 py-2">
        <span className="grid h-6 w-6 place-items-center rounded-lg bg-ink text-cream">
          <Icon name="tools" className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 truncate font-mono text-xs font-semibold">{name}</span>
        <span
          className={`ui-chip ml-auto ${failed ? "ui-chip-solid-brand" : done ? "ui-chip-solid" : "ui-chip-brand"}`}
        >
          {done || failed ? null : <Spinner className="h-3 w-3" />}
          {failed ? "error" : done ? "done" : "running"}
        </span>
      </div>
      <div className="space-y-2 p-3">
        {part.input !== undefined ? (
          <details className="group">
            <summary className="cursor-pointer select-none text-xs font-medium text-ink/70">
              Input
            </summary>
            <div className="mt-2">
              <JsonView value={part.input} label={`${name} input`} maxHeight="max-h-40" />
            </div>
          </details>
        ) : null}
        {done ? (
          <details className="group" open>
            <summary className="cursor-pointer select-none text-xs font-medium text-ink/70">
              Result
            </summary>
            <div className="mt-2">
              <JsonView value={output} label={`${name} result`} maxHeight="max-h-48" />
            </div>
          </details>
        ) : null}
        {part.state === "output-error" ? (
          <p className="text-xs text-brand-deep">{part.errorText}</p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Chat panel: `useChat` against /api/chat, where the backend runs
 * `streamText` with `toAiSdkTools` for the signed-in user's role.
 */
export function Chat() {
  const [transport] = useState(
    () => new DefaultChatTransport({ api: "/api/chat", credentials: "same-origin" }),
  );
  const { messages, sendMessage, status, error, regenerate, clearError } = useChat({
    transport,
  });
  const [text, setText] = useState("");
  const busy = status === "submitted" || status === "streaming";
  const list = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const toast = useToast();

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  useEffect(() => {
    if (error) toast.error("The chat request failed", error.message);
  }, [error, toast]);

  const send = (value: string) => {
    const message = value.trim();
    if (message === "" || busy) return;
    void sendMessage({ text: message });
    setText("");
    inputRef.current?.focus();
  };

  const lastIsUser = messages.at(-1)?.role === "user";

  return (
    <section
      className="ui-card flex h-[min(72vh,44rem)] min-h-[26rem] flex-col overflow-hidden"
      aria-label="Chat"
    >
      <header className="flex items-center justify-between gap-3 border-b border-ink/10 px-5 py-3">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold">Chat</h2>
          <p className="truncate text-xs text-ink/70">
            The assistant can call only the tools your role sees.
          </p>
        </div>
        {busy ? (
          <span className="flex items-center gap-2 text-xs text-ink/70" role="status">
            <Spinner className="h-3.5 w-3.5 text-brand" />
            {status === "submitted" ? "Thinking…" : "Answering…"}
          </span>
        ) : null}
      </header>

      <div
        ref={list}
        className="flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-5"
        data-testid="chat-messages"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <EmptyState icon="chat" title="Ask the demo assistant">
            <p>It calls the playground&rsquo;s tools through toAiSdkTools. Try one of these:</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  className="ui-btn ui-btn-ghost min-h-9 rounded-full px-3.5 text-xs"
                  onClick={() => send(example)}
                >
                  {example}
                </button>
              ))}
            </div>
          </EmptyState>
        ) : null}

        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex min-w-0 flex-col gap-2 ${m.role === "user" ? "items-end" : "items-start"}`}
          >
            <span className="px-1 text-[11px] font-medium uppercase tracking-[0.12em] text-ink/60">
              {m.role === "user" ? "You" : "Assistant"}
            </span>
            {m.parts.map((part, i) => {
              if (part.type === "text") {
                if (part.text === "") return null;
                return (
                  <p
                    key={i}
                    className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                      m.role === "user"
                        ? "rounded-br-md bg-ink text-cream"
                        : "rounded-bl-md border border-ink/10 bg-cream-deep text-ink"
                    }`}
                  >
                    {part.text}
                  </p>
                );
              }
              if (isToolUIPart(part)) {
                return (
                  <div key={i} className="w-full max-w-[85%]">
                    <ToolCallCard part={part} />
                  </div>
                );
              }
              return null;
            })}
          </div>
        ))}

        {busy && lastIsUser ? (
          <div className="flex items-center gap-1.5 px-1" aria-label="The assistant is typing">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="h-2 w-2 rounded-full bg-ink/50 motion-safe:animate-pulse-dot"
                style={{ animationDelay: `${i * 160}ms` }}
              />
            ))}
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-2xl border border-brand/40 bg-cream px-4 py-3 text-sm"
          >
            <Icon name="alert" className="h-4 w-4 text-brand" />
            <span className="min-w-0 flex-1">The last answer failed: {error.message}</span>
            <button
              type="button"
              className="ui-btn ui-btn-ghost min-h-8 px-3 text-xs"
              onClick={() => {
                clearError();
                void regenerate();
              }}
            >
              <Icon name="refresh" className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        ) : null}
      </div>

      <form
        className="flex gap-2 border-t border-ink/10 bg-cream-deep/70 p-3 backdrop-blur"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <label htmlFor="chat-input" className="sr-only">
          Message
        </label>
        <input
          id="chat-input"
          ref={inputRef}
          className="ui-input"
          data-testid="chat-input"
          value={text}
          autoComplete="off"
          onChange={(e) => setText(e.target.value)}
          placeholder="Ask about notes, tasks or reports…"
        />
        <button
          className="ui-btn ui-btn-primary"
          type="submit"
          data-testid="chat-send"
          disabled={busy}
          aria-label="Send"
        >
          {busy ? <Spinner /> : <Icon name="send" />}
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </section>
  );
}
