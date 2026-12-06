import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { ClientMessage, ServerMessage } from "@watchparty/shared";
import { RECONNECT_GRACE_MS, RoomCore, type Connection, type RoomHooks } from "./room-core.js";

const secrets = { inviteToken: "invite_token_1", hostKey: "host_key_12345" };
const URL_A = "https://example.com/movie.mp4";

class FakeConnection implements Connection {
  sent: ServerMessage[] = [];
  closed = false;
  send(message: ServerMessage) {
    this.sent.push(message);
  }
  close() {
    this.closed = true;
  }
  last<T extends ServerMessage["type"]>(type: T): Extract<ServerMessage, { type: T }> | undefined {
    return this.sent.filter((m) => m.type === type).at(-1) as
      | Extract<ServerMessage, { type: T }>
      | undefined;
  }
}

let now: number;
let hooks: {
  onEmpty: Mock<() => void>;
  onActive: Mock<() => void>;
  onEnded: Mock<() => void>;
  save: Mock<RoomHooks["save"]>;
  saveChat: Mock<RoomHooks["saveChat"]>;
};
let room: RoomCore;

beforeEach(() => {
  vi.useFakeTimers();
  now = 1_000_000;
  hooks = {
    onEmpty: vi.fn<() => void>(),
    onActive: vi.fn<() => void>(),
    onEnded: vi.fn<() => void>(),
    save: vi.fn<RoomHooks["save"]>(),
    saveChat: vi.fn<RoomHooks["saveChat"]>(),
  };
  room = new RoomCore(secrets, hooks, () => now);
});

afterEach(() => {
  vi.useRealTimers();
});

function send(connection: FakeConnection, message: ClientMessage) {
  room.message(connection, JSON.stringify(message));
}

function join(memberId: string, name: string, host = false): FakeConnection {
  const connection = new FakeConnection();
  room.connect(connection);
  send(connection, {
    type: "join",
    inviteToken: secrets.inviteToken,
    memberId,
    name,
    ...(host && { hostKey: secrets.hostKey }),
  });
  return connection;
}

function playback(connection: FakeConnection) {
  return connection.last("state")?.playback ?? connection.last("joined")?.playback;
}

/** Host with a video loaded, plus one friend. */
function roomWithVideo() {
  const host = join("host_member", "Omar", true);
  const friend = join("friend_member", "Sara");
  send(host, { type: "setSource", source: { kind: "url", url: URL_A }, rightsConfirmed: false });
  return { host, friend };
}

describe("joining", () => {
  it("greets, then sends the full room on join", () => {
    const host = join("host_member", "Omar", true);
    expect(host.sent[0]).toMatchObject({ type: "hello" });
    expect(host.last("joined")).toMatchObject({ memberId: "host_member", isHost: true });
    expect(hooks.onActive).toHaveBeenCalledOnce();
  });

  it("rejects a wrong invite token", () => {
    const c = new FakeConnection();
    send(c, { type: "join", inviteToken: "wrong_token_1", memberId: "someone_1", name: "X" });
    expect(c.last("closed")).toEqual({ type: "closed", reason: "badInvite" });
    expect(c.closed).toBe(true);
    expect(room.memberCount).toBe(0);
  });

  it("only gives host rights with the host key", () => {
    const friend = join("friend_member", "Sara");
    expect(friend.last("joined")?.isHost).toBe(false);
  });

  it("refuses control messages before joining", () => {
    const c = new FakeConnection();
    send(c, { type: "chat", text: "hi" });
    expect(c.last("error")).toBeDefined();
  });

  it("caps the room at 8 members", () => {
    for (let i = 0; i < 8; i++) join(`member_${i}xx`, `M${i}`);
    const ninth = join("member_9xx", "Late");
    expect(ninth.last("closed")?.reason).toBe("full");
  });

  it("tells everyone who is in the room", () => {
    const { host } = roomWithVideo();
    expect(host.last("members")?.members.map((m) => m.name)).toEqual(["Omar", "Sara"]);
  });
});

