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
    '{"type":"setSource","url":"javascript:alert(1)"}',
    '{"type":"setSource","url":"file:///c:/x.mp4"}',
    '{"type":"join","inviteToken":"short","memberId":"member_123","name":"Sara"}',
    '{"type":"join","inviteToken":"abcdefgh12","memberId":"bad id!","name":"Sara"}',
    '{"type":"join","inviteToken":"abcdefgh12","memberId":"member_123","name":""}',
  ])("rejects %s", (raw) => {
    expect(parseClientMessage(raw)).toBeNull();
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
