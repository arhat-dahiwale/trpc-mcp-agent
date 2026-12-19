import { io, type Socket } from "socket.io-client";

let socket: Socket | undefined;

/**
 * One Socket.IO connection per tab. Long-polling only: it travels through
 * the Next rewrite (same origin, session cookie), which websockets do not.
 */
export function getSocket(): Socket {
  socket ??= io({ path: "/socket.io", transports: ["polling"], withCredentials: true });
  return socket;
}

export function resetSocket(): void {
  socket?.disconnect();
  socket = undefined;
}
