import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  isRoomCode,
  type CreateRoomResponse,
} from "@backrow/shared";
import type { Room } from "./room.js";

export { Room } from "./room.js";

// The website's files are served by Workers static assets (see wrangler.jsonc);
// only /healthz, /api/* and /ws/* reach this code. The desktop app uses /api and /ws.

interface Env {
  ROOMS: DurableObjectNamespace<Room>;
}

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH));
  // 256 is not a multiple of the alphabet size; the slight bias doesn't matter for room codes.
  return Array.from(bytes, (b) => ROOM_CODE_ALPHABET[b % ROOM_CODE_ALPHABET.length]).join("");
}

/** 128 random bits as base64url (22 characters). */
function randomSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

async function createRoom(env: Env): Promise<Response> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode();
    const secrets = { inviteToken: randomSecret(), hostKey: randomSecret() };
    const room = env.ROOMS.get(env.ROOMS.idFromName(code));
    if (await room.init(secrets)) {
      const body: CreateRoomResponse = { code, ...secrets };
      // The desktop app calls from its own app:// origin. Rooms are open to anyone with the
      // link anyway, and no cookies are involved, so any origin may create one.
      return Response.json(body, { status: 201, headers: { "access-control-allow-origin": "*" } });
    }
  }
  return new Response("Could not create a room", { status: 503 });
}

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/healthz") return new Response("ok");
    if (pathname === "/api/rooms") {
      return request.method === "POST"
        ? createRoom(env)
        : new Response("Method not allowed", { status: 405 });
    }
    const ws = /^\/ws\/([^/]+)$/.exec(pathname);
    if (ws?.[1] && isRoomCode(ws[1])) {
      return env.ROOMS.get(env.ROOMS.idFromName(ws[1])).fetch(request);
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
