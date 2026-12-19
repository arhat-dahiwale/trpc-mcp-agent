/**
 * Demo backend integration test: real Postgres + Redis (docker), the whole
 * HTTP surface in-process, and an in-process task worker. Reported as
 * skipped when either service is unreachable.
 */

import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import IORedis from "ioredis";
import { io as ioClient } from "socket.io-client";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";
import { trace } from "@opentelemetry/api";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";

const DATABASE_URL =
  process.env.DATABASE_URL ?? "postgres://trpcmcp:trpcmcp-local-dev@127.0.0.1:5439/trpcmcp";
const REDIS_URL = process.env.REDIS_URL ?? "redis://127.0.0.1:6399";

async function servicesUp(): Promise<boolean> {
  const client = new pg.Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 1000 });
  const redis = new IORedis(REDIS_URL, {
    lazyConnect: true,
    connectTimeout: 500,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
  });
  redis.on("error", () => undefined);
  try {
    await client.connect();
    await redis.connect();
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
    redis.disconnect();
  }
}

const up = await servicesUp();
let base = "";
let shutdown: (() => Promise<void>) | undefined;

interface Session {
  cookie: string;
  token: string;
}
const sessions = new Map<string, Session>();

async function signIn(role: string): Promise<Session> {
  const cached = sessions.get(role);
  if (cached !== undefined) return cached;
  const res = await fetch(`${base}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:3000" },
    body: JSON.stringify({ email: `${role}@demo.test`, password: "demo-password-1" }),
  });
  expect(res.status).toBe(200);
  const cookie = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const token = res.headers.get("set-auth-token") ?? "";
  const session = { cookie, token };
  sessions.set(role, session);
  return session;
}

async function api(role: string, path: string, init: RequestInit = {}) {
  const { cookie } = await signIn(role);
  return fetch(`${base}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3000",
      cookie,
      ...(init.headers ?? {}),
    },
  });
}

// Registered before the backend modules are imported (dynamically, below):
// @trpc-mcp/otel resolves its own @opentelemetry/api copy, which only sees a
// provider that is already registered when it asks for a tracer.
const spans = new InMemorySpanExporter();

