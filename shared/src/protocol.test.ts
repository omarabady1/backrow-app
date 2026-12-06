import { describe, expect, it } from "vitest";
import { isRoomCode, parseClientMessage } from "./protocol.js";

const ok = (value: unknown) => parseClientMessage(JSON.stringify(value));

describe("parseClientMessage", () => {
  it("accepts valid messages", () => {
    expect(ok({ type: "ping", clientTime: 123.5 })).toEqual({ type: "ping", clientTime: 123.5 });
    expect(ok({ type: "seek", positionSec: 61.5, baseVersion: 4 })).toEqual({
      type: "seek",
      positionSec: 61.5,
      baseVersion: 4,
    });
    expect(ok({ type: "chat", text: "  hi  " })).toEqual({ type: "chat", text: "hi" });
    expect(
      ok({ type: "join", inviteToken: "abcdefgh12", memberId: "member_123", name: " Sara " }),
    ).toEqual({ type: "join", inviteToken: "abcdefgh12", memberId: "member_123", name: "Sara" });
  });

  it.each([
    "not json",
    "null",
    "[]",
    '{"type":"ping"}',
    '{"type":"ping","clientTime":"1"}',
    '{"type":"nope"}',
    '{"type":"seek","positionSec":-1,"baseVersion":0}',
    '{"type":"play","positionSec":1,"baseVersion":1.5}',
    '{"type":"chat","text":"   "}',
    `{"type":"chat","text":"${"x".repeat(501)}"}`,
    '{"type":"setSource","rightsConfirmed":true,"source":{"kind":"url","url":"javascript:alert(1)"}}',
    '{"type":"setSource","rightsConfirmed":true,"source":{"kind":"url","url":"file:///c:/x.mp4"}}',
    '{"type":"setSource","source":{"kind":"url","url":"https://x.com/a.mp4"}}',
    `{"type":"setSource","rightsConfirmed":true,"source":{"kind":"torrent","magnet":"http://x","infoHash":"${"a".repeat(40)}","fileIndex":0,"fileName":"a.mp4","fileSize":1}}`,
    `{"type":"setSource","rightsConfirmed":true,"source":{"kind":"torrent","magnet":"magnet:?xt=1","infoHash":"XYZ","fileIndex":0,"fileName":"a.mp4","fileSize":1}}`,
    '{"type":"stats","stats":{"downloadBps":-1,"uploadBps":0,"progress":0,"peers":0,"bufferedSec":0}}',
    '{"type":"stats","stats":{"downloadBps":1,"uploadBps":0,"progress":2,"peers":0,"bufferedSec":0}}',
    '{"type":"join","inviteToken":"short","memberId":"member_123","name":"Sara"}',
    '{"type":"join","inviteToken":"abcdefgh12","memberId":"bad id!","name":"Sara"}',
    '{"type":"join","inviteToken":"abcdefgh12","memberId":"member_123","name":""}',
  ])("rejects %s", (raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });

  it("accepts a torrent source and stats", () => {
    const source = {
      kind: "torrent",
      magnet: "magnet:?xt=urn:btih:" + "a".repeat(40),
      infoHash: "a".repeat(40),
      fileIndex: 2,
      fileName: "Film.mp4",
      fileSize: 123456,
    };
    expect(ok({ type: "setSource", source, rightsConfirmed: true })).toEqual({
      type: "setSource",
      source,
      rightsConfirmed: true,
    });
    const stats = { downloadBps: 1e6, uploadBps: 5e4, progress: 0.5, peers: 12, bufferedSec: 31 };
    expect(ok({ type: "stats", stats })).toEqual({ type: "stats", stats });
    expect(ok({ type: "stats", stats: null })).toEqual({ type: "stats", stats: null });
  });

  it("drops unknown fields", () => {
    expect(ok({ type: "ping", clientTime: 1, extra: true })).toEqual({ type: "ping", clientTime: 1 });
  });
});

it("recognises room codes", () => {
  expect(isRoomCode("K7PQ2M")).toBe(true);
  expect(isRoomCode("k7pq2m")).toBe(false);
  expect(isRoomCode("K7PQ2O")).toBe(false);
  expect(isRoomCode("K7PQ2")).toBe(false);
});
