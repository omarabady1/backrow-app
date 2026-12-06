// Messages between the web app and the server, over one WebSocket at /ws.
// Phase 1 only carries the handshake and clock sync; rooms, playback and chat come in phase 2.

export const PROTOCOL_VERSION = 1;

export type ClientMessage = { type: "ping"; clientTime: number };

export type ServerMessage =
  | { type: "hello"; protocolVersion: number; serverTime: number }
  | { type: "pong"; clientTime: number; serverTime: number }
  | { type: "error"; message: string };

/** Max size of one incoming message, in bytes. Chat in phase 2 stays well under this. */
export const MAX_MESSAGE_BYTES = 16 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parses untrusted text from a client. Returns null for anything that isn't a valid message. */
export function parseClientMessage(text: string): ClientMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  switch (data.type) {
    case "ping":
      return Number.isFinite(data.clientTime)
        ? { type: "ping", clientTime: data.clientTime as number }
        : null;
    default:
      return null;
  }
}

/** Parses text from the server. The server is trusted, so this only checks the shape loosely. */
export function parseServerMessage(text: string): ServerMessage | null {
  try {
    const data: unknown = JSON.parse(text);
    return isRecord(data) && typeof data.type === "string" ? (data as ServerMessage) : null;
  } catch {
    return null;
  }
}
