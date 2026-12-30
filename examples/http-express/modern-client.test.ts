/**
 * The Express example driven by the real MCP SDK client, pinned to the
 * 2026-07-28 protocol revision, over a real TCP socket (the req/res adapter
 * included), plus durable-task ownership across users.
 */

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { app } from "./server.js";

let server: Server;
let endpoint: URL;
beforeAll(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  endpoint = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const open: Client[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((client) => client.close()));
});

async function connect(token: string | undefined) {
  const tasks = new TasksClientExtension();
  const client = new Client(
    { name: "express-example-test", version: "0" },
    { versionNegotiation: { mode: { pin: "2026-07-28" } }, extensions: [tasks] },
  );
  await client.connect(
    new StreamableHTTPClientTransport(endpoint, {
      requestInit: token === undefined ? {} : { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  open.push(client);
  return { client, tasks };
}

function textOf(result: unknown): string {
  return (result as { content: Array<{ text: string }> }).content[0]?.text ?? "";
}

describe("express example with a 2026-07-28 client", () => {
  it("negotiates 2026-07-28, lists the tools and calls one", async () => {
    const { client } = await connect("demo-token");
    expect(client.getProtocolEra()).toBe("modern");
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(["addTask", "greet", "report"]);
    const result = await client.callTool({ name: "greet", arguments: { name: "Express" } });
    expect(textOf(result)).toBe(JSON.stringify("Hello, Express!"));
    const added = await client.callTool({ name: "addTask", arguments: { title: "x" } });
    expect(JSON.parse(textOf(added))).toEqual({ added: "x", by: "u-express" });
  });

  it("keeps a task private to the user who created it", async () => {
    const owner = await connect("demo-token");
    const other = await connect("demo-token-2");
    const outcome = await owner.tasks.callTool({ name: "report", arguments: { title: "Q1" } });
    expect(outcome.kind).toBe("task");
    if (outcome.kind !== "task") return;
    const { taskId } = outcome.task;

    // Another user gets the answer for an unknown id: no read, no cancel.
    await expect(other.tasks.get(taskId)).rejects.toMatchObject({ code: -32602 });
    await expect(other.tasks.cancel(taskId)).rejects.toMatchObject({ code: -32602 });

    const done = await owner.tasks.waitFor(taskId, { pollIntervalMs: 20 });
    expect(done.status).toBe("completed");
    const result = (done as unknown as { result: unknown }).result;
    expect(JSON.parse(textOf(result))).toEqual({ report: "Q1", by: "u-express" });
    await expect(other.tasks.get(taskId)).rejects.toMatchObject({ code: -32602 });
  });

  it("gives anonymous callers no task and the middleware's UNAUTHORIZED", async () => {
    const anonymous = await connect(undefined);
    const outcome = await anonymous.tasks.callTool({ name: "report", arguments: { title: "x" } });
    expect(outcome.kind).toBe("result");
    if (outcome.kind !== "result") return;
    expect(outcome.result.isError).toBe(true);
    expect(JSON.parse(textOf(outcome.result)).code).toBe("UNAUTHORIZED");
  });
});
