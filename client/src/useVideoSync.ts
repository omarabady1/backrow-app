import { useEffect, useRef, useState, type RefObject } from "react";
import {
  DRIFT_IGNORE_SEC,
  driftCorrection,
  expectedPosition,
  type PlaybackState,
} from "@watchparty/shared";
import type { RoomClient } from "./roomClient";

const TICK_MS = 500;
/** Before playing, each player waits for this much video buffered ahead (or the whole file). */
export const READY_BUFFER_SEC = 30;
/** Report buffering only after a stall lasts this long, so short hiccups don't pause the room. */
const STALL_REPORT_MS = 2_000;
const RESEND_TICKS = 10;

/** Seconds of video buffered ahead of the playhead. */
export function bufferedAhead(video: HTMLVideoElement): number {
  const t = video.currentTime;
  for (let i = 0; i < video.buffered.length; i++) {
    if (video.buffered.start(i) <= t + 0.5 && video.buffered.end(i) >= t) return video.buffered.end(i) - t;
  }
  return 0;
}

/**
 * Makes the <video> follow the room: applies each new playback state, corrects drift
 * every tick, and tells the room when this player isn't ready: stalled while playing, or with
 * under READY_BUFFER_SEC buffered while paused, so the room starts only when everyone can play.
 * videoUrl is where this person's copy plays from (null while it isn't available yet).
 * Returns whether the browser blocked playback until the person clicks something.
 */
export function useVideoSync(
  videoRef: RefObject<HTMLVideoElement | null>,
  client: RoomClient,
  playback: PlaybackState | null,
  videoUrl: string | null,
): { autoplayBlocked: boolean; unblock: () => void } {
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const playbackRef = useRef(playback);

  // Apply each new authoritative state.
  useEffect(() => {
    playbackRef.current = playback;
    const video = videoRef.current;
    if (!video || !playback) return;
    const url = videoUrl ?? "";
    if (video.getAttribute("src") !== url) {
      if (url) video.src = url;
      else video.removeAttribute("src");
    }
    if (!url) return;
    apply(video, playback, client.serverNow(), setAutoplayBlocked);
  }, [videoRef, client, playback, videoUrl]);

  // Drift correction and stall reporting.
  useEffect(() => {
    let stalledSince: number | null = null;
    let reported = false;
    let ticks = 0;
    const report = (isBuffering: boolean) => {
      reported = isBuffering;
      client.send({ type: "buffering", isBuffering });
    };

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      const state = playbackRef.current;
      if (!video || !state?.source) return;
      const ahead = bufferedAhead(video);
      const toEnd = video.duration > 0 && video.currentTime + ahead >= video.duration - 0.5;
      const stalled =
        state.status === "playing"
          ? // HAVE_FUTURE_DATA: enough to keep playing from here.
            video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA && !toEnd
          : // Stopped, paused or waiting for others: ready once enough is buffered to start.
            ahead < READY_BUFFER_SEC && !toEnd;
      ticks++;
      if (stalled) {
        stalledSince ??= performance.now();
        // Repeat now and then, so a reconnect (which resets it on the server) doesn't lose it.
        const due = !reported || ticks % RESEND_TICKS === 0;
        if (due && performance.now() - stalledSince >= STALL_REPORT_MS) report(true);
      } else {
        stalledSince = null;
        if (reported) report(false);
      }

      if (state.status !== "playing" || video.paused || video.seeking) return;
      const correction = driftCorrection(
        expectedPosition(state, client.serverNow()),
        video.currentTime,
      );
      if (correction.kind === "none") video.playbackRate = 1;
      else if (correction.kind === "rate") video.playbackRate = correction.rate;
      else {
        video.playbackRate = 1;
        video.currentTime = expectedPosition(state, client.serverNow());
      }
    }, TICK_MS);

    return () => {
      window.clearInterval(timer);
      if (reported) client.send({ type: "buffering", isBuffering: false });
    };
  }, [videoRef, client]);

  const unblock = () => {
    const video = videoRef.current;
    const state = playbackRef.current;
    setAutoplayBlocked(false);
    if (video && state) apply(video, state, client.serverNow(), setAutoplayBlocked);
  };

  return { autoplayBlocked, unblock };
}

function apply(
  video: HTMLVideoElement,
  state: PlaybackState,
  serverNow: number,
  setAutoplayBlocked: (blocked: boolean) => void,
): void {
  const target = expectedPosition(state, serverNow);
  // While playing, small gaps are left to drift correction; when paused, everyone lands on the same frame.
  const tolerance = state.status === "playing" ? DRIFT_IGNORE_SEC : 0.01;
  if (Math.abs(video.currentTime - target) > tolerance) video.currentTime = target;
  if (state.status === "playing") {
    video.playbackRate = 1;
    video.play().then(
      () => setAutoplayBlocked(false),
      (error: unknown) => {
        // Browsers refuse to start sound until the person has clicked on the page.
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          setAutoplayBlocked(true);
        }
      },
    );
  } else {
    video.pause();
  }
}
