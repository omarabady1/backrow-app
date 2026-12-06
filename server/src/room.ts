import { DurableObject } from "cloudflare:workers";
import { MAX_MESSAGE_BYTES } from "@watchparty/shared";
import type { ChatMessage } from "@watchparty/shared";
import {
  RoomCore,
  type Connection,
  type RoomSecrets,
  type SavedRoomState,
} from "./room-core.js";

/** How long an empty room stays joinable before it is deleted. */
export const EMPTY_ROOM_TTL_MS = 10 * 60_000;

const chatKey = (id: number) => `chat:${String(id).padStart(10, "0")}`;

/**
 * One Durable Object per room code. Secrets, playback state, settings and chat are kept in
 * storage, so a restart (a deploy, or Cloudflare moving the object) doesn't reset the room.
 * Members are only in memory; their clients rejoin by themselves.
 */
export class Room extends DurableObject {
  private core: RoomCore | null = null;

  /** Called once by the Worker when the room is created. False if the code is already taken. */
  async init(secrets: RoomSecrets): Promise<boolean> {
    if (await this.ctx.storage.get("secrets")) return false;
    await this.ctx.storage.put("secrets", secrets);
    await this.ctx.storage.setAlarm(Date.now() + EMPTY_ROOM_TTL_MS);
    return true;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected a WebSocket", { status: 426 });
    }
    const core = await this.loadCore();
    if (!core) return new Response("Room not found", { status: 404 });

    const { 0: client, 1: socket } = new WebSocketPair();
    socket.accept();
    const connection: Connection = {
      send: (message) => {
        try {
          socket.send(JSON.stringify(message));
        } catch {
          // The socket already closed; its close event cleans up.
        }
      },
      close: () => socket.close(1000),
    };
    core.connect(connection);
    socket.addEventListener("message", (event) => {
      if (typeof event.data !== "string" || event.data.length > MAX_MESSAGE_BYTES) {
        connection.send({ type: "error", message: "Invalid message" });
        return;
      }
      core.message(connection, event.data);
    });
    socket.addEventListener("close", () => core.disconnect(connection));
    socket.addEventListener("error", () => core.disconnect(connection));
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Deletes the room once it has been empty for EMPTY_ROOM_TTL_MS. */
  async alarm(): Promise<void> {
    if (this.core && this.core.memberCount > 0) return;
    await this.destroy();
  }

  private async loadCore(): Promise<RoomCore | null> {
    if (this.core) return this.core;
    const storage = this.ctx.storage;
    const secrets = await storage.get<RoomSecrets>("secrets");
    if (!secrets) return null;
    const state = (await storage.get<SavedRoomState>("state")) ?? null;
    const chat = [...(await storage.list<ChatMessage>({ prefix: "chat:" })).values()];
    // Another request may have loaded the core while this one was awaiting storage.
    this.core ??= new RoomCore(
      secrets,
      {
        onActive: () => void storage.deleteAlarm(),
        onEmpty: () => void storage.setAlarm(Date.now() + EMPTY_ROOM_TTL_MS),
        onEnded: () => void this.destroy(),
        save: (saved) => void storage.put("state", saved),
        saveChat: (message, droppedId) => {
          void storage.put(chatKey(message.id), message);
          if (droppedId !== null) void storage.delete(chatKey(droppedId));
        },
      },
      Date.now,
      { state, chat },
    );
    return this.core;
  }

  private async destroy(): Promise<void> {
    this.core = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
