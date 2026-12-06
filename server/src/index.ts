import {
  MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  parseClientMessage,
  type ServerMessage,
} from "@watchparty/shared";

// Cloudflare Worker. The web app's files are served by Workers static assets (see wrangler.jsonc);
// only /healthz and /ws reach this code. Rooms move into Durable Objects in phase 2.

function send(socket: WebSocket, message: ServerMessage): void {
  socket.send(JSON.stringify(message));
}

/** Answers one raw message from a client. Pure, so it is easy to test. */
export function respond(raw: string | ArrayBuffer, now: number): ServerMessage {
  const message =
    typeof raw === "string" && raw.length <= MAX_MESSAGE_BYTES ? parseClientMessage(raw) : null;
  if (!message) return { type: "error", message: "Invalid message" };
  switch (message.type) {
    case "ping":
      return { type: "pong", clientTime: message.clientTime, serverTime: now };
  }
}

function acceptSocket(): Response {
  const { 0: client, 1: server } = new WebSocketPair();
  server.accept();
  send(server, { type: "hello", protocolVersion: PROTOCOL_VERSION, serverTime: Date.now() });
  server.addEventListener("message", (event) => {
    send(server, respond(event.data, Date.now()));
  });
  return new Response(null, { status: 101, webSocket: client });
}

export default {
  fetch(request: Request): Response {
    const { pathname } = new URL(request.url);
    if (pathname === "/healthz") return new Response("ok");
    if (pathname === "/ws") {
      return request.headers.get("Upgrade") === "websocket"
        ? acceptSocket()
        : new Response("Expected a WebSocket", { status: 426 });
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler;
