import { describe, expect, it } from "vitest";
import {
  ClockSync,
  driftCorrection,
  expectedPosition,
  formatTime,
  lengthGap,
  speedScale,
  type PlaybackState,
} from "./playback.js";

const base: PlaybackState = {
  status: "playing",
  positionSec: 100,
  updatedAt: 10_000,
  version: 3,
  source: { url: "https://example.com/a.mp4" },
  lastAction: null,
};

describe("expectedPosition", () => {
  it("advances while playing", () => {
    expect(expectedPosition(base, 12_500)).toBe(102.5);
  });
  it("holds still otherwise", () => {
    for (const status of ["paused", "waiting", "idle"] as const) {
      expect(expectedPosition({ ...base, status }, 99_999)).toBe(100);
    }
  });
  it("never goes backwards when clocks disagree slightly", () => {
    expect(expectedPosition(base, 9_900)).toBe(100);
  });
});

describe("driftCorrection", () => {
  it.each([
    [100, 100.2, { kind: "none" }],
    [100, 99.5, { kind: "rate", rate: 1.05 }],
    [100, 101, { kind: "rate", rate: 0.95 }],
    [100, 103, { kind: "seek" }],
    [100, 97, { kind: "seek" }],
  ])("expected %d, actual %d", (expected, actual, result) => {
    expect(driftCorrection(expected, actual)).toEqual(result);
  });
});

describe("ClockSync", () => {
  it("uses the sample with the shortest round trip", () => {
    const clock = new ClockSync();
    clock.addSample(0, 5_050, 100); // rtt 100, offset 5000
    clock.addSample(1000, 6_030, 1020); // rtt 20, offset 5020
    clock.addSample(2000, 7_500, 2400); // rtt 400, offset 5300
    expect(clock.offset).toBe(5020);
    expect(clock.roundTrip).toBe(20);
  });
  it("forgets old samples", () => {
    const clock = new ClockSync(2);
    clock.addSample(0, 0, 1); // best, will be dropped
    clock.addSample(0, 100, 50);
    clock.addSample(0, 200, 60);
    expect(clock.roundTrip).toBe(50);
  });
});

it("formats movie times", () => {
  expect(formatTime(0)).toBe("0:00");
  expect(formatTime(2470.9)).toBe("41:10");
  expect(formatTime(3723)).toBe("1:02:03");
});

describe("speedScale", () => {
  const film = 7200;
  it("spots a PAL copy of a 23.976 fps film, either way round", () => {
    const pal = film * (24000 / 1001 / 25);
    expect(speedScale(pal, film)).toBeCloseTo(0.95904, 5);
    expect(speedScale(film, pal)).toBeCloseTo(1 / 0.95904, 4);
    // A PAL copy that also lost a 10 s logo is still PAL.
    expect(speedScale(pal - 10, film)).toBeCloseTo(0.95904, 5);
  });
  it("leaves copies of one speed alone, even with a few seconds trimmed", () => {
    expect(speedScale(film - 12, film)).toBe(1);
    expect(speedScale(film + 4, film)).toBe(1);
    expect(speedScale(film, 0)).toBe(1);
  });
  it("measures the gap left after the speed-up", () => {
    expect(lengthGap(film + 4, film, 1)).toBe(4);
    expect(lengthGap(film * 0.96 - 3, film, 0.96)).toBeCloseTo(-3, 6);
  });
});
