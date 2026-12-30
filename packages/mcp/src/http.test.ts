/**
 * HTTP transport tests: the fetch-style handler is exercised directly with
 * Web Standard Requests, plus one end-to-end test driving the real MCP SDK
 * HTTP client against a node:http server that adapts to the fetch handler.
 */

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createServer, request as httpRequest, type Server as NodeServer } from "node:http";
import { describe, expect, it, afterAll } from "vitest";
import { createHttpHandler, type HttpHandlerOptions } from "./http.js";
import { testContexts, testRouter, type TestContext, type TestRouter } from "@trpc-mcp/test-utils";

/** Serve a fetch-style handler on 127.0.0.1, building each Request from the wire. */
async function listen(handler: (request: Request) => Promise<Response>) {
  const nodeServer = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
      const request = new Request(url, {
        method: req.method,
        headers: new Headers(req.headers as Record<string, string>),
        body: ["GET", "HEAD"].includes(req.method ?? "") ? undefined : Buffer.concat(chunks),
        duplex: "half",
      });
      const response = await handler(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body !== null) {
        const reader = response.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(value);
        }
      }
      res.end();
    })().catch(() => {
      res.writeHead(500);
      res.end();
    });
  });
  await new Promise<void>((resolve) => nodeServer.listen(0, "127.0.0.1", resolve));
  const address = nodeServer.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return { server: nodeServer, port, url: `http://127.0.0.1:${port}/mcp` };
}

function makeHandler(context: () => TestContext) {
  return createHttpHandler<TestRouter, TestContext>({
    router: testRouter,
    name: "http-test",
    version: "0.0.1",
    createContext: async (info) => {
      // "Auth": require a bearer token; context shows what the policy sees.
      if (info.transport !== "http") return context();
      const auth = info.request.headers.get("authorization");
      if (auth === "Bearer good-token") return context();
      return testContexts.anonymous();
    },
    auth: "custom",
  });
}