beforeAll(async () => {
  if (!up) return;
  trace.setGlobalTracerProvider(
    new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter: spans })] }),
  );
  const { runMigrations } = await import("../src/migrate.js");
  const { seed } = await import("../src/seed.js");
  await runMigrations();
  await seed();
  const { createBackend } = await import("../src/server.js");
  const { createTaskRunner } = await import("@trpc-mcp/core");
  const { contextFromPrincipal } = await import("../src/context.js");
  const infra = await import("../src/infra.js");
  const backend = createBackend();
  await new Promise<void>((r) => backend.server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(backend.server.address() as AddressInfo).port}`;
  await infra.taskExecutor.start(
    createTaskRunner({
      store: infra.taskStore,
      registry: infra.registry,
      createTaskContext: contextFromPrincipal,
      leaseMs: 5000,
    }),
  );
  shutdown = async () => {
    await backend.close();
    await infra.taskExecutor.stop();
    // SCAN, not KEYS: KEYS blocks Redis while it walks every key.
    for (const match of [
      `${process.env.TASKS_PREFIX}*`,
      `bull:${(process.env.TASKS_PREFIX ?? "").replace(/[^A-Za-z0-9_-]/g, "_")}*`,
    ]) {
      for await (const keys of infra.redis.scanStream({ match, count: 500 })) {
        if ((keys as string[]).length > 0) await infra.redis.unlink(...(keys as string[]));
      }
    }
    infra.redis.disconnect();
    const { pool } = await import("../src/db/client.js");
    await pool.end();
  };
});

afterAll(async () => {
  await shutdown?.();
});

const EXPECTED: Record<string, string[]> = {
  owner: [
    "notes_create",
    "notes_delete",
    "notes_search",
    "reports_generate",
    "tasks_list",
    "tasks_update",
  ],
  admin: [
    "notes_create",
    "notes_delete",
    "notes_search",
    "reports_generate",
    "tasks_list",
    "tasks_update",
  ],
  member: ["notes_create", "notes_search", "tasks_list", "tasks_update"],
  viewer: ["notes_search", "tasks_list"],
};

describe.skipIf(!up)("demo backend", () => {
  it("health is ok", async () => {
    expect(await (await fetch(`${base}/health`)).json()).toEqual({ ok: true });
  });

  it.each(Object.entries(EXPECTED))(
    "%s sees exactly the tools in the DATA.md matrix",
    async (role, tools) => {
      const res = await api(role, "/api/tools");
      const body = (await res.json()) as { tools: Array<{ name: string; task: string | null }> };
      expect(body.tools.map((t) => t.name).sort()).toEqual(tools);
      if (tools.includes("reports_generate")) {
        expect(body.tools.find((t) => t.name === "reports_generate")?.task).toBe("optional");
      }
    },
  );

  it("anonymous callers see no tools", async () => {
    const res = await fetch(`${base}/api/tools`);
    expect(((await res.json()) as { tools: unknown[] }).tools).toEqual([]);
  });

  it("enforces roles on call, logs every call, and never stores tool I/O by default", async () => {
    const denied = await api("viewer", "/api/tools/notes_create/call", {
      method: "POST",
      body: JSON.stringify({ input: { title: "viewer note" } }),
    });
    expect(await denied.json()).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });

    const created = (await (
      await api("member", "/api/tools/notes_create/call", {
        method: "POST",
        body: JSON.stringify({ input: { title: "Integration zebra note" } }),
      })
    ).json()) as { ok: boolean; data: { id: string } };
    expect(created.ok).toBe(true);

    const found = (await (
      await api("viewer", "/api/tools/notes_search/call", {
        method: "POST",
        body: JSON.stringify({ input: { query: "zebra" } }),
      })
    ).json()) as { data: Array<{ title: string }> };
    expect(found.data.map((n) => n.title)).toContain("Integration zebra note");

    const log = (await (await api("owner", "/api/tool-calls")).json()) as {
      items: Array<{ toolName: string; status: string }>;
    };
    expect(log.items.some((i) => i.toolName === "notes_create" && i.status === "denied")).toBe(
      true,
    );
    expect(log.items.some((i) => i.toolName === "notes_create" && i.status === "ok")).toBe(true);
    const db = new pg.Client({ connectionString: DATABASE_URL });
    await db.connect();
    const { rows } = await db.query(
      `select count(*)::int as n from tool_calls where input is not null or output is not null`,
    );
    await db.end();
    expect(rows[0].n).toBe(0);
  });

  it("serves stats for the charts", async () => {
    const latency = (await (await api("owner", "/api/stats/latency")).json()) as {
      tools: Array<{ tool: string; calls: number }>;
    };
    expect(latency.tools.length).toBeGreaterThan(0);
    const usage = (await (await api("owner", "/api/stats/usage")).json()) as {
      buckets: Array<{ calls: number }>;
    };
    expect(usage.buckets.length).toBeGreaterThan(0);
  });

  it("MCP over HTTP with a bearer token: role-filtered tools and a durable task", async () => {
    for (const [role, tools] of [
      ["admin", EXPECTED.admin],
      ["viewer", EXPECTED.viewer],
    ] as const) {
      const { token } = await signIn(role);
      expect(token).not.toBe("");
      const tasks = new TasksClientExtension();
      const client = new Client(
        { name: "backend-test", version: "0" },
        { versionNegotiation: { mode: { pin: "2026-07-28" } }, extensions: [tasks] },
      );
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
          requestInit: { headers: { authorization: `Bearer ${token}` } },
        }),
      );
      try {
        expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual(tools);
        const search = await client.callTool({
          name: "notes_search",
          arguments: { query: "pricing" },
        });
        expect(search.isError).toBeUndefined();
        if (role === "admin") {
          const outcome = await tasks.callTool({
            name: "reports_generate",
            arguments: { from: "2026-01-01", to: "2026-01-31", pages: 2 },
          });
          expect(outcome.kind).toBe("task");
          if (outcome.kind !== "task") return;
          const done = await tasks.waitFor(outcome.task.taskId, { pollIntervalMs: 100 });
          expect(done.status).toBe("completed");
          expect(JSON.stringify(done)).toContain("files.example.test/reports/");
        }
      } finally {
        await client.close();
      }
    }
  });

  it("playground durable task with Socket.IO progress", async () => {
    const res = await api("admin", "/api/tasks", {
      method: "POST",
      body: JSON.stringify({
        tool: "reports_generate",
        input: { from: "2026-02-01", to: "2026-02-28", pages: 3 },
      }),
    });
    expect(res.status).toBe(202);
    const task = (await res.json()) as { taskId: string };
    const { cookie } = await signIn("admin");
    const socket = ioClient(base, {
      path: "/socket.io",
      extraHeaders: { cookie },
      transports: ["websocket"],
    });
    try {
      const events: string[] = [];
      const done = await new Promise<{ result: { ok: boolean } }>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`no job:done; saw ${events.join(",")}`)),
          20_000,
        );
        socket.on("connect", () => socket.emit("job:subscribe", { jobId: task.taskId }));
        socket.on("job:progress", (e: { status: string; message: string | null }) =>
          events.push(e.message ?? e.status),
        );
        socket.on("job:done", (e: { result: { ok: boolean } }) => {
          clearTimeout(timer);
          resolve(e);
        });
        socket.on("job:failed", (e: unknown) => reject(new Error(JSON.stringify(e))));
      });
      expect(done.result.ok).toBe(true);
      expect(events.length).toBeGreaterThan(0);
    } finally {
      socket.disconnect();
    }
    // Another user cannot read it; the viewer cannot start one.
    expect((await api("member", `/api/tasks/${task.taskId}`)).status).toBe(404);
    const viewer = await api("viewer", "/api/tasks", {
      method: "POST",
      body: JSON.stringify({
        tool: "reports_generate",
        input: { from: "2026-02-01", to: "2026-02-28" },
      }),
    });
    expect(viewer.status).toBe(404);
  });

  it("chat streams a tool call through toAiSdkTools", async () => {
    const res = await api("member", "/api/chat", {
      method: "POST",
      body: JSON.stringify({
        messages: [
          { id: "m1", role: "user", parts: [{ type: "text", text: "find notes about pricing" }] },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("notes_search");
    expect(text).toContain("Pricing notes");
    // The viewer asking for a report gets told it is not available.
    const viewer = await (
      await api("viewer", "/api/chat", {
        method: "POST",
        body: JSON.stringify({
          messages: [
            { id: "m2", role: "user", parts: [{ type: "text", text: "generate a report" }] },
          ],
        }),
      })
    ).text();
    expect(viewer).toContain("not available for your role");
  });
});

describe.skipIf(!up)("demo backend tracing", () => {
  it("traces MCP, chat, playground and task-worker calls through the shared registry", () => {
    const calls = spans.getFinishedSpans().filter((s) => s.name === "trpc-mcp.tool.call");
    const tools = (transport: string) =>
      calls
        .filter((s) => s.attributes["trpc_mcp.transport"] === transport)
        .map((s) => s.attributes["trpc_mcp.tool.name"]);
    // MCP over HTTP (the notes_search call in the MCP test).
    expect(tools("http")).toContain("notes_search");
    // AI SDK chat (the scripted model calls notes_search).
    expect(tools("ai-sdk")).toContain("notes_search");
    expect(tools("playground")).toContain("notes_create");
    // The in-process worker running reports_generate tasks.
    expect(tools("task")).toContain("reports_generate");
    // Tool I/O is not recorded by default.
    expect(calls.every((s) => s.attributes["trpc_mcp.io.input"] === undefined)).toBe(true);
  });
});
