import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { WebSocket } from "ws";
import { PROTOCOL_VERSION, type ServerMessage } from "@watchparty/shared";
import { createApp } from "./app.js";

let server: Server;
let base: string;

beforeEach(async () => {
  server = createApp();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

/** Opens a socket and collects every message it receives. */
async function connect(): Promise<{ socket: WebSocket; next: () => Promise<ServerMessage> }> {
  const socket = new WebSocket(`ws://${base}/ws`);
  const queue: ServerMessage[] = [];
  const waiters: ((m: ServerMessage) => void)[] = [];
  socket.on("message", (raw) => {
    const message = JSON.parse(raw.toString()) as ServerMessage;
    const waiter = waiters.shift();
    if (waiter) waiter(message);
    else queue.push(message);
  });
  await new Promise((resolve, reject) => socket.once("open", resolve).once("error", reject));
  const next = () =>
    new Promise<ServerMessage>((resolve) => {
      const queued = queue.shift();
      if (queued) resolve(queued);
      else waiters.push(resolve);
    });
  return { socket, next };
}

describe("server", () => {
  it("answers the health check", async () => {
    const res = await fetch(`http://${base}/healthz`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok");
  });

  it("greets a new socket and answers pings", async () => {
    const { socket, next } = await connect();
    const hello = await next();
    expect(hello).toMatchObject({ type: "hello", protocolVersion: PROTOCOL_VERSION });

    socket.send(JSON.stringify({ type: "ping", clientTime: 42 }));
    const pong = await next();
    expect(pong).toMatchObject({ type: "pong", clientTime: 42 });
    socket.close();
  });

  it("rejects malformed messages without closing the socket", async () => {
    const { socket, next } = await connect();
    await next();
    socket.send("{bad json");
    expect(await next()).toEqual({ type: "error", message: "Invalid message" });
    socket.send(JSON.stringify({ type: "ping", clientTime: 1 }));
    expect(await next()).toMatchObject({ type: "pong" });
    socket.close();
  });
});
