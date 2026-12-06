import { describe, expect, it } from "vitest";
import { parseClientMessage } from "./protocol.js";

describe("parseClientMessage", () => {
  it("accepts a valid ping", () => {
    expect(parseClientMessage('{"type":"ping","clientTime":123.5}')).toEqual({
      type: "ping",
      clientTime: 123.5,
    });
  });

  it.each([
    "not json",
    "null",
    "[]",
    '{"type":"ping"}',
    '{"type":"ping","clientTime":"1"}',
    '{"type":"ping","clientTime":null}',
    '{"type":"nope","clientTime":1}',
  ])("rejects %s", (text) => {
    expect(parseClientMessage(text)).toBeNull();
  });

  it("drops unknown fields", () => {
    expect(parseClientMessage('{"type":"ping","clientTime":1,"extra":true}')).toEqual({
      type: "ping",
      clientTime: 1,
    });
  });
});
