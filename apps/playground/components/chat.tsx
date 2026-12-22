"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useState } from "react";

/**
 * Chat panel: `useChat` against /api/chat, where the backend runs
 * `streamText` with `toAiSdkTools` for the signed-in user's role.
 */
export function Chat() {
  const { messages, sendMessage, status } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat", credentials: "same-origin" }),
  });
  const [text, setText] = useState("");
  const busy = status === "submitted" || status === "streaming";

  return (
    <div className="card flex h-[420px] flex-col">
      <div className="flex-1 space-y-2 overflow-auto text-sm" data-testid="chat-messages">
        {messages.map((m) => (
          <div key={m.id} className={m.role === "user" ? "text-right" : ""}>
            {m.parts.map((part, i) => {
              if (part.type === "text") {
                return (
                  <p
                    key={i}
                    className={`inline-block rounded-lg px-3 py-1.5 ${m.role === "user" ? "bg-black text-white" : "bg-black/5"}`}
                  >
                    {part.text}
                  </p>
                );
              }
              if (part.type.startsWith("tool-")) {
                const tool = part as { type: string; state?: string };
                return (
                  <p key={i} className="font-mono text-xs text-black/50" data-testid="chat-tool">
                    {tool.type.slice(5)} · {tool.state ?? ""}
                  </p>
                );
              }
              return null;
            })}
          </div>
        ))}
        {messages.length === 0 ? (
          <p className="text-black/50">
            Try “find notes about pricing”, “list tasks” or “generate a report”.
          </p>
        ) : null}
      </div>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() === "" || busy) return;
          void sendMessage({ text });
          setText("");
        }}
      >
        <input
          className="input"
          data-testid="chat-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ask the demo assistant…"
        />
        <button className="btn" type="submit" data-testid="chat-send" disabled={busy}>
          Send
        </button>
      </form>
    </div>
  );
}
