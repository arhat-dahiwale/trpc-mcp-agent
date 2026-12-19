/**
 * `registry` option (API review finding 1): a prebuilt, wrapped registry is
 * the one every call goes through, for createMcpServer and createHttpHandler.
 */

import {
  Client,
  InMemoryTransport,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { createToolRegistry, type ToolRegistry } from "@trpc-mcp/core";
import { testContexts, testRouter, type TestContext, type TestRouter } from "@trpc-mcp/test-utils";
import { describe, expect, it } from "vitest";
import { createHttpHandler } from "./http.js";
import { createMcpServer } from "./server.js";

function countingRegistry() {
  const base = createToolRegistry<TestRouter, TestContext>({
    router: testRouter,
    createContext: () => testContexts.member(),
  });
  const calls: string[] = [];
  const registry: ToolRegistry<TestRouter, TestContext> = {
    ...base,
    async call(name, input, ctx, opts) {
      calls.push(`${opts?.transport ?? "?"}:${name}`);
      return base.call(name, input, ctx, opts);
    },
  };
  return { registry, calls };
}

describe("registry option", () => {
  it("createMcpServer calls through the prebuilt registry", async () => {
    const { registry, calls } = countingRegistry();
    const server = createMcpServer<TestRouter, TestContext>(
      { registry, createContext: () => testContexts.member(), name: "t", version: "0" },
      { transport: "stdio", env: {} },
    );
    expect(server.registry).toBe(registry);
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "c", version: "0" });
    await client.connect(clientSide);
    try {
      const result = await client.callTool({ name: "notes_search", arguments: { query: "x" } });
      expect(result.isError).toBeUndefined();
      expect(calls).toEqual(["stdio:notes_search"]);
    } finally {
      await client.close();
    }
  });

  it("createHttpHandler calls through the prebuilt registry", async () => {
    const { registry, calls } = countingRegistry();
    const handler = createHttpHandler<TestRouter, TestContext>({
      registry,
      createContext: () => testContexts.member(),
      name: "t",
      version: "0",
      suppressAuthWarning: true,
    });
    const client = new Client(
      { name: "c", version: "0" },
      { versionNegotiation: { mode: { pin: "2026-07-28" } } },
    );
    await client.connect(
      new StreamableHTTPClientTransport(new URL("http://registry.test/mcp"), {
        fetch: (url, init) => handler(new Request(url, init)),
      }),
    );
    try {
      await client.callTool({ name: "notes_search", arguments: { query: "x" } });
      await client.callTool({ name: "notes_search", arguments: { query: "y" } });
      expect(calls).toEqual(["http:notes_search", "http:notes_search"]);
    } finally {
      await client.close();
    }
  });

  it("rejects router options next to a prebuilt registry at compile time", () => {
    const { registry } = countingRegistry();
    createMcpServer<TestRouter, TestContext>(
      // @ts-expect-error a prebuilt registry already carries its router
      {
        registry,
        router: testRouter,
        createContext: () => testContexts.member(),
        name: "t",
        version: "0",
      },
      { transport: "stdio", env: {} },
    );
  });
});
