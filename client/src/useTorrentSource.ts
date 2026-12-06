import { useEffect, useState } from "react";
import {
  choosePlayMode,
  convertUrl,
  mediaSourceType,
  streamUrl,
  type MediaInfo,
  type PlaybackSource,
} from "@backrow/shared";
import { backrow } from "./desktop";
import type { Player, PlayerMedia } from "./player";
import type { RoomClient } from "./roomClient";

const STATS_INTERVAL_MS = 2000;

export type TorrentSourceState =
  | { status: "none" }
  | { status: "preparing" }
  /** info is null when FFmpeg couldn't read the file (it then plays as it is). */
  | { status: "ready"; media: PlayerMedia; info: MediaInfo | null }
  | { status: "error"; error: string };

/**
 * For a torrent source: has the app join the torrent, works out how this PC plays the file
 * (as it is, or converted), reports download stats to the room, and lets the torrent go when
 * the room moves on.
 */
export function useTorrentSource(source: PlaybackSource | null, client: RoomClient, player: Player): TorrentSourceState {
  const torrent = source?.kind === "torrent" ? source : null;
  const infoHash = torrent?.infoHash ?? null;
  const magnet = torrent?.magnet ?? null;
  const fileIndex = torrent?.fileIndex ?? null;
  const fileName = torrent?.fileName ?? null;
  const [state, setState] = useState<TorrentSourceState>({ status: "none" });

  useEffect(() => {
    if (!infoHash || !magnet || fileIndex === null || !fileName || !backrow) return;
    const api = backrow;
    let cancelled = false;
    let statsTimer: number | undefined;
    // These updates come from the app's answers, so set them outside the effect's own run.
    Promise.resolve().then(() => !cancelled && setState({ status: "preparing" }));

    (async () => {
      await api.addTorrent(magnet);
      const { media, info } = await playMedia(infoHash, fileIndex, fileName);
      if (cancelled) return;
      setState({ status: "ready", media, info });
      statsTimer = window.setInterval(() => {
        api.fileStatus(infoHash, fileIndex).then(
          (s) => client.send({ type: "stats", stats: { ...s, bufferedSec: Math.round(player.bufferedAhead()) } }),
          () => undefined,
        );
      }, STATS_INTERVAL_MS);
    })().catch((error: unknown) => {
      if (!cancelled) setState({ status: "error", error: error instanceof Error ? error.message : String(error) });
    });

    return () => {
      cancelled = true;
      window.clearInterval(statsTimer);
      client.send({ type: "stats", stats: null });
      // The room moved on (new video, left the room): stop sharing; the app asks about keeping it.
      void api.release(infoHash).catch(() => undefined);
    };
  }, [infoHash, magnet, fileIndex, fileName, client, player]);

  if (!torrent) return { status: "none" };
  if (!backrow) return { status: "error", error: "Torrents play in the BackRow app." };
  return state;
}

/** How this PC plays the file: straight from the torrent, or through the converter. */
async function playMedia(
  infoHash: string,
  fileIndex: number,
  fileName: string,
): Promise<{ media: PlayerMedia; info: MediaInfo | null }> {
  const direct: PlayerMedia = { kind: "direct", url: streamUrl(infoHash, fileIndex) };
  let info: MediaInfo;
  try {
    info = await backrow!.mediaInfo(infoHash, fileIndex);
  } catch {
    // No converter, or FFmpeg couldn't read it: try playing it as it is.
    return { media: direct, info: null };
  }
  const mode = choosePlayMode(fileName, info, canPlayHevc(info));
  if (mode.kind === "direct" || info.durationSec === null) return { media: direct, info };
  return {
    media: {
      kind: "convert",
      key: `${infoHash}/${fileIndex}`,
      url: (start) => convertUrl(infoHash, fileIndex, start, mode.video),
      type: mediaSourceType(info, mode.video),
      durationSec: info.durationSec,
    },
    info,
  };
}

/** Whether this PC's graphics hardware decodes this HEVC video (Main or Main 10). */
function canPlayHevc(info: MediaInfo): boolean {
  if (info.video?.codec !== "hevc") return false;
  const codec = info.video.profile === "Main 10" ? "hvc1.2.4.L153.B0" : "hvc1.1.6.L153.B0";
  return MediaSource.isTypeSupported(`video/mp4; codecs="${codec}"`);
}
