import { useEffect, useState } from "react";
import { expectedPosition, type PlaybackState } from "@backrow/shared";
import type { Player } from "./player";
import type { RoomClient } from "./roomClient";

/** The player counts as at a seek's spot once it is this close. */
const ARRIVED_SEC = 1;
/** Let go of a seek the room never took up (it drops one that lands right after another change). */
const GIVE_UP_MS = 5_000;
/** The spinner stays this long after the picture is back, so back-to-back loads show as one. */
const HIDE_AFTER_MS = 400;

/**
 * What the seek bar and the loading spinner show while this copy moves.
 * pendingSec: a seek this person asked for, held on the seek bar from the click until the room
 * sends it back and the player moves there, so the playhead doesn't jump back while it travels.
 * loading: the picture is on its way, from that click until the player has the new spot, and
 * whenever the movie should be playing (or the room waits) and this copy hasn't got the video there yet.
 */
export function useSeekFeedback(
  player: Player,
  playback: PlaybackState | null,
  client: RoomClient,
): { pendingSec: number | null; loading: boolean; seekStarted: (sec: number) => void } {
  const [pendingSec, setPendingSec] = useState<number | null>(null);
  const [waitingForVideo, setWaitingForVideo] = useState(false);
  const status = playback?.status ?? "idle";

  useEffect(() => {
    const video = player.video;
    if (!video) return;
    let hideTimer: number | undefined;
    const update = () => {
      const due = status === "playing" || status === "waiting";
      const busy =
        video.seeking || (due && video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA && !player.loadedToEnd());
      // Showing is immediate; hiding waits a moment, since the room's follow-up seeks can end one load just as the next begins.
      if (busy) {
        window.clearTimeout(hideTimer);
        hideTimer = undefined;
        setWaitingForVideo(true);
      } else if (hideTimer === undefined) {
        hideTimer = window.setTimeout(() => {
          hideTimer = undefined;
          setWaitingForVideo(false);
        }, HIDE_AFTER_MS);
      }
      setPendingSec((sec) => (sec !== null && Math.abs(video.currentTime - sec) < ARRIVED_SEC ? null : sec));
    };
    const events = ["seeking", "seeked", "waiting", "playing", "canplay", "loadeddata", "timeupdate", "progress", "emptied"];
    for (const name of events) video.addEventListener(name, update);
    update();
    return () => {
      window.clearTimeout(hideTimer);
      for (const name of events) video.removeEventListener(name, update);
    };
  }, [player, status]);

  // Someone else's play, pause, seek or stop that took the room somewhere else wins over this seek.
  useEffect(() => {
    const kind = playback?.lastAction?.kind;
    if (!playback || kind === "wait" || kind === "resume") return;
    const at = expectedPosition(playback, client.serverNow());
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follows a new state from the room
    setPendingSec((sec) => (sec !== null && Math.abs(at - sec) >= ARRIVED_SEC ? null : sec));
  }, [playback, client]);

  useEffect(() => {
    if (pendingSec === null) return;
    const timer = window.setTimeout(() => setPendingSec(null), GIVE_UP_MS);
    return () => window.clearTimeout(timer);
  }, [pendingSec]);

  return { pendingSec, loading: waitingForVideo || pendingSec !== null, seekStarted: setPendingSec };
}
