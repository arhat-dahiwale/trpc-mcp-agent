/**
 * Wires the HTTP app, Socket.IO and the task reconciler onto one server.
 */

import { createServer, type Server } from "node:http";
import { startTaskReconciler, type TaskReconciler } from "@trpc-mcp/core";
import { createApp, type AppEvents } from "./app.js";
import { taskExecutor, taskStore } from "./infra.js";
import { attachSocket } from "./socket.js";

export interface Backend {
  server: Server;
  reconciler: TaskReconciler;
  close(): Promise<void>;
}

export function createBackend(): Backend {
  // Socket.IO is attached after the app exists; events are forwarded late.
  const forward: { events?: AppEvents } = {};
  const app = createApp({ toolCall: (org, row) => forward.events?.toolCall(org, row) });
  const server = createServer(app);
  const { io, events } = attachSocket(server);
  forward.events = events;
  const reconciler = startTaskReconciler({
    store: taskStore,
    executor: taskExecutor,
    unclaimedAfterMs: 15_000,
    intervalMs: 5_000,
  });
  return {
    server,
    reconciler,
    async close() {
      reconciler.stop();
      await io.close();
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}
