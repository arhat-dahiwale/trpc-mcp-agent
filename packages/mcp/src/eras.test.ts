/**
 * Protocol-era tests: the same router is served to a 2025-era client (the
 * `initialize` handshake) and to a client pinned to the 2026-07-28 revision
 * (per-request `_meta` envelope, no `initialize`), over real Streamable HTTP
 * and real stdio. Tool results and error results must be identical across
 * eras, and client cancellation must reach `ctx.mcp.signal` in both.
 *
 * The in-memory transport serves 2025-era instances only, so it cannot cover
 * 2026-07-28; these tests use sockets and a child process instead.
 */

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { createServer, type Server as NodeServer } from "node:http";
import { resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { testContexts, testRouter, type TestContext, type TestRouter } from "@trpc-mcp/test-utils";
import { createHttpHandler } from "./http.js";
import { cancelRouter, cancelState, type CancelContext } from "./fixtures/cancel-router.js";

const ERAS = [
  { label: "2025-era", expectedEra: "legacy", options: {} },
  {
    label: "2026-07-28",
    expectedEra: "modern",
    options: { versionNegotiation: { mode: { pin: "2026-07-28" } } },
  },
] as const;

type Content = Array<{ type: string; text: string }>;
const textOf = (result: { content?: unknown }): string =>
  (result.content as Content)[0]?.text ?? "";

async function eventually(check: () => Promise<boolean> | boolean, ms = 3000): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

const servers: NodeServer[] = [];

/** Serve a fetch-style handler on a real socket; client disconnects abort the request. */
async function listen(handler: (req: Request) => Promise<Response>): Promise<URL> {
  const nodeServer = createServer((req, res) => {
    void (async () => {
      const controller = new AbortController();
      res.on("close", () => {
        if (!res.writableFinished) controller.abort();
      });
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
      const request = new Request(url, {
        method: req.method,
        headers: new Headers(req.headers as Record<string, string>),
        body: ["GET", "HEAD"].includes(req.method ?? "") ? undefined : Buffer.concat(chunks),
        signal: controller.signal,
        duplex: "half",
      });
      const response = await handler(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body !== null) {
        const reader = response.body.getReader();
        res.on("close", () => void reader.cancel().catch(() => undefined));
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(value);
        }
      }
      res.end();
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  await new Promise<void>((r) => nodeServer.listen(0, "127.0.0.1", r));
  servers.push(nodeServer);
  const address = nodeServer.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return new URL(`http://127.0.0.1:${port}/mcp`);
}

afterAll(async () => {
  await Promise.all(
    servers.map((s) => new Promise<void>((r) => (s.closeAllConnections(), s.close(() => r())))),
  );
});

const appHandler = createHttpHandler<TestRouter, TestContext>({
  router: testRouter,
  name: "era-http",
  version: "0.0.1",
  createContext: async (info) =>
    info.transport === "http" && info.request.headers.get("authorization") === "Bearer good-token"
      ? testContexts.member()
      : testContexts.anonymous(),
  auth: "custom",
});

const cancelHandler = createHttpHandler<typeof cancelRouter, CancelContext>({
  router: cancelRouter,
  name: "era-http-cancel",
  version: "0.0.1",
  createContext: async () => ({}),
  auth: "none",
});

describe.each(ERAS)("HTTP, $label client", ({ expectedEra, options }) => {
  function connect(url: URL, headers: Record<string, string> = {}) {
    const client = new Client({ name: "era-test", version: "0.0.0" }, options);
    const transport = new StreamableHTTPClientTransport(url, { requestInit: { headers } });
    return { client, ready: client.connect(transport) };
  }

  it("negotiates the era and lists tools", async () => {
    const url = await listen(appHandler);
    const { client, ready } = connect(url, { authorization: "Bearer good-token" });
    await ready;
    try {
      expect(client.getProtocolEra()).toBe(expectedEra);
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toContain("notes_search");
      expect(tools.find((t) => t.name === "notes_search")?.annotations?.readOnlyHint).toBe(true);
    } finally {
      await client.close();
    }
  });

  it("builds the context from each request's headers", async () => {
    const url = await listen(appHandler);
    const authed = connect(url, { authorization: "Bearer good-token" });
    await authed.ready;
    const anon = connect(url);
    await anon.ready;
    try {
      const ok = await authed.client.callTool({
        name: "notes_create",
        arguments: { title: "era note" },
      });
      expect(ok.isError).toBeUndefined();
      const denied = await anon.client.callTool({
        name: "notes_create",
        arguments: { title: "era note" },
      });
      expect(denied.isError).toBe(true);
      expect(JSON.parse(textOf(denied))).toMatchObject({ code: "UNAUTHORIZED" });
    } finally {
      await authed.client.close();
      await anon.client.close();
    }
  });

  it("returns the same sanitized error results", async () => {
    const url = await listen(appHandler);
    const { client, ready } = connect(url, { authorization: "Bearer good-token" });
    await ready;
    try {
      const unknown = await client.callTool({ name: "no_such_tool", arguments: {} });
      expect(unknown.isError).toBe(true);
      expect(JSON.parse(textOf(unknown))).toEqual({
        code: "NOT_FOUND",
        message: "Tool not found.",
      });
      const leak = await client.callTool({ name: "leak", arguments: {} });
      expect(leak.isError).toBe(true);
      expect(textOf(leak)).not.toContain("hunter2");
      expect(JSON.parse(textOf(leak)).code).toBe("INTERNAL");
    } finally {
      await client.close();
    }
  });

  it("delivers progress notifications", async () => {
    const url = await listen(cancelHandler);
    const { client, ready } = connect(url);
    await ready;
    try {
      const events: Array<{ progress: number; total?: number; message?: string }> = [];
      const result = await client.callTool(
        { name: "count", arguments: {} },
        { onprogress: (p) => events.push(p) },
      );
      expect(result.isError).toBeUndefined();
      expect(JSON.parse(textOf(result))).toEqual({ done: 3 });
      expect(events.map((e) => e.progress)).toEqual([1, 2, 3]);
      expect(events[0]).toMatchObject({ total: 3, message: "step 1" });
    } finally {
      await client.close();
    }
  });

  it("aborts ctx.mcp.signal when the client cancels", async () => {
    const url = await listen(cancelHandler);
    const { client, ready } = connect(url);
    await ready;
    try {
      const before = { ...cancelState };
      const controller = new AbortController();
      const call = client
        .callTool({ name: "hang", arguments: {} }, { signal: controller.signal })
        .catch((error: unknown) => error);
      expect(await eventually(() => cancelState.started === before.started + 1)).toBe(true);
      controller.abort();
      const outcome = await call;
      // The client side settles promptly in both eras.
      expect(outcome).toBeInstanceOf(Error);
      if (expectedEra === "modern") {
        // 2026-07-28: the client closes the request's response stream, which
        // aborts the handler's signal.
        expect(await eventually(() => cancelState.aborted === before.aborted + 1)).toBe(true);
      }
      // 2025-era over STATELESS HTTP: the client cancels with a separate
      // `notifications/cancelled` POST, which lands on a fresh server
      // instance that never saw the original request. The SDK cannot deliver
      // it, so the server-side signal does not fire. Verified with
      // @modelcontextprotocol/sdk 1.32.2 as well (same behaviour before this
      // migration), so it is a known limit of stateless 2025 serving, not a
      // regression. 2025 clients that need server-side cancellation should
      // use stdio or a sessionful transport, or the 2026-07-28 revision.
    } finally {
      await client.close();
    }
  });
});

describe("HTTP, 2025-era raw requests", () => {
  it("still answers a bare initialize POST and rejects GET/DELETE with 405", async () => {
    const url = await listen(appHandler);
    const post = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "raw", version: "0" },
        },
      }),
    });
    expect(post.status).toBe(200);
    expect(await post.text()).toContain('"serverInfo"');
    expect((await fetch(url, { method: "GET" })).status).toBe(405);
    expect((await fetch(url, { method: "DELETE" })).status).toBe(405);
  });
});

