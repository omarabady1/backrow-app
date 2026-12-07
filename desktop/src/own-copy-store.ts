import { closeSync, openSync } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";

type Callback<T = void> = (error: Error | null, value?: T) => void;

/** What WebTorrent hands a chunk store: its files, laid end to end. */
export interface OwnCopyStoreOptions {
  files: { offset: number; length: number }[];
  length: number;
  /** The person's own copy of one of those files, and which one it is. */
  copyPath: string;
  fileIndex: number;
}

/**
 * A WebTorrent chunk store that reads one file of the torrent from a person's own copy of the
 * movie, wherever it is on their PC. It only ever reads: writes are refused (so WebTorrent can
 * never change the person's file), destroying it never deletes anything, and pieces outside that
 * file aren't there. WebTorrent checks every piece's hash when the store opens, so only the pieces
 * that match the torrent are shared.
 */
export class OwnCopyStore {
  readonly chunkLength: number;
  private readonly start: number;
  private readonly end: number;
  private readonly total: number;
  private handle: Promise<FileHandle> | null;

  constructor(chunkLength: number, opts: OwnCopyStoreOptions) {
    const file = opts.files[opts.fileIndex];
    if (!file) throw new Error("No such file in the torrent");
    this.chunkLength = chunkLength;
    this.start = file.offset;
    this.end = file.offset + file.length;
    this.total = opts.length;
    // Check the file opens before WebTorrent starts on it.
    closeSync(openSync(opts.copyPath, "r"));
    this.handle = open(opts.copyPath, "r");
  }

  get(index: number, opts: { offset?: number; length?: number } | null | Callback<Buffer>, cb?: Callback<Buffer>): void {
    if (typeof opts === "function") return this.get(index, null, opts);
    const done = cb ?? (() => undefined);
    const pieceStart = index * this.chunkLength;
    const pieceLength = Math.min(this.chunkLength, this.total - pieceStart);
    const offset = opts?.offset ?? 0;
    const length = opts?.length ?? pieceLength - offset;
    const from = pieceStart + offset;
    if (!this.handle) return queueMicrotask(() => done(new Error("Store closed")));
    if (from < this.start || from + length > this.end) return queueMicrotask(() => done(new Error("Not in this copy")));
    this.handle
      .then(async (handle) => {
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buffer, 0, length, from - this.start);
        if (bytesRead !== length) throw new Error("The copy is shorter than expected");
        done(null, buffer);
      })
      .catch((error: Error) => done(error));
  }

  put(_index: number, _buffer: Uint8Array, cb?: Callback): void {
    queueMicrotask(() => cb?.(new Error("A person's own copy is never written to")));
  }

  close(cb?: Callback): void {
    const handle = this.handle;
    this.handle = null;
    if (!handle) return queueMicrotask(() => cb?.(null));
    handle
      .then((h) => h.close())
      .then(
        () => cb?.(null),
        () => cb?.(null),
      );
  }

  /** WebTorrent's "destroy" deletes a store's files; this one only closes the person's file. */
  destroy(cb?: Callback): void {
    this.close(cb);
  }
}
