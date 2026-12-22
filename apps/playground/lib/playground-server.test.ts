import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { setClientAddress } from "./client-address";
import { createPlaygroundServer } from "./playground-server";

describe("setClientAddress", () => {
  it("replaces a spoofed X-Forwarded-For with the connection's address", () => {
    const headers: IncomingHttpHeaders = {
      "x-forwarded-for": "203.0.113.7, 198.51.100.1",
      forwarded: "for=203.0.113.7",
      "x-real-ip": "203.0.113.7",
      host: "localhost:3000",
    };
    setClientAddress(headers, "172.26.0.1");
    expect(headers).toEqual({ "x-forwarded-for": "172.26.0.1", host: "localhost:3000" });
  });

  it("sets the header when the client sent none", () => {
    const headers: IncomingHttpHeaders = {};
    setClientAddress(headers, "::ffff:127.0.0.1");
    expect(headers["x-forwarded-for"]).toBe("::ffff:127.0.0.1");
  });

  it("drops client values even when the connection has no address", () => {
    const headers: IncomingHttpHeaders = { "x-forwarded-for": "203.0.113.7" };
    setClientAddress(headers, undefined);
    expect(headers).toEqual({});
  });
});

describe("createPlaygroundServer", () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await close?.();
    close = undefined;
  });

  async function start(onRequest: (headers: IncomingHttpHeaders) => void) {
    const server = createPlaygroundServer(async (req, res) => {
      onRequest(req.headers);
      res.end("ok");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    close = () => new Promise((resolve) => server.close(() => resolve()));
    return { server, port: (server.address() as AddressInfo).port };
  }

  function get(
    port: number,
    headers: Record<string, string>,
  ): Promise<{ status: number | undefined; body: string }> {
    return new Promise((resolve, reject) => {
      const req = httpRequest({ host: "127.0.0.1", port, path: "/api/me", headers }, (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode, body }));
      });
      req.on("error", reject);
      req.end();
    });
  }

  it("hands Next the connection's address, whatever the client claims", async () => {
    const seen: IncomingHttpHeaders[] = [];
    const { port } = await start((headers) => seen.push({ ...headers }));
    for (const spoofed of ["203.0.113.7", "198.51.100.1", "198.51.100.2"]) {
      const res = await get(port, { "X-Forwarded-For": spoofed, Forwarded: `for=${spoofed}` });
      expect(res.status).toBe(200);
    }
    expect((await get(port, {})).status).toBe(200);
    // Four requests, one address: rotating the header no longer makes new clients.
    expect(new Set(seen.map((h) => h["x-forwarded-for"]))).toEqual(new Set(["127.0.0.1"]));
    expect(seen.every((h) => h.forwarded === undefined)).toBe(true);
  });

  it("rewrites the header before any other upgrade listener sees it", async () => {
    const { server, port } = await start(() => {});
    const upgraded = new Promise<string | string[] | undefined>((resolve) => {
      // Stands in for the listener Next adds on the first request.
      server.on("upgrade", (req, socket) => {
        resolve(req.headers["x-forwarded-for"]);
        socket.destroy();
      });
    });
    const socket = connect(port, "127.0.0.1");
    socket.on("error", () => {});
    socket.write(
      "GET /socket.io/ HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nX-Forwarded-For: 203.0.113.7\r\n\r\n",
    );
    await expect(upgraded).resolves.toBe("127.0.0.1");
    socket.destroy();
  });

  it("answers 500 without details when the handler fails", async () => {
    const server = createPlaygroundServer(async () => {
      throw new Error("secret detail");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    close = () => new Promise((resolve) => server.close(() => resolve()));
    const port = (server.address() as AddressInfo).port;
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => errors.push(args);
    let res: { status: number | undefined; body: string };
    try {
      res = await get(port, {});
    } finally {
      console.error = original;
    }
    expect(res.status).toBe(500);
    expect(res.body).toBe("");
    // Logged on the server only.
    expect(errors).toHaveLength(1);
  });
});
