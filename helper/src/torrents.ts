import type { IncomingMessage, ServerResponse } from "node:http";
import { extname } from "node:path";
import parseRange from "range-parser";
import WebTorrent, { type Torrent, type TorrentFile } from "webtorrent";
import parseTorrent, { toMagnetURI, type ParsedTorrent } from "parse-torrent";
import type { FileStatus, TorrentInfo } from "@watchparty/shared";
import type { HelperStore } from "./store.js";
import { HttpError } from "./errors.js";

/** How long to wait for a torrent's file list from peers before giving up. */
const METADATA_TIMEOUT_MS = 90_000;
/** A torrent nobody has asked about for this long is treated as finished with. */
export const IDLE_RELEASE_MS = 2 * 60_000;

const VIDEO_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".mov": "video/quicktime",
  ".vtt": "text/vtt",
};

/**
 * Downloads torrents with WebTorrent and streams their files with seeking.
 * A stream fetches the pieces it needs first, so playback and seeks start quickly,
 * and the rest of the chosen file keeps downloading behind it.
 */
export class TorrentEngine {
  private readonly client: WebTorrent;
  private readonly lastUsed = new Map<string, number>();

  constructor(
    private readonly store: HelperStore,
    /** Called when a party's download waits for a keep-or-delete answer. */
    private readonly onEnded: (name: string) => void,
  ) {
    this.client = new WebTorrent({ uploadLimit: this.uploadBytesPerSec() });
  }

  applySettings(): void {
    this.client.throttleUpload(this.uploadBytesPerSec());
  }

  /** Adds a torrent (magnet link or .torrent bytes) and waits for its file list. */
  async add(source: string | Uint8Array): Promise<TorrentInfo> {
    let parsed: ParsedTorrent;
    try {
      parsed = await parseTorrent(source);
    } catch {
      throw new HttpError(400, "That isn't a valid magnet link or .torrent file");
    }
    const torrent =
      (await this.client.get(parsed.infoHash)) ??
      this.client.add(source, { path: this.store.downloadDir(parsed.infoHash), deselect: true });
    await this.whenReady(torrent);
    await this.store.markActive(torrent.infoHash, torrent.name);
    this.touch(torrent.infoHash);
    return {
      infoHash: torrent.infoHash,
      name: torrent.name,
      // Keep the trackers and web seeds (servers that also host the files), so friends'
      // helpers find the torrent as quickly as the host's did.
      magnet:
        typeof source === "string"
          ? source
          : toMagnetURI({
              infoHash: parsed.infoHash,
              name: torrent.name,
              announce: parsed.announce ?? [],
              urlList: parsed.urlList ?? [],
            }),
      files: torrent.files.map((f, index) => ({ index, name: f.path, length: f.length })),
    };
  }

  async status(infoHash: string, index: number): Promise<FileStatus> {
    const { torrent, file } = await this.file(infoHash, index);
    return {
      downloadBps: torrent.downloadSpeed,
      uploadBps: torrent.uploadSpeed,
      progress: file.progress,
      peers: torrent.numPeers,
    };
  }

  /** Serves one file with HTTP range support, for the browser's video player. */
  async stream(req: IncomingMessage, res: ServerResponse, infoHash: string, index: number): Promise<void> {
    const { file } = await this.file(infoHash, index);
    const type = VIDEO_TYPES[extname(file.name).toLowerCase()] ?? "application/octet-stream";
    let start = 0;
    let end = file.length - 1;
    const header = req.headers.range;
    if (header) {
      const ranges = parseRange(file.length, header);
      if (ranges === -1) {
        res.writeHead(416, { "content-range": `bytes */${file.length}` }).end();
        return;
      }
      if (ranges !== -2 && ranges[0]) ({ start, end } = ranges[0]);
    }
    res.writeHead(header ? 206 : 200, {
      "content-type": type,
      "accept-ranges": "bytes",
      "content-length": end - start + 1,
      ...(header && { "content-range": `bytes ${start}-${end}/${file.length}` }),
    });
    if (req.method === "HEAD" || file.length === 0) return void res.end();

    let remaining = end - start + 1;
    let closed = false;
    res.on("close", () => (closed = true));
    const chunks = file[Symbol.asyncIterator]({ start, end });
    try {
      for await (const chunk of chunks) {
        if (closed) break;
        const part = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
        remaining -= part.length;
        this.touch(infoHash);
        if (!res.write(part)) await new Promise((resolve) => res.once("drain", resolve).once("close", resolve));
        if (remaining <= 0) break;
      }
    } catch {
      // The torrent was removed mid-stream; just end the response.
    } finally {
      await chunks.return?.();
      res.end();
    }
  }

  /** The party is over for this torrent: stop sharing it and ask what to do with the file. */
  async release(infoHash: string): Promise<void> {
    const torrent = await this.client.get(infoHash);
    this.lastUsed.delete(infoHash);
    if (!torrent) return;
    const downloaded = torrent.downloaded;
    await this.client.remove(infoHash, { destroyStore: false });
    const pending = await this.store.markEnded(infoHash, downloaded);
    if (pending) this.onEnded(pending.name);
  }

  /** Releases torrents nobody has used for a while (the tab closed, or the party ended). */
  async releaseIdle(now = Date.now()): Promise<void> {
    for (const torrent of [...this.client.torrents]) {
      if (now - (this.lastUsed.get(torrent.infoHash) ?? 0) > IDLE_RELEASE_MS) {
        await this.release(torrent.infoHash);
      }
    }
  }

  async isActive(infoHash: string): Promise<boolean> {
    return (await this.client.get(infoHash)) !== null;
  }

  destroy(): Promise<void> {
    return new Promise((resolve) => this.client.destroy(() => resolve()));
  }

  private async file(infoHash: string, index: number): Promise<{ torrent: Torrent; file: TorrentFile }> {
    const torrent = await this.client.get(infoHash);
    if (!torrent) throw new HttpError(404, "That torrent isn't loaded in the helper");
    await this.whenReady(torrent);
    const file = torrent.files[index];
    if (!file) throw new HttpError(404, "No such file in that torrent");
    // Download the whole chosen file in the background; streams still jump the queue.
    file.select();
    this.touch(infoHash);
    return { torrent, file };
  }

  private touch(infoHash: string): void {
    this.lastUsed.set(infoHash, Date.now());
  }

  private whenReady(torrent: Torrent): Promise<void> {
    if (torrent.ready) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        void this.client.remove(torrent.infoHash, { destroyStore: true });
        reject(new HttpError(504, "Couldn't find anyone sharing this torrent. Check it has seeders."));
      }, METADATA_TIMEOUT_MS);
      const onReady = () => {
        cleanup();
        resolve();
      };
      const onError = (error: Error) => {
        cleanup();
        reject(new HttpError(502, error.message));
      };
      const cleanup = () => {
        clearTimeout(timer);
        torrent.off("ready", onReady);
        torrent.off("error", onError);
      };
      torrent.on("ready", onReady);
      torrent.on("error", onError);
    });
  }

  private uploadBytesPerSec(): number {
    // At least 1 KB/s: a cap of zero stops magnet links from working at all.
    return Math.max(1, this.store.settings.uploadLimitKBps) * 1024;
  }
}
