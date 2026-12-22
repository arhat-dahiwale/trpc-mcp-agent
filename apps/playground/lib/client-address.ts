import type { IncomingHttpHeaders } from "node:http";

/** Request headers through which a client could claim to be someone else. */
const CLIENT_ADDRESS_HEADERS = ["x-forwarded-for", "forwarded", "x-real-ip"] as const;

/**
 * Replaces whatever the client sent in X-Forwarded-For (and Forwarded and
 * X-Real-IP) with the address of the connection itself.
 *
 * The backend's rate limits (Better Auth) read the client from
 * X-Forwarded-For, and Next's rewrites pass request headers to the backend
 * unchanged. Without this, every client that sends no such header shares one
 * limit, and a client that sends a new value on each request is never limited
 * (S16 in reports/run-3/OVERNIGHT.md). The playground is the only way into the
 * backend in the compose stack, so the address it sees is the one to trust.
 */
export function setClientAddress(
  headers: IncomingHttpHeaders,
  remoteAddress: string | undefined,
): void {
  for (const name of CLIENT_ADDRESS_HEADERS) delete headers[name];
  if (remoteAddress !== undefined && remoteAddress !== "") {
    headers["x-forwarded-for"] = remoteAddress;
  }
}
