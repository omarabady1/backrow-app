import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, readFile, rename, stat, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { Readable } from "node:stream";
import parseRange from "range-parser";
import type { LocalFileInfo } from "@backrow/shared";
import { HttpError } from "./errors.js";

interface Entry {
  path: string;
  size: number;
  mtimeMs: number;
}

const TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".mov": "video/quicktime",
  ".avi": "video/x-msvideo",
};

/** The most picked files remembered; the oldest go first. */
const MAX_FILES = 200;

/**
 * Movies people picked from their own PC to watch in a party. The window only ever sees an id
 * (40 hex digits, like a torrent's, so the player, converter and subtitles address both the same
 * way, with file number 0); the path stays here, chosen in Windows' own file picker. These files
 * are only ever read: never written to, moved or deleted.
 */
export class LocalFiles {
  private constructor(
    private readonly file: string,
    private readonly entries: Map<string, Entry>,
  ) {}

  static async open(dataDir: string): Promise<LocalFiles> {
    const file = join(dataDir, "local-files.json");
    const entries = new Map<string, Entry>();
    try {
      const saved = JSON.parse(await readFile(file, "utf8")) as Record<string, Entry>;
      for (const [id, e] of Object.entries(saved)) {
        if (isId(id) && typeof e?.path === "string" && Number.isFinite(e.size) && Number.isFinite(e.mtimeMs)) entries.set(id, e);
      }
    } catch {
      // None picked yet.
    }
    return new LocalFiles(file, entries);
  }

  /** Remembers a file the person picked and gives it an id. */
  async add(path: string): Promise<LocalFileInfo> {
    const s = await stat(path).catch(() => null);
    if (!s?.isFile()) throw new HttpError(404, "That file isn't there");
    const entry: Entry = { path, size: s.size, mtimeMs: s.mtimeMs };
    // The same file, unchanged, always gets the same id.
    const id = createHash("sha1").update(`backrow-local\0${path}\0${s.size}\0${s.mtimeMs}`).digest("hex");
    this.entries.delete(id);
    this.entries.set(id, entry);
    while (this.entries.size > MAX_FILES) this.entries.delete(this.entries.keys().next().value!);
    await this.save();
    return { id, name: basename(path), size: s.size };
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  /** A picked file, if it's still there and unchanged. */
  async info(id: string): Promise<LocalFileInfo | null> {
    const entry = this.entries.get(id);
    if (!entry || !(await unchanged(entry))) return null;
    return { id, name: basename(entry.path), size: entry.size };
  }

  /** The file on disk, for FFmpeg to read directly. */
  async path(id: string): Promise<string> {
    return (await this.checked(id)).path;
  }

  /** The file with HTTP range support, for the video player. */
  async stream(id: string, range: string | null, method = "GET"): Promise<Response> {
    const entry = await this.checked(id);
    const size = entry.size;
    let start = 0;
    let end = size - 1;
    if (range) {
      const ranges = parseRange(size, range);
      if (ranges === -1) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
      if (ranges !== -2 && ranges[0]) ({ start, end } = ranges[0]);
    }
    const headers = {
      "content-type": TYPES[extname(entry.path).toLowerCase()] ?? "application/octet-stream",
      "accept-ranges": "bytes",
      "content-length": String(end - start + 1),
      ...(range && { "content-range": `bytes ${start}-${end}/${size}` }),
    };
    const status = range ? 206 : 200;
    if (method === "HEAD" || size === 0) return new Response(null, { status, headers });
    const body = Readable.toWeb(createReadStream(entry.path, { start, end })) as ReadableStream<Uint8Array>;
    return new Response(body, { status, headers });
  }

  /** length bytes from start (fewer at the end), and the file's length. */
  async readBytes(id: string, start: number, length: number): Promise<{ bytes: Buffer; fileLength: number }> {
    const entry = await this.checked(id);
    const handle = await open(entry.path, "r");
    try {
      const bytes = Buffer.alloc(Math.max(0, Math.min(length, entry.size - start)));
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, start);
      return { bytes: bytes.subarray(0, bytesRead), fileLength: entry.size };
    } finally {
      await handle.close();
    }
  }

  private async checked(id: string): Promise<Entry> {
    const entry = this.entries.get(id);
    if (!entry) throw new HttpError(404, "BackRow doesn't know that file");
    if (!(await unchanged(entry))) throw new HttpError(404, "That movie file was moved or changed. Pick it again.");
    return entry;
  }

  private async save(): Promise<void> {
    await mkdir(join(this.file, ".."), { recursive: true });
    await writeFile(`${this.file}.tmp`, JSON.stringify(Object.fromEntries(this.entries), null, 2));
    await rename(`${this.file}.tmp`, this.file);
  }
}

export function isId(value: string): boolean {
  return /^[0-9a-f]{40}$/.test(value);
}

async function unchanged(entry: Entry): Promise<boolean> {
  const s = await stat(entry.path).catch(() => null);
  return Boolean(s?.isFile() && s.size === entry.size && s.mtimeMs === entry.mtimeMs);
}