function post(
  handler: ReturnType<typeof makeHandler>,
  body: unknown,
  headers?: Record<string, string>,
) {
  return handler(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  // JSON responses only (stateless + accept json); SSE lines would need parsing.
  if (text.startsWith("event:") || text.startsWith("data:")) {
    const dataLine = text
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .pop();
    return JSON.parse(dataLine ?? "{}") as Record<string, unknown>;
  }
  return JSON.parse(text) as Record<string, unknown>;
}

describe("createHttpHandler (direct fetch-style)", () => {
  it("answers initialize with JSON-RPC result", async () => {
    const handler = makeHandler(() => testContexts.member());
    const response = await post(handler, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "test", version: "0" },
      },
    });
    expect(response.status).toBe(200);
    const body = await readJson(response);
    expect((body.result as Record<string, unknown>).serverInfo).toMatchObject({
      name: "http-test",
      version: "0.0.1",
    });
  });

  it("serves tools/call with a bearer token and runs middleware", async () => {
    const handler = makeHandler(() => testContexts.member());
    const response = await post(
      handler,
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "notes_search", arguments: { query: "x" } },
      },
      { authorization: "Bearer good-token" },
    );
    const body = await readJson(response);
    const result = body.result as { content: Array<{ text: string }>; isError?: boolean };
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0]?.text ?? "[]")).toEqual([
      { id: "n1", title: "Result for x", body: "searched", limit: 5 },
    ]);
  });

  it("hides tools without auth: call succeeds only through middleware denial, hidden uncallable", async () => {
    const handler = makeHandler(() => testContexts.member());
    // No auth header -> anonymous context: authed tools deny via middleware.
    const denied = await readJson(
      await post(handler, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "notes_create", arguments: { title: "t" } },
      }),
    );
    const deniedResult = denied.result as { isError?: boolean; content: Array<{ text: string }> };
    expect(deniedResult.isError).toBe(true);
    expect(JSON.parse(deniedResult.content[0]?.text ?? "{}").code).toBe("UNAUTHORIZED");

    // Hidden tool is not callable regardless of auth.
    const hidden = await readJson(
      await post(
        handler,
        {
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: { name: "admin_hidden", arguments: { secret: "s" } },
        },
        { authorization: "Bearer good-token" },
      ),
    );
    const hiddenResult = hidden.result as { isError?: boolean; content: Array<{ text: string }> };
    expect(hiddenResult.isError).toBe(true);
    expect(JSON.parse(hiddenResult.content[0]?.text ?? "{}").code).toBe("NOT_FOUND");
  });

  it("never leaks stacks or internals in error responses", async () => {
    const handler = makeHandler(() => testContexts.member());
    const response = await post(
      handler,
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "leak" } },
      { authorization: "Bearer good-token" },
    );
    const text = JSON.stringify(await readJson(response));
    expect(text).not.toContain("postgres");
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain("stack");
  });

  it("malformed JSON-RPC yields an error response without internals", async () => {
    const handler = makeHandler(() => testContexts.member());
    const response = await handler(
      new Request("http://localhost/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: "not-json",
      }),
    );
    const body = await readJson(response);
    expect((body.error as { code: number }).code).toBeLessThan(0);
    expect(JSON.stringify(body)).not.toContain("at ");
  });

  it("throws a TypeError when auth is missing or not a known mode", () => {
    const base = {
      router: testRouter,
      name: "auth-test",
      version: "0",
      createContext: () => testContexts.member(),
    };
    // JavaScript callers, or casts, bypass the required type.
    const missing = base as unknown as HttpHandlerOptions<TestRouter, TestContext>;
    const unknownMode = { ...base, auth: "bearer" } as unknown as HttpHandlerOptions<
      TestRouter,
      TestContext
    >;
    expect(() => createHttpHandler(missing)).toThrow(TypeError);
    expect(() => createHttpHandler(unknownMode)).toThrow(/options\.auth is required/);
  });

  it("does not warn or inspect createContext source for either auth mode", () => {
    const warnings: unknown[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args);
    try {
      for (const auth of ["custom", "none"] as const) {
        // A factory that reads no auth material at all: the old regex
        // heuristic warned here; the explicit mode replaces it.
        createHttpHandler<TestRouter, TestContext>({
          router: testRouter,
          name: "auth-test",
          version: "0",
          createContext: () => testContexts.member(),
          auth,
        });
      }
    } finally {
      console.warn = original;
    }
    expect(warnings).toEqual([]);
  });

  it('serves an open endpoint with auth: "none" (anonymous policy still applies)', async () => {
    const handler = createHttpHandler<TestRouter, TestContext>({
      router: testRouter,
      name: "open-test",
      version: "0",
      createContext: () => testContexts.anonymous(),
      auth: "none",
    });
    const body = await readJson(
      await post(handler, {
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: { name: "notes_create", arguments: { title: "t" } },
      }),
    );
    const result = body.result as { isError?: boolean; content: Array<{ text: string }> };
    // "none" documents the choice; it does not bypass middleware.
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0]?.text ?? "{}").code).toBe("UNAUTHORIZED");
  });

  it("answers GET with 405 instead of opening an SSE stream (stateless)", async () => {
    // In stateless mode a GET-driven SSE stream has no session to attach to
    // and never completes, which hangs every naive probe (curl, tests).
    // The MCP spec explicitly allows 405 for servers without GET streams.
    const handler = makeHandler(() => testContexts.member());
    const response = await handler(
      new Request("http://localhost/mcp", {
        method: "GET",
        headers: { accept: "application/json, text/event-stream" },
      }),
    );
    expect(response.status).toBe(405);
    await response.text(); // must complete, not stream forever
  });

  it("answers DELETE with 405 because stateless mode has no session to terminate", async () => {
    const handler = makeHandler(() => testContexts.member());
    const response = await handler(new Request("http://localhost/mcp", { method: "DELETE" }));
    expect(response.status).toBe(405);
    await response.text();
  });
});

describe("createHttpHandler end-to-end with the SDK HTTP client", () => {
  let server: NodeServer | undefined;
  let baseUrl = "";

  async function startServer(context: () => TestContext): Promise<string> {
    const served = await listen(makeHandler(context));
    server = served.server;
    return served.url;
  }

  afterAll(async () => {
    if (server !== undefined) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
    }
  });

  it("initialize, list, call through the real StreamableHTTP client", async () => {
    baseUrl = await startServer(() => testContexts.member());
    const client = new Client({ name: "http-e2e", version: "0.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(baseUrl), {
      requestInit: { headers: { authorization: "Bearer good-token" } },
    });
    await client.connect(transport);
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toContain("notes_search");
      const result = await client.callTool({
        name: "notes_search",
        arguments: { query: "http" },
      });
      expect(result.isError).toBeUndefined();
      expect(
        JSON.parse((result.content as Array<{ type: string; text: string }>)[0]?.text ?? "[]"),
      ).toEqual([{ id: "n1", title: "Result for http", body: "searched", limit: 5 }]);
    } finally {
      await client.close();
    }
  });
});

