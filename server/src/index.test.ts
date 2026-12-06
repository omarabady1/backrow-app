import { describe, expect, it } from "vitest";
import { respond } from "./index.js";

describe("respond", () => {
  it("answers a ping with a pong", () => {
    expect(respond('{"type":"ping","clientTime":42}', 1000)).toEqual({
      type: "pong",
      clientTime: 42,
      serverTime: 1000,
    });
  });

  it.each([["{bad json"], [new ArrayBuffer(4)], ["x".repeat(20_000)]])(
    "rejects invalid input",
    (raw) => {
      expect(respond(raw, 0)).toEqual({ type: "error", message: "Invalid message" });
    },
  );
});
