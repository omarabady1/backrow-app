import { useEffect, useState, type RefObject } from "react";
import type { PlaybackSource } from "@watchparty/shared";
import { addMagnet, fileStatus, release, torrentStreamUrl } from "./helperClient";
import type { HelperState } from "./useHelper";
import type { RoomClient } from "./roomClient";
import { bufferedAhead } from "./useVideoSync";

const STATS_INTERVAL_MS = 2000;

export type TorrentSourceState =
  | { status: "none" }
  | { status: "preparing" }
  | { status: "ready"; url: string }
  | { status: "error"; error: string };

/**
 * For a torrent source: has this PC's helper join the torrent, gives the local stream URL,
 * reports download stats to the room, and tells the helper when the room moves on.
 */
export function useTorrentSource(
  source: PlaybackSource | null,
  helper: HelperState,
  client: RoomClient,
  videoRef: RefObject<HTMLVideoElement | null>,
): TorrentSourceState {
  const torrent = source?.kind === "torrent" ? source : null;
  const infoHash = torrent?.infoHash ?? null;
  const magnet = torrent?.magnet ?? null;
  const fileIndex = torrent?.fileIndex ?? null;
  const helperReady = helper.status === "ready";
  const [state, setState] = useState<TorrentSourceState>({ status: "none" });

  useEffect(() => {
    if (!infoHash || !magnet || fileIndex === null || !helperReady) return;
    let cancelled = false;
    let statsTimer: number | undefined;
    // Reset through a callback-free path: these updates come from the helper's answers.
    Promise.resolve().then(() => !cancelled && setState({ status: "preparing" }));

    addMagnet(magnet).then(
      () => {
        if (cancelled) return;
        setState({ status: "ready", url: torrentStreamUrl(infoHash, fileIndex) });
        statsTimer = window.setInterval(() => {
          fileStatus(infoHash, fileIndex).then(
            (s) => {
              const video = videoRef.current;
              client.send({
                type: "stats",
                stats: { ...s, bufferedSec: video ? Math.round(bufferedAhead(video)) : 0 },
              });
            },
            () => undefined,
          );
        }, STATS_INTERVAL_MS);
      },
      (error: unknown) => {
        if (!cancelled) setState({ status: "error", error: error instanceof Error ? error.message : String(error) });
      },
    );

    return () => {
      cancelled = true;
      window.clearInterval(statsTimer);
      client.send({ type: "stats", stats: null });
      // The room moved on (new video, left the room): stop sharing; the helper asks about keeping it.
      void release(infoHash).catch(() => undefined);
    };
  }, [infoHash, magnet, fileIndex, helperReady, client, videoRef]);

  if (!torrent) return { status: "none" };
  return state;
}
