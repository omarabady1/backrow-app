import { createServer, type Server } from "node:http";
import { existsSync } from "node:fs";
import sirv from "sirv";
import { WebSocketServer, type WebSocket } from "ws";
import {
  MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  parseClientMessage,
  type ServerMessage,
} from "@watchparty/shared";

export interface AppOptions {
  /** Folder with the built web app. Skipped when it doesn't exist (dev, tests). */
  clientDir?: string;
}

function send(socket: WebSocket, message: ServerMessage): void {
  socket.send(JSON.stringify(message));
}

/** Builds the HTTP server: the web app, a health check, and the WebSocket at /ws. */
export function createApp({ clientDir }: AppOptions = {}): Server {
  const serveClient =
    clientDir && existsSync(clientDir) ? sirv(clientDir, { single: true, etag: true }) : null;

  const server = createServer((req, res) => {
    if (req.url === "/healthz") {
      res.writeHead(200, { "content-type": "text/plain" }).end("ok");
      return;
    }
    if (serveClient) {
      serveClient(req, res, () => {
        res.writeHead(404).end();
      });
      return;
    }
    res.writeHead(404).end();
  });

  const wss = new WebSocketServer({ server, path: "/ws", maxPayload: MAX_MESSAGE_BYTES });

  wss.on("connection", (socket) => {
    send(socket, { type: "hello", protocolVersion: PROTOCOL_VERSION, serverTime: Date.now() });

    socket.on("message", (raw, isBinary) => {
      const message = isBinary ? null : parseClientMessage(raw.toString());
      if (!message) {
        send(socket, { type: "error", message: "Invalid message" });
        return;
      }
      switch (message.type) {
        case "ping":
          send(socket, { type: "pong", clientTime: message.clientTime, serverTime: Date.now() });
          break;
      }
    });
  });

  // Render and other proxies drop idle connections; a protocol-level ping keeps them open
  // and clears out sockets whose other end has gone away.
  const alive = new WeakMap<WebSocket, boolean>();
  wss.on("connection", (socket) => {
    alive.set(socket, true);
    socket.on("pong", () => alive.set(socket, true));
  });
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!alive.get(socket)) {
        socket.terminate();
        continue;
      }
      alive.set(socket, false);
      socket.ping();
    }
  }, 30_000);
  server.on("close", () => {
    clearInterval(heartbeat);
    for (const socket of wss.clients) socket.terminate();
    wss.close();
  });

  return server;
}
