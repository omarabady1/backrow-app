// Messages between the web app and a room, over one WebSocket at /ws/<ROOM_CODE>.
// The server owns one playback state per room; clients send actions and follow its broadcasts.

import type { PlaybackSource, PlaybackState } from "./playback.js";

export const PROTOCOL_VERSION = 2;

/** Max size of one incoming message, in bytes. */
export const MAX_MESSAGE_BYTES = 16 * 1024;
export const MAX_NAME_LENGTH = 32;
export const MAX_CHAT_LENGTH = 500;
export const MAX_URL_LENGTH = 2048;
export const MAX_MAGNET_LENGTH = 8192;
export const MAX_FILE_NAME_LENGTH = 512;
export const MAX_MEMBERS = 8;

/** Room codes: 6 characters, no look-alikes (0/O, 1/I/L). */
export const ROOM_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const ROOM_CODE_LENGTH = 6;
const ROOM_CODE_PATTERN = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

export function isRoomCode(value: string): boolean {
  return ROOM_CODE_PATTERN.test(value);
}

/** Response to POST /api/rooms. The invite token goes in the link; the host key stays with the host. */
export interface CreateRoomResponse {
  code: string;
  inviteToken: string;
  hostKey: string;
}

export type ControlAction =
  | { type: "play"; positionSec: number; baseVersion: number }
  | { type: "pause"; positionSec: number; baseVersion: number }
  | { type: "seek"; positionSec: number; baseVersion: number }
  | { type: "stop"; baseVersion: number };

export type ClientMessage =
  | { type: "join"; inviteToken: string; memberId: string; name: string; hostKey?: string }
  | { type: "ping"; clientTime: number }
  | ControlAction
  | { type: "buffering"; isBuffering: boolean }
  | { type: "chat"; text: string }
  | { type: "setSource"; source: PlaybackSource; rightsConfirmed: boolean }
  | { type: "stats"; stats: MemberStats | null }
  | { type: "setWaitForBuffering"; enabled: boolean }
  | { type: "kick"; memberId: string }
  | { type: "endRoom" };

/** What each member's helper reports about their download, shown in the member list. */
export interface MemberStats {
  downloadBps: number;
  uploadBps: number;
  /** 0 to 1, for the room's file. */
  progress: number;
  peers: number;
  /** Seconds of video buffered ahead of the playhead. */
  bufferedSec: number;
}

export interface Member {
  id: string;
  name: string;
  isHost: boolean;
  connected: boolean;
  buffering: boolean;
  stats: MemberStats | null;
}

export interface ChatMessage {
  id: number;
  memberId: string;
  name: string;
  text: string;
  /** The room's movie position when the server received it. */
  movieTimeSec: number;
  sentAt: number;
}

export interface RoomSettings {
  /** Pause everyone while any member is buffering. */
  waitForBuffering: boolean;
}

export type CloseReason = "kicked" | "ended" | "full" | "badInvite" | "replaced";

