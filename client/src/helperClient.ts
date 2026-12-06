import {
  HELPER_ORIGIN,
  streamUrl,
  type FileStatus,
  type HelperHealth,
  type PairResponse,
  type TorrentInfo,
} from "@watchparty/shared";

/** Where friends download the helper: the latest release of a public downloads-only repo. */
export const HELPER_DOWNLOAD_URL =
  "https://github.com/omarabady1/watchparty-helper/releases/latest/download/WatchPartyHelper.exe";

let token: string | null = null;

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${HELPER_ORIGIN}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(token && { authorization: `Bearer ${token}` }),
    },
  });
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Helper said ${res.status}`);
  return body;
}

/**
 * Checks the helper is running and pairs with it. The first call may make Chrome or Edge ask
 * to let this site reach apps on this PC; the helper only works once the person allows it.
 */
export async function connectHelper(): Promise<HelperHealth> {
  const health = await call<HelperHealth>("/health", { signal: AbortSignal.timeout(3000) });
  token = (await call<PairResponse>("/pair", { method: "POST" })).token;
  return health;
}

export function addMagnet(magnet: string): Promise<TorrentInfo> {
  return call("/torrents", { method: "POST", body: JSON.stringify({ magnet }) });
}

export async function addTorrentFile(file: File): Promise<TorrentInfo> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return call("/torrents", { method: "POST", body: JSON.stringify({ torrentFile: btoa(binary) }) });
}

export function fileStatus(infoHash: string, fileIndex: number): Promise<FileStatus> {
  return call(`/torrents/${infoHash}/files/${fileIndex}/status`);
}

export function release(infoHash: string): Promise<unknown> {
  return call(`/torrents/${infoHash}/release`, { method: "POST", keepalive: true });
}

export function decide(infoHash: string, keep: boolean): Promise<unknown> {
  return call(`/downloads/${infoHash}`, { method: "POST", body: JSON.stringify({ keep }) });
}

export function torrentStreamUrl(infoHash: string, fileIndex: number): string {
  if (!token) throw new Error("Not paired with the helper");
  return streamUrl(infoHash, fileIndex, token);
}