describe("playback", () => {
  it("broadcasts play to everyone, with who did it", () => {
    const { host, friend } = roomWithVideo();
    const version = playback(friend)!.version;
    send(friend, { type: "play", positionSec: 0, baseVersion: version });
    for (const c of [host, friend]) {
      expect(playback(c)).toMatchObject({
        status: "playing",
        positionSec: 0,
        updatedAt: now,
        version: version + 1,
        lastAction: { kind: "play", name: "Sara" },
      });
    }
  });

  it("lets anyone pause, seek and stop", () => {
    const { friend } = roomWithVideo();
    send(friend, { type: "play", positionSec: 0, baseVersion: playback(friend)!.version });
    now += 5_000;
    send(friend, { type: "pause", positionSec: 5, baseVersion: playback(friend)!.version });
    expect(playback(friend)).toMatchObject({ status: "paused", positionSec: 5 });
    now += 1_000;
    send(friend, { type: "seek", positionSec: 600, baseVersion: playback(friend)!.version });
    expect(playback(friend)).toMatchObject({ status: "paused", positionSec: 600 });
    now += 1_000;
    send(friend, { type: "stop", baseVersion: playback(friend)!.version });
    expect(playback(friend)).toMatchObject({ status: "idle", positionSec: 0, source: { url: URL_A } });
  });

  it("needs the rights confirmation for a torrent", () => {
    const host = join("host_member", "Omar", true);
    const source = {
      kind: "torrent" as const,
      magnet: "magnet:?xt=urn:btih:" + "a".repeat(40),
      infoHash: "a".repeat(40),
      fileIndex: 0,
      fileName: "Film.mp4",
      fileSize: 1000,
    };
    send(host, { type: "setSource", source, rightsConfirmed: false });
    expect(host.last("error")?.message).toMatch(/rights/);
    expect(playback(host)!.source).toBeNull();
    send(host, { type: "setSource", source, rightsConfirmed: true });
    expect(playback(host)!.source).toEqual(source);
  });

  it("shares each member's download stats", () => {
    const { host, friend } = roomWithVideo();
    const stats = { downloadBps: 2e6, uploadBps: 4e4, progress: 0.1, peers: 9, bufferedSec: 12 };
    send(friend, { type: "stats", stats });
    expect(host.last("members")?.members.find((m) => m.name === "Sara")?.stats).toEqual(stats);
  });

  it("drops a stale action that lands right after another change", () => {
    const { host, friend } = roomWithVideo();
    now += 10_000;
    const version = playback(host)!.version;
    send(host, { type: "play", positionSec: 0, baseVersion: version });
    now += 100;
    send(friend, { type: "play", positionSec: 0, baseVersion: version });
    expect(playback(host)!.version).toBe(version + 1);
  });

  it("accepts a stale action once the change has settled", () => {
    const { host, friend } = roomWithVideo();
    now += 10_000;
    const version = playback(host)!.version;
    send(host, { type: "play", positionSec: 0, baseVersion: version });
    now += 600;
    send(friend, { type: "pause", positionSec: 0.6, baseVersion: version });
    expect(playback(host)).toMatchObject({ status: "paused", version: version + 2 });
  });

  it("needs a video before playing", () => {
    const host = join("host_member", "Omar", true);
    send(host, { type: "play", positionSec: 0, baseVersion: 0 });
    expect(host.last("error")?.message).toMatch(/No video/);
  });

  it("only lets the host change the video", () => {
    const { friend } = roomWithVideo();
    send(friend, {
      type: "setSource",
      source: { kind: "url", url: "https://example.com/other.mp4" },
      rightsConfirmed: false,
    });
    expect(friend.last("error")?.message).toMatch(/host/);
    expect(playback(friend)!.source).toEqual({ kind: "url", url: URL_A });
  });
});

describe("buffering", () => {
  it("makes everyone wait for a buffering member, then resumes", () => {
    const { host, friend } = roomWithVideo();
    send(host, { type: "play", positionSec: 0, baseVersion: playback(host)!.version });
    now += 10_000;
    send(friend, { type: "buffering", isBuffering: true });
    expect(playback(host)).toMatchObject({
      status: "waiting",
      positionSec: 10,
      lastAction: { kind: "wait", name: "Sara" },
    });
    now += 3_000;
    send(friend, { type: "buffering", isBuffering: false });
    expect(playback(host)).toMatchObject({ status: "playing", positionSec: 10, updatedAt: now });
  });

  it("starts in waiting when someone is still buffering", () => {
    const { host, friend } = roomWithVideo();
    send(friend, { type: "buffering", isBuffering: true });
    send(host, { type: "play", positionSec: 0, baseVersion: playback(host)!.version });
    expect(playback(host)!.status).toBe("waiting");
  });

  it("can be turned off by the host", () => {
    const { host, friend } = roomWithVideo();
    send(host, { type: "play", positionSec: 0, baseVersion: playback(host)!.version });
    send(friend, { type: "buffering", isBuffering: true });
    send(host, { type: "setWaitForBuffering", enabled: false });
    expect(playback(host)!.status).toBe("playing");
    expect(host.last("settings")?.settings.waitForBuffering).toBe(false);
  });

  it("doesn't wait for someone who dropped out", () => {
    const { host, friend } = roomWithVideo();
    send(host, { type: "play", positionSec: 0, baseVersion: playback(host)!.version });
    send(friend, { type: "buffering", isBuffering: true });
    room.disconnect(friend);
    expect(playback(host)!.status).toBe("playing");
  });
});

