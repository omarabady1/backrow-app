import { useEffect, useState } from "react";
import {
  choosePlayMode,
  convertUrl,
  inBrowserContainer,
  mediaSourceType,
  streamUrl,
  type MediaInfo,
  type PlaybackSource,
} from "@backrow/shared";
import { backrow } from "./desktop";
import type { Player, PlayerMedia } from "./player";
import type { RoomClient } from "./roomClient";

const STATS_INTERVAL_MS = 2000;
/** Reading an MKV's details waits on the torrent; each try runs until the app gives up on it. */
const READ_RETRY_MS = 3000;
const READ_GIVE_UP_MS = 20 * 60_000;
/** A magnet link needs the file list from someone sharing it; each try waits 90 s, and the app keeps trying this long. */
const FIND_GIVE_UP_MS = 15 * 60_000;

export type TorrentSourceState =
  | { status: "none" }
  /**
   * reading: joined the torrent; waiting for enough of the file to work out how to play it.
   * stillLooking: a try to find people sharing it timed out, and the app is trying again.
   */
  | { status: "preparing"; reading: boolean; stillLooking: boolean }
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
    Promise.resolve().then(() => !cancelled && setState({ status: "preparing", reading: false, stillLooking: false }));

    (async () => {
      const started = Date.now();
      for (;;) {
        try {
          await api.addTorrent(magnet);
          break;
        } catch (error) {
          // Friends join by magnet link, which needs the file list from someone sharing the movie.
          // That can take longer than one try on a quiet torrent, so keep looking.
          const notFound = error instanceof Error && error.message.includes("Couldn't find anyone sharing");
          if (cancelled) return;
          if (!notFound || Date.now() - started > FIND_GIVE_UP_MS) throw error;
          setState({ status: "preparing", reading: false, stillLooking: true });
        }
      }
      if (cancelled) return;
      setState({ status: "preparing", reading: true, stillLooking: false });
      // From here the room sees how far this download is, also while the file is being read.
      statsTimer = window.setInterval(() => {
        api.fileStatus(infoHash, fileIndex).then(
          ({ downloadBps, uploadBps, progress, peers }) =>
            client.send({
              type: "stats",
              stats: { downloadBps, uploadBps, progress, peers, bufferedSec: Math.round(player.bufferedAhead()) },
            }),
          () => undefined,
        );
      }, STATS_INTERVAL_MS);
      const { media, info } = await playMedia(infoHash, fileIndex, fileName, () => cancelled);
      if (cancelled) return;
      setState({ status: "ready", media, info });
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
  isCancelled: () => boolean,
): Promise<{ media: PlayerMedia; info: MediaInfo | null }> {
  const direct: PlayerMedia = { kind: "direct", url: streamUrl(infoHash, fileIndex) };
  const info = await readInfo(infoHash, fileIndex, fileName, isCancelled);
  // No converter, or an MP4 FFmpeg couldn't read: try playing it as it is.
  if (!info) return { media: direct, info: null };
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

/**
 * What's inside the file. FFmpeg reads the start and end of the file, which can take a while on a
 * slow torrent, and a try that runs out of time fails. An MP4 or WebM may still play as it is
 * then, but an MKV or AVI never will, so for those keep trying while more downloads.
 */
async function readInfo(
  infoHash: string,
  fileIndex: number,
  fileName: string,
  isCancelled: () => boolean,
): Promise<MediaInfo | null> {
  const started = Date.now();
  for (;;) {
    try {
      return await backrow!.mediaInfo(infoHash, fileIndex);
    } catch (error) {
      const noConverter = error instanceof Error && error.message.includes("can't read video files");
      if (noConverter || inBrowserContainer(fileName) || isCancelled()) return null;
      if (Date.now() - started > READ_GIVE_UP_MS) {
        throw new Error("Couldn't read this video file. Too few people may be sharing it; try another torrent.", {
          cause: error,
        });
      }
      await new Promise((resolve) => window.setTimeout(resolve, READ_RETRY_MS));
    }
  }
}

/** Whether this PC's graphics hardware decodes this HEVC video (Main or Main 10). */
function canPlayHevc(info: MediaInfo): boolean {
  if (info.video?.codec !== "hevc") return false;
  const codec = info.video.profile === "Main 10" ? "hvc1.2.4.L153.B0" : "hvc1.1.6.L153.B0";
  return MediaSource.isTypeSupported(`video/mp4; codecs="${codec}"`);
}
