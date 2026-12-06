// The WatchParty Helper's local HTTP API, used by the web app on the same PC.

/** The helper listens only on this machine, at this port. */
export const HELPER_HOST = "127.0.0.1";
export const HELPER_PORT = 47800;
export const HELPER_ORIGIN = `http://${HELPER_HOST}:${HELPER_PORT}`;

/** Sites allowed to use the helper. Anything else is refused, so other websites can't drive it. */
export const SITE_ORIGINS = [
  "https://watchparty.omarabady44.workers.dev",
  // Local development.
  "http://localhost:5173",
  "http://localhost:8790",
  "http://127.0.0.1:8790",
];

export interface HelperHealth {
  app: "watchparty-helper";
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