describe("chat", () => {
  it("stamps messages with the room's movie time", () => {
    const { host, friend } = roomWithVideo();
    send(host, { type: "play", positionSec: 2460, baseVersion: playback(host)!.version });
    now += 10_000;
    send(friend, { type: "chat", text: "look at that" });
    expect(host.last("chat")?.message).toMatchObject({
      name: "Sara",
      text: "look at that",
      movieTimeSec: 2470,
    });
  });

  it("sends chat history to late joiners", () => {
    const { friend } = roomWithVideo();
    send(friend, { type: "chat", text: "first" });
    const late = join("late_member", "Ali");
    expect(late.last("joined")?.chat.map((m) => m.text)).toEqual(["first"]);
  });
});

describe("leaving and reconnecting", () => {
  it("keeps a dropped member's place for the grace period", () => {
    const { host, friend } = roomWithVideo();
    room.disconnect(friend);
    expect(host.last("members")?.members.find((m) => m.name === "Sara")?.connected).toBe(false);

    const back = join("friend_member", "Sara");
    expect(back.last("joined")).toBeDefined();
    vi.advanceTimersByTime(RECONNECT_GRACE_MS + 1);
    expect(room.memberCount).toBe(2);
  });

  it("removes a member who doesn't come back, and reports an empty room", () => {
    const { host, friend } = roomWithVideo();
    room.disconnect(friend);
    vi.advanceTimersByTime(RECONNECT_GRACE_MS + 1);
    expect(host.last("members")?.members.map((m) => m.name)).toEqual(["Omar"]);
    room.disconnect(host);
    vi.advanceTimersByTime(RECONNECT_GRACE_MS + 1);
    expect(hooks.onEmpty).toHaveBeenCalledOnce();
  });

  it("closes the older socket when the same member connects again", () => {
    const { friend } = roomWithVideo();
    join("friend_member", "Sara");
    expect(friend.last("closed")?.reason).toBe("replaced");
    expect(friend.closed).toBe(true);
    expect(room.memberCount).toBe(2);
  });
});

describe("host powers", () => {
  it("kicks a member", () => {
    const { host, friend } = roomWithVideo();
    send(host, { type: "kick", memberId: "friend_member" });
    expect(friend.last("closed")?.reason).toBe("kicked");
    expect(room.memberCount).toBe(1);
  });

  it("ends the room for everyone", () => {
    const { host, friend } = roomWithVideo();
    send(host, { type: "endRoom" });
    expect(friend.last("closed")?.reason).toBe("ended");
    expect(hooks.onEnded).toHaveBeenCalledOnce();
    expect(join("new_member", "Late").last("closed")?.reason).toBe("ended");
  });

  it("refuses kicks from friends", () => {
    const { friend } = roomWithVideo();
    send(friend, { type: "kick", memberId: "host_member" });
    expect(room.memberCount).toBe(2);
  });
});

describe("restarts", () => {
  it("reads rooms saved before sources had a kind", () => {
    const old = {
      playback: { status: "paused", positionSec: 5, updatedAt: now, version: 3, source: { url: URL_A }, lastAction: null },
      settings: { waitForBuffering: true },
    } as unknown as Parameters<RoomHooks["save"]>[0];
    room = new RoomCore(secrets, hooks, () => now, { state: old, chat: [] });
    expect(join("host_member", "Omar", true).last("joined")?.playback.source).toEqual({ kind: "url", url: URL_A });
  });

  it("saves playback and chat, and picks up where it left off", () => {
    const { host, friend } = roomWithVideo();
    send(host, { type: "play", positionSec: 30, baseVersion: playback(host)!.version });
    send(friend, { type: "chat", text: "still here" });
    const saved = hooks.save.mock.calls.at(-1)![0];
    const chat = hooks.saveChat.mock.calls.map(([message]) => message);

    now += 5_000;
    room = new RoomCore(secrets, hooks, () => now, { state: saved, chat });
    const back = join("friend_member", "Sara");
    const joined = back.last("joined")!;
    expect(joined.playback).toMatchObject({ status: "playing", source: { kind: "url", url: URL_A } });
    expect(joined.chat.map((m) => m.text)).toEqual(["still here"]);
    send(back, { type: "chat", text: "again" });
    expect(back.last("chat")?.message.id).toBe(2);
  });

  it("doesn't stay waiting for someone who is gone", () => {
    const { host, friend } = roomWithVideo();
    send(host, { type: "play", positionSec: 0, baseVersion: playback(host)!.version });
    send(friend, { type: "buffering", isBuffering: true });
    const saved = hooks.save.mock.calls.at(-1)![0];
    expect(saved.playback.status).toBe("waiting");
    room = new RoomCore(secrets, hooks, () => now, { state: saved, chat: [] });
    expect(join("host_member", "Omar", true).last("joined")?.playback.status).toBe("playing");
  });
});
