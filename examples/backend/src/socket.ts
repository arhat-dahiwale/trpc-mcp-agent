/**
 * Socket.IO (API.md Part 2): live tool-call log per organization and
 * durable-task progress. The Redis adapter fans events out across backend
 * instances.
 *
 * Verified against socket.io 4.8.4 and @socket.io/redis-adapter 8.3.0 types:
 * `new Server(httpServer, { path, cors })`, `io.use((socket, next) => ...)`,
 * `createAdapter(pubClient, subClient)`.
 */

import type { Server as HttpServer } from "node:http";
import { createAdapter } from "@socket.io/redis-adapter";
import { principalKey } from "@trpc-mcp/core";
import { fromNodeHeaders } from "better-auth/node";
import { Server } from "socket.io";
import type { AppEvents } from "./app.js";
import { contextFromHeaders, taskPrincipal, type AppContext } from "./context.js";
import { env } from "./env.js";
import { redis, taskStore } from "./infra.js";

const WATCH_INTERVAL_MS = 300;

export function attachSocket(httpServer: HttpServer): { io: Server; events: AppEvents } {
  const io = new Server(httpServer, {
    path: "/socket.io",
    cors: { origin: env.publicUrl, credentials: true },
  });
  const pub = redis.duplicate();
  const sub = redis.duplicate();
  pub.on("error", () => undefined);
  sub.on("error", () => undefined);
  io.adapter(createAdapter(pub, sub));

  io.use((socket, next) => {
    contextFromHeaders(fromNodeHeaders(socket.request.headers))
      .then((ctx) => {
        if (ctx.organizationId === null) return next(new Error("unauthorized"));
        socket.data.ctx = ctx;
        next();
      })
      .catch(() => next(new Error("unauthorized")));
  });

  io.on("connection", (socket) => {
    const ctx = socket.data.ctx as AppContext;
    void socket.join(`org:${ctx.organizationId}`);
    const watchers = new Map<string, ReturnType<typeof setInterval>>();

    socket.on("job:subscribe", (payload: unknown) => {
      const jobId = (payload as { jobId?: unknown } | null)?.jobId;
      const principal = taskPrincipal(ctx);
      if (typeof jobId !== "string" || principal === undefined || watchers.has(jobId)) return;
      const owner = principalKey(principal);
      let last = "";
      const tick = async (): Promise<void> => {
        const task = await taskStore.get(jobId, owner);
        if (task === undefined) {
          socket.emit("job:failed", { jobId, error: "Task not found." });
          stop();
          return;
        }
        const key = `${task.status}|${task.statusMessage ?? ""}`;
        if (key !== last) {
          last = key;
          socket.emit("job:progress", {
            jobId,
            status: task.status,
            message: task.statusMessage ?? null,
          });
        }
        if (task.status === "completed") {
          socket.emit("job:done", { jobId, result: task.result });
          stop();
        } else if (task.status === "failed" || task.status === "cancelled") {
          socket.emit("job:failed", {
            jobId,
            status: task.status,
            error: task.failure?.message ?? task.status,
          });
          stop();
        }
      };
      const timer = setInterval(() => void tick().catch(() => undefined), WATCH_INTERVAL_MS);
      const stop = (): void => {
        clearInterval(timer);
        watchers.delete(jobId);
      };
      watchers.set(jobId, timer);
      void tick().catch(() => undefined);
    });

    socket.on("disconnect", () => {
      for (const timer of watchers.values()) clearInterval(timer);
      watchers.clear();
    });
  });

  return {
    io,
    events: {
      toolCall(organizationId, row) {
        io.to(`org:${organizationId}`).emit("toolcall:new", row);
      },
    },
  };
}
