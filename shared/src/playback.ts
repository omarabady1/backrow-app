// The room's playback state and the math every client uses to follow it.

export type PlaybackStatus = "idle" | "playing" | "paused" | "waiting";

/** empty: the room paused itself when the last person left. */
export type ActionKind = "play" | "pause" | "seek" | "stop" | "source" | "wait" | "resume" | "empty";

export interface LastAction {
  kind: ActionKind;
  /** Null for actions the room takes by itself, such as waiting for a buffering member. */
  memberId: string | null;
  name: string | null;
  positionSec: number;
}

/** What the room is watching: a direct video URL, or one file inside a torrent. */
export type PlaybackSource =
  | { kind: "url"; url: string }
  | {
      kind: "torrent";
      magnet: string;
      infoHash: string;
      fileIndex: number;
      fileName: string;
      fileSize: number;
    };

export interface PlaybackState {
  /** idle: stopped, back in the lobby. waiting: paused for everyone while someone buffers. */
  status: PlaybackStatus;
  /** Position at updatedAt. */
  positionSec: number;
  /** Server time (ms) when positionSec was true. */
  updatedAt: number;
  /** Bumped on every change, so stale actions can be recognised. */
  version: number;
  source: PlaybackSource | null;
  lastAction: LastAction | null;
}

/** Where playback should be at serverNow (ms, server clock). */
export function expectedPosition(state: PlaybackState, serverNow: number): number {
  if (state.status !== "playing") return state.positionSec;
  return state.positionSec + Math.max(0, serverNow - state.updatedAt) / 1000;
}

export const DRIFT_IGNORE_SEC = 0.3;
export const DRIFT_SEEK_SEC = 2;
export const CATCH_UP_RATE = 1.05;
export const SLOW_DOWN_RATE = 0.95;

export type DriftCorrection = { kind: "none" } | { kind: "rate"; rate: number } | { kind: "seek" };

/**
 * What a playing client should do about the gap between its player and the room.
 * Under 0.3 s: nothing. 0.3 to 2 s: nudge the playback rate. Over 2 s: seek.
 */
export function driftCorrection(expectedSec: number, actualSec: number): DriftCorrection {
  const drift = actualSec - expectedSec;
  const size = Math.abs(drift);
  if (size < DRIFT_IGNORE_SEC) return { kind: "none" };
  if (size > DRIFT_SEEK_SEC) return { kind: "seek" };
  return { kind: "rate", rate: drift < 0 ? CATCH_UP_RATE : SLOW_DOWN_RATE };
}

/**
 * Estimates the server clock from ping/pong round trips, NTP style:
 * among recent samples, trust the one with the shortest round trip.
 */
export class ClockSync {
  private samples: { roundTrip: number; offset: number }[] = [];

  constructor(private readonly keep = 8) {}

  /** All times in ms. clientSent and clientReceived come from the same client clock. */
  addSample(clientSent: number, serverTime: number, clientReceived: number): void {
    const roundTrip = clientReceived - clientSent;
    if (roundTrip < 0) return;
    this.samples.push({ roundTrip, offset: serverTime - (clientSent + clientReceived) / 2 });
    if (this.samples.length > this.keep) this.samples.shift();
  }

  get ready(): boolean {
    return this.samples.length > 0;
  }

  /** server clock minus client clock, in ms. */
  get offset(): number {
    let best = this.samples[0];
    for (const s of this.samples) if (best && s.roundTrip < best.roundTrip) best = s;
    return best?.offset ?? 0;
  }

  get roundTrip(): number | null {
    return this.samples.length ? Math.min(...this.samples.map((s) => s.roundTrip)) : null;
  }
}

/** 41:10, or 1:02:03 past an hour. */
export function formatTime(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