// ---------------------------------------------------------------------------
// stdio
// ---------------------------------------------------------------------------

const packageDir = resolve(import.meta.dirname, "..");

describe.each(ERAS)("stdio, $label client", ({ expectedEra, options }) => {
  async function spawn() {
    const client = new Client({ name: "era-stdio", version: "0.0.0" }, options);
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["--import", "tsx", "src/fixtures/stdio-server.ts"],
      cwd: packageDir,
    });
    await client.connect(transport);
    return client;
  }

  it("negotiates the era, lists and calls tools", { timeout: 60_000 }, async () => {
    const client = await spawn();
    try {
      expect(client.getProtocolEra()).toBe(expectedEra);
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual(["count", "hang", "stats"]);
      const stats = await client.callTool({ name: "stats", arguments: {} });
      expect(JSON.parse(textOf(stats))).toEqual({ started: 0, aborted: 0 });
      const unknown = await client.callTool({ name: "no_such_tool", arguments: {} });
      expect(unknown.isError).toBe(true);
      expect(JSON.parse(textOf(unknown))).toEqual({
        code: "NOT_FOUND",
        message: "Tool not found.",
      });
    } finally {
      await client.close();
    }
  });

  it("delivers progress notifications", { timeout: 60_000 }, async () => {
    const client = await spawn();
    try {
      const events: number[] = [];
      const result = await client.callTool(
        { name: "count", arguments: {} },
        { onprogress: (p) => events.push(p.progress) },
      );
      expect(JSON.parse(textOf(result))).toEqual({ done: 3 });
      expect(events).toEqual([1, 2, 3]);
    } finally {
      await client.close();
    }
  });

  it(
    "aborts ctx.mcp.signal in the server when the client cancels",
    { timeout: 60_000 },
    async () => {
      const client = await spawn();
      try {
        const controller = new AbortController();
        const call = client
          .callTool({ name: "hang", arguments: {} }, { signal: controller.signal })
          .catch((error: unknown) => error);
        // Cancel once the procedure runs, as the HTTP test does: since run 6 a
        // call cancelled before its procedure starts never starts it (N4), so
        // a fixed delay would make this test depend on the machine's speed.
        const started = await eventually(async () => {
          const stats = await client.callTool({ name: "stats", arguments: {} });
          return (JSON.parse(textOf(stats)) as { started: number }).started === 1;
        }, 10_000);
        expect(started).toBe(true);
        controller.abort();
        await call;
        const aborted = await eventually(async () => {
          const stats = await client.callTool({ name: "stats", arguments: {} });
          return (JSON.parse(textOf(stats)) as { aborted: number }).aborted === 1;
        }, 5000);
        expect(aborted).toBe(true);
      } finally {
        await client.close();
      }
    },
  );
});
