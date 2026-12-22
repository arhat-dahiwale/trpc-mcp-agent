import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { setClientAddress } from "./client-address";

/** Next's request handler (`app.getRequestHandler()`), or a stand-in in tests. */
export type RequestHandler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

/**
 * The playground's HTTP server: every request reaches Next with
 * X-Forwarded-For set from the connection (see `setClientAddress`), so the
 * backend behind Next's rewrites sees the real peer address.
 *
 * WebSocket upgrades: Next adds its own `upgrade` listener to this server on
 * the first request (`setupWebSocketHandler` in next/dist/server/next.js,
 * 16.1.1). The listener below is registered first, so its header rewrite
 * runs before Next proxies the upgrade.
 */
export function createPlaygroundServer(handle: RequestHandler): Server {
  const server = createServer((req, res) => {
    setClientAddress(req.headers, req.socket.remoteAddress);
    handle(req, res).catch((error: unknown) => {
      console.error("[playground] request failed", error);
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    });
  });
  server.on("upgrade", (req: IncomingMessage) => {
    setClientAddress(req.headers, req.socket.remoteAddress);
  });
  return server;
}
