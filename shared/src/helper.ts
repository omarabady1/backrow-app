// The BackRow Helper's local HTTP API, used by the web app on the same PC.

/** The helper listens only on this machine, at this port. */
export const HELPER_HOST = "127.0.0.1";
export const HELPER_PORT = 47800;
export const HELPER_ORIGIN = `http://${HELPER_HOST}:${HELPER_PORT}`;

/** Sites allowed to use the helper. Anything else is refused, so other websites can't drive it. */
export const SITE_ORIGINS = [
  "https://backrow.omarabady44.workers.dev",
  // Local development.
  "http://localhost:5173",
  "http://localhost:8790",
  "http://127.0.0.1:8790",
];

export interface HelperHealth {
  app: "backrow-helper";
  version: string;
}

/** POST /pair: a token for this browser session; stream URLs and API calls carry it. */
export interface PairResponse {
  token: string;
}

export interface TorrentFileInfo {
  index: number;
  name: string;
  length: number;
}

/** POST /torrents { source: magnet link or base64 .torrent } */
export interface TorrentInfo {
  infoHash: string;
  name: string;
  /** A magnet link that includes the trackers, to share with the room. */
  magnet: string;
  files: TorrentFileInfo[];
}

/** GET /torrents/:infoHash/files/:index/status */
export interface FileStatus {
  downloadBps: number;
  uploadBps: number;
  progress: number;
  peers: number;
}

export type DownloadState = "active" | "pending" | "kept";

/** One downloaded torrent the helper knows about. */
export interface DownloadEntry {
  infoHash: string;
  name: string;
  state: DownloadState;
  sizeBytes: number;
  /** When the party ended (ms). */
  endedAt: number | null;
  /** For pending downloads: when it's deleted unless kept (ms). */
  deleteAt: number | null;
}

export interface HelperSettings {
  /** Upload cap in KB/s. BitTorrent needs a little upload to work well, so 0 isn't allowed. */
  uploadLimitKBps: number;
  /** Keep every download without asking. */
  alwaysKeep: boolean;
  startWithWindows: boolean;
}

export const DEFAULT_HELPER_SETTINGS: HelperSettings = {
  uploadLimitKBps: 50,
  alwaysKeep: false,
  startWithWindows: false,
};

/** Unanswered keep-or-delete questions are answered "delete" after this long. */
export const PENDING_DELETE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

export function streamUrl(infoHash: string, fileIndex: number, token: string): string {
  return `${HELPER_ORIGIN}/stream/${infoHash}/${fileIndex}?token=${encodeURIComponent(token)}`;
}

/** GET /torrents/:infoHash/files/:index/media: what's inside a video file, read by FFmpeg. */
export interface MediaInfo {
  /** Null when the helper has no FFmpeg; then only files the browser plays as they are work. */
  durationSec: number | null;
  /** FFmpeg's codec names, such as h264, hevc, aac, eac3. */
  video: { codec: string; profile: string | null } | null;
  audio: { index: number; codec: string; language: string | null; isDefault: boolean }[];
}

/** How the browser plays a file: as it is, or through the helper's converter. */
export type PlayMode = { kind: "direct" } | { kind: "convert"; video: ConvertVideo };

/** copy keeps the video as it is (only the container changes); h264 re-encodes it. */
export type ConvertVideo = "copy" | "h264";

/** Audio codecs Chrome and Edge play inside MP4 and WebM. */
export const BROWSER_AUDIO = ["aac", "mp3", "opus", "vorbis", "flac"];
/** Video codecs Chrome and Edge always play. HEVC depends on the PC's graphics hardware. */
export const BROWSER_VIDEO = ["h264", "vp8", "vp9", "av1"];
const BROWSER_CONTAINERS = [".mp4", ".m4v", ".webm"];

/**
 * Picks how to play a file. Files in MP4 or WebM with codecs the browser knows play as they are;
 * anything else (MKV, AVI, AC-3 or DTS sound) goes through FFmpeg, which only re-encodes the
 * video when the browser can't decode it.
 */
export function choosePlayMode(fileName: string, media: MediaInfo, canPlayHevc: boolean): PlayMode {
  const videoOk = (codec: string) => BROWSER_VIDEO.includes(codec) || (codec === "hevc" && canPlayHevc);
  const ext = fileName.slice(fileName.lastIndexOf(".")).toLowerCase();
  const audio = media.audio.find((a) => a.isDefault) ?? media.audio[0];
  const direct =
    BROWSER_CONTAINERS.includes(ext) &&
    (!media.video || videoOk(media.video.codec)) &&
    (!audio || BROWSER_AUDIO.includes(audio.codec));
  if (direct || media.durationSec === null) return { kind: "direct" };
  return { kind: "convert", video: !media.video || videoOk(media.video.codec) ? "copy" : "h264" };
}

/** The helper's converted stream, starting at startSec of the file. */
export function convertUrl(
  infoHash: string,
  fileIndex: number,
  token: string,
  startSec: number,
  video: ConvertVideo,
): string {
  const query = new URLSearchParams({ start: startSec.toFixed(3), video, token });
  return `${HELPER_ORIGIN}/convert/${infoHash}/${fileIndex}?${query}`;
}
