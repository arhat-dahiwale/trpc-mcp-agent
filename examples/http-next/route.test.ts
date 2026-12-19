/**
 * The Next.js example's route handlers (`app/mcp/route.ts`), called the way
 * Next calls them (Web Standard Request in, Response out), by the real MCP
 * SDK client pinned to the 2026-07-28 revision, plus durable-task ownership
 * across users.
 */

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";
import { afterEach, describe, expect, it } from "vitest";
import { DELETE, GET, POST } from "./app/mcp/route.js";

/** What Next does for app/mcp/route.ts: dispatch on the method. */
function routeFetch(url: string | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(url, init);
  const handlers: Record<string, (r: Request) => Promise<Response>> = { POST, GET, DELETE };
  const handler = handlers[request.method];
  return handler === undefined
    ? Promise.resolve(new Response(null, { status: 405 }))
    : handler(request);
}

const open: Client[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((client) => client.close()));
});

async function connect(token: string | undefined) {
  const tasks = new TasksClientExtension();
  const client = new Client(
    { name: "next-example-test", version: "0" },
    { versionNegotiation: { mode: { pin: "2026-07-28" } }, extensions: [tasks] },
  );
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://next.example/mcp"), {
      fetch: routeFetch,
      requestInit: token === undefined ? {} : { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  open.push(client);
  return { client, tasks };
}

function textOf(result: unknown): string {
  return (result as { content: Array<{ text: string }> }).content[0]?.text ?? "";
}

describe("next example route with a 2026-07-28 client", () => {
  it("negotiates 2026-07-28, lists the tools and calls one", async () => {
    const { client } = await connect("demo-token");
    expect(client.getProtocolEra()).toBe("modern");
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(["addTask", "greet", "report"]);
    const result = await client.callTool({ name: "greet", arguments: { name: "Next" } });
    expect(textOf(result)).toBe(JSON.stringify("Hello, Next!"));
    const added = await client.callTool({ name: "addTask", arguments: { title: "x" } });
    expect(JSON.parse(textOf(added))).toEqual({ added: "x", by: "u-next" });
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
    expect(JSON.parse(textOf(result))).toEqual({ report: "Q1", by: "u-next" });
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

  it("answers GET and DELETE with 405 (stateless)", async () => {
    expect((await GET(new Request("http://next.example/mcp"))).status).toBe(405);
    expect(
      (await DELETE(new Request("http://next.example/mcp", { method: "DELETE" }))).status,
    ).toBe(405);
  });
});