// Run 6 (reports/run-5/CODE_REVIEW.md N5): the MCP spec (2026-07-28,
// Streamable HTTP, "Security & Endpoint") requires servers to validate Origin
// against DNS rebinding and to answer a present, invalid Origin with 403. A
// page on an attacker's domain that resolves to 127.0.0.1 sends its own domain
// as Host and as Origin, so both are checked against loopback by default.
describe("createHttpHandler DNS rebinding protection (Host and Origin)", () => {
  const initialize = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "rebinding-test", version: "0" },
    },
  };
  const createNote = {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "notes_create", arguments: { title: "planted" } },
  };
  const hostRefused = "Forbidden: the Host header is not in allowedHosts.";
  const originRefused = "Forbidden: the Origin header is not in allowedOrigins.";

  /** A handler that records every context it builds: none means nothing ran. */
  function guarded(
    extra: Pick<
      HttpHandlerOptions<TestRouter, TestContext>,
      "allowedHosts" | "allowedOrigins"
    > = {},
  ) {
    const contexts: unknown[] = [];
    const handler = createHttpHandler<TestRouter, TestContext>({
      router: testRouter,
      name: "rebinding-test",
      version: "0",
      auth: "none",
      createContext: (info) => {
        contexts.push(info);
        return testContexts.member();
      },
      ...extra,
    });
    return { handler, contexts };
  }

  it("refuses a rebinding-style Host with 403 before anything runs", async () => {
    const { handler, contexts } = guarded();
    for (const headers of [
      { host: "rebind.attacker.example:3000", origin: "http://rebind.attacker.example:3000" },
      // A client that sends no Origin still names the attacker's domain as Host.
      { host: "rebind.attacker.example:3000" },
      // Public wildcard DNS that resolves to 127.0.0.1, and a look-alike name.
      { host: "127.0.0.1.nip.io:3000" },
      { host: "localhost.attacker.example" },
    ] as Array<Record<string, string>>) {
      const response = await post(handler, createNote, headers);
      expect(response.status, JSON.stringify(headers)).toBe(403);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({
        jsonrpc: "2.0",
        error: { code: -32000, message: hostRefused },
        id: null,
      });
      // Fixed text: the refused value is not echoed back.
      expect(text).not.toContain("attacker");
      expect(text).not.toContain("nip.io");
    }
    expect(contexts).toEqual([]);
  });

  it("refuses a foreign or opaque Origin with 403, as the MCP spec requires", async () => {
    const { handler, contexts } = guarded();
    for (const origin of [
      "https://evil.example",
      "http://localhost.evil.example:3000",
      "null",
      "not a url",
    ]) {
      const response = await post(handler, createNote, { host: "localhost:3000", origin });
      expect(response.status, origin).toBe(403);
      expect(await response.json()).toEqual({
        jsonrpc: "2.0",
        error: { code: -32000, message: originRefused },
        id: null,
      });
    }
    // Checked for every method, before the 405 for GET.
    const get = await handler(
      new Request("http://localhost/mcp", {
        method: "GET",
        headers: { origin: "https://evil.example" },
      }),
    );
    expect(get.status).toBe(403);
    await get.text();
    expect(contexts).toEqual([]);
  });

  it("accepts loopback Host and Origin by default, and requests that carry neither", async () => {
    const { handler } = guarded();
    for (const headers of [
      {},
      { host: "localhost:3000" },
      { host: "LOCALHOST" },
      { host: "127.0.0.1:8080", origin: "http://127.0.0.1:8080" },
      { host: "[::1]:3000", origin: "http://[::1]:3000" },
      // A browser-based client served from another local port, such as an inspector.
      { host: "localhost:3000", origin: "http://localhost:6274" },
    ] as Array<Record<string, string>>) {
      const response = await post(handler, initialize, headers);
      expect(response.status, JSON.stringify(headers)).toBe(200);
      await response.text();
    }
  });

  it('allowedHosts and allowedOrigins replace the defaults; "any" turns a check off', async () => {
    const listed = guarded({
      allowedHosts: ["mcp.example.com"],
      allowedOrigins: ["app.example.com"],
    });
    const ok = await post(listed.handler, initialize, {
      host: "MCP.example.com:443",
      origin: "https://app.example.com",
    });
    expect(ok.status).toBe(200);
    await ok.text();
    const loopbackHost = await post(listed.handler, initialize, { host: "localhost:3000" });
    expect(loopbackHost.status).toBe(403);
    expect(await loopbackHost.json()).toMatchObject({ error: { message: hostRefused } });
    const loopbackOrigin = await post(listed.handler, initialize, {
      host: "mcp.example.com",
      origin: "http://localhost:3000",
    });
    expect(loopbackOrigin.status).toBe(403);
    expect(await loopbackOrigin.json()).toMatchObject({ error: { message: originRefused } });

    const open = guarded({ allowedHosts: "any", allowedOrigins: "any" });
    const any = await post(open.handler, initialize, {
      host: "rebind.attacker.example",
      origin: "https://evil.example",
    });
    expect(any.status).toBe(200);
    await any.text();
  });

  it("refuses allowlist entries that could never match, when the handler is created", () => {
    const base = {
      router: testRouter,
      name: "rebinding-test",
      version: "0",
      auth: "none" as const,
      createContext: () => testContexts.member(),
    };
    for (const allowedHosts of [
      ["https://mcp.example.com"],
      ["mcp.example.com:443"],
      ["mcp.example.com/mcp"],
      ["*.example.com"],
      ["::1"],
      [""],
    ]) {
      expect(
        () => createHttpHandler<TestRouter, TestContext>({ ...base, allowedHosts }),
        JSON.stringify(allowedHosts),
      ).toThrow(/every allowedHosts entry must be a hostname/);
    }
    for (const allowedOrigins of [["http://*"], ["https://app.example.com"], ["*"]]) {
      expect(
        () => createHttpHandler<TestRouter, TestContext>({ ...base, allowedOrigins }),
        JSON.stringify(allowedOrigins),
      ).toThrow(/every allowedOrigins entry must be a hostname/);
    }
    // JavaScript callers bypass the type: a string other than "any" is refused too.
    const star = { ...base, allowedHosts: "*" } as unknown as HttpHandlerOptions<
      TestRouter,
      TestContext
    >;
    expect(() => createHttpHandler(star)).toThrow(/array of hostnames or "any"/);
    expect(() =>
      createHttpHandler<TestRouter, TestContext>({
        ...base,
        allowedOrigins: ["moz-extension://*", "[::1]", "App.Example.com"],
      }),
    ).not.toThrow();
  });

  it("over a real socket: a rebinding request to 127.0.0.1 gets 403, a loopback client works", async () => {
    const served = await listen(makeHandler(() => testContexts.member()));
    try {
      const status = await new Promise<number>((resolve, reject) => {
        const req = httpRequest(
          {
            host: "127.0.0.1",
            port: served.port,
            path: "/mcp",
            method: "POST",
            headers: {
              host: `rebind.attacker.example:${served.port}`,
              origin: `http://rebind.attacker.example:${served.port}`,
              "content-type": "application/json",
              accept: "application/json, text/event-stream",
            },
          },
          (res) => {
            res.resume();
            res.on("end", () => resolve(res.statusCode ?? 0));
          },
        );
        req.on("error", reject);
        req.end(JSON.stringify(createNote));
      });
      expect(status).toBe(403);

      const client = new Client({ name: "rebinding-e2e", version: "0.0.0" });
      await client.connect(
        new StreamableHTTPClientTransport(new URL(served.url), {
          requestInit: { headers: { authorization: "Bearer good-token" } },
        }),
      );
      try {
        expect((await client.listTools()).tools.map((t) => t.name)).toContain("notes_create");
      } finally {
        await client.close();
      }
    } finally {
      served.server.closeAllConnections();
      await new Promise<void>((resolve) => served.server.close(() => resolve()));
    }
  });
});