export type ServerMessage =
  | { type: "hello"; protocolVersion: number; serverTime: number }
  | {
      type: "joined";
      memberId: string;
      isHost: boolean;
      playback: PlaybackState;
      members: Member[];
      chat: ChatMessage[];
      settings: RoomSettings;
    }
  | { type: "state"; playback: PlaybackState }
  | { type: "members"; members: Member[] }
  | { type: "settings"; settings: RoomSettings }
  | { type: "chat"; message: ChatMessage }
  | { type: "pong"; clientTime: number; serverTime: number }
  | { type: "closed"; reason: CloseReason }
  | { type: "error"; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function position(value: unknown): value is number {
  return finite(value) && value >= 0 && value < 1e7;
}

function version(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0;
}

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

function id(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(value);
}

export function isPlayableUrl(value: string): boolean {
  if (value.length > MAX_URL_LENGTH) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function isMagnet(value: string): boolean {
  return value.length <= MAX_MAGNET_LENGTH && value.startsWith("magnet:?");
}

function nonNegative(value: unknown): value is number {
  return finite(value) && value >= 0;
}

function parseSource(d: unknown): PlaybackSource | null {
  if (!isRecord(d)) return null;
  if (d.kind === "url") {
    return typeof d.url === "string" && isPlayableUrl(d.url) ? { kind: "url", url: d.url } : null;
  }
  if (d.kind === "torrent") {
    if (typeof d.magnet !== "string" || !isMagnet(d.magnet)) return null;
    if (typeof d.infoHash !== "string" || !/^[0-9a-f]{40}$/.test(d.infoHash)) return null;
    if (!Number.isInteger(d.fileIndex) || (d.fileIndex as number) < 0) return null;
    if (!Number.isSafeInteger(d.fileSize) || (d.fileSize as number) < 0) return null;
    if (!text(d.fileName, MAX_FILE_NAME_LENGTH)) return null;
    return {
      kind: "torrent",
      magnet: d.magnet,
      infoHash: d.infoHash,
      fileIndex: d.fileIndex as number,
      fileName: d.fileName,
      fileSize: d.fileSize as number,
    };
  }
  return null;
}

function parseStats(d: unknown): MemberStats | null | undefined {
  if (d === null) return null;
  if (!isRecord(d)) return undefined;
  const { downloadBps, uploadBps, progress, peers, bufferedSec } = d;
  if (![downloadBps, uploadBps, peers, bufferedSec].every(nonNegative)) return undefined;
  if (!nonNegative(progress) || progress > 1) return undefined;
  return {
    downloadBps: downloadBps as number,
    uploadBps: uploadBps as number,
    progress,
    peers: peers as number,
    bufferedSec: bufferedSec as number,
  };
}

/** Parses untrusted text from a client. Returns null for anything that isn't a valid message. */
export function parseClientMessage(raw: string): ClientMessage | null {
  let d: unknown;
  try {
    d = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(d)) return null;
  switch (d.type) {
    case "join":
      if (!id(d.inviteToken) || !id(d.memberId) || !text(d.name, MAX_NAME_LENGTH)) return null;
      if (d.hostKey !== undefined && !id(d.hostKey)) return null;
      return {
        type: "join",
        inviteToken: d.inviteToken,
        memberId: d.memberId,
        name: d.name.trim(),
        ...(d.hostKey !== undefined && { hostKey: d.hostKey as string }),
      };
    case "ping":
      return finite(d.clientTime) ? { type: "ping", clientTime: d.clientTime } : null;
    case "play":
    case "pause":
    case "seek":
      return position(d.positionSec) && version(d.baseVersion)
        ? { type: d.type, positionSec: d.positionSec, baseVersion: d.baseVersion }
        : null;
    case "stop":
      return version(d.baseVersion) ? { type: "stop", baseVersion: d.baseVersion } : null;
    case "buffering":
      return typeof d.isBuffering === "boolean"
        ? { type: "buffering", isBuffering: d.isBuffering }
        : null;
    case "chat":
      return text(d.text, MAX_CHAT_LENGTH) ? { type: "chat", text: d.text.trim() } : null;
    case "setSource": {
      const source = parseSource(d.source);
      return source && typeof d.rightsConfirmed === "boolean"
        ? { type: "setSource", source, rightsConfirmed: d.rightsConfirmed }
        : null;
    }
    case "stats": {
      const stats = parseStats(d.stats);
      return stats === undefined ? null : { type: "stats", stats };
    }
    case "setWaitForBuffering":
      return typeof d.enabled === "boolean"
        ? { type: "setWaitForBuffering", enabled: d.enabled }
        : null;
    case "kick":
      return id(d.memberId) ? { type: "kick", memberId: d.memberId } : null;
    case "endRoom":
      return { type: "endRoom" };
    default:
      return null;
  }
}

/** Parses text from the server. The server is trusted, so this only checks the shape loosely. */
export function parseServerMessage(raw: string): ServerMessage | null {
  try {
    const data: unknown = JSON.parse(raw);
    return isRecord(data) && typeof data.type === "string" ? (data as ServerMessage) : null;
  } catch {
    return null;
  }
}
