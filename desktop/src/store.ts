import { cp, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  DEFAULT_SETTINGS,
  PENDING_DELETE_AFTER_MS,
  type DownloadEntry,
  type AppSettings,
} from "@backrow/shared";

interface SavedData {
  settings: AppSettings;
  downloads: DownloadEntry[];
}

/** Folders inside the movies folder: parties download into Temp, and kept movies move to Kept. */
export const TEMP_FOLDER = "Temp";
export const KEPT_FOLDER = "Kept";

/**
 * The app's settings and the list of downloads, kept in backrow.json in its data folder.
 * Each torrent downloads into <movies folder>/Temp/<infoHash>. When a party ends, a download is
 * kept (with "always keep" on) or waits for a keep-or-delete answer, and is deleted after 7 days
 * without one. A kept download moves to <movies folder>/Kept/<its name>.
 */
export class DownloadStore {
  private constructor(
    readonly dataDir: string,
    /** The movies folder until the person picks one. */
    readonly defaultFolder: string,
    private data: SavedData,
  ) {}

  static async open(dataDir: string, defaultFolder: string): Promise<DownloadStore> {
    await mkdir(dataDir, { recursive: true });
    let data: SavedData = { settings: { ...DEFAULT_SETTINGS }, downloads: [] };
    try {
      const saved = JSON.parse(await readFile(join(dataDir, "backrow.json"), "utf8")) as Partial<SavedData>;
      data = {
        settings: { ...DEFAULT_SETTINGS, ...saved.settings },
        downloads: Array.isArray(saved.downloads) ? saved.downloads : [],
      };
    } catch {
      // First run, or an unreadable file: start fresh.
    }
    // Downloads from before the movies folder existed stay where they are.
    for (const entry of data.downloads) {
      entry.dir ??= join(dataDir, "downloads", entry.infoHash);
      entry.inKept ??= false;
    }
    const store = new DownloadStore(dataDir, defaultFolder, data);
    // A download still "active" means the app stopped mid-party; that party has ended.
    for (const entry of data.downloads) if (entry.state === "active") await store.end(entry, Date.now());
    await store.save();
    return store;
  }

  get settings(): AppSettings {
    return this.data.settings;
  }

  get downloads(): readonly DownloadEntry[] {
    return this.data.downloads;
  }

  /** Where movies go: the folder the person picked, or the suggested one until they pick. */
  get folder(): string {
    return this.data.settings.downloadFolder ?? this.defaultFolder;
  }

  downloadDir(infoHash: string): string {
    return this.find(infoHash)?.dir ?? join(this.folder, TEMP_FOLDER, infoHash);
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    if (patch.downloadFolder) {
      // Check the folder can be used before saving it.
      await mkdir(join(patch.downloadFolder, TEMP_FOLDER), { recursive: true });
      await mkdir(join(patch.downloadFolder, KEPT_FOLDER), { recursive: true });
    }
    this.data.settings = { ...this.data.settings, ...patch };
    await this.save();
    return this.data.settings;
  }

  /** A party started using this torrent. */
  async markActive(infoHash: string, name: string): Promise<void> {
    const entry = this.find(infoHash);
    if (entry) {
      Object.assign(entry, { name, state: "active", endedAt: null, deleteAt: null });
    } else {
      this.data.downloads.push({
        infoHash,
        name,
        state: "active",
        sizeBytes: 0,
        endedAt: null,
        deleteAt: null,
        dir: this.downloadDir(infoHash),
        inKept: false,
      });
    }
    await this.save();
  }

  /**
   * The party using this torrent ended. Returns the entry if it now waits for a keep-or-delete
   * answer, or null when it was kept automatically or had nothing worth keeping.
   */
  async markEnded(infoHash: string, downloadedBytes: number, now = Date.now()): Promise<DownloadEntry | null> {
    const entry = this.find(infoHash);
    if (!entry || entry.state !== "active") return null;
    entry.sizeBytes = downloadedBytes;
    if (downloadedBytes === 0 && !entry.inKept) {
      await this.remove(infoHash);
      return null;
    }
    await this.end(entry, now);
    await this.save();
    // end() changed the state; re-read it rather than trust the narrowing above.
    return (entry.state as DownloadEntry["state"]) === "pending" ? entry : null;
  }

  /**
   * The person's answer: keep the file (it moves to the Kept folder), or delete it now.
   * Returns a problem worth telling them about, such as a kept movie that couldn't be moved.
   */
  async decide(infoHash: string, keep: boolean): Promise<string | null> {
    const entry = this.find(infoHash);
    if (!entry || entry.state === "active") return null;
    if (!keep) {
      await this.remove(infoHash);
      return null;
    }
    Object.assign(entry, { state: "kept", deleteAt: null });
    const problem = await this.moveToKept(entry);
    await this.save();
    return problem;
  }

  /**
   * The person watches their own copy instead: delete what was downloaded of this torrent, unless
   * it was kept (then it stays, as it is).
   */
  async discard(infoHash: string): Promise<void> {
    const entry = this.find(infoHash);
    if (!entry || entry.inKept || entry.state === "kept") return;
    await this.remove(infoHash);
  }

  /** Deletes pending downloads nobody answered for. Returns how many were deleted. */
  async sweep(now = Date.now()): Promise<number> {
    const expired = this.data.downloads.filter(
      (e) => e.state === "pending" && e.deleteAt !== null && e.deleteAt <= now,
    );
    for (const entry of expired) await this.remove(entry.infoHash);
    return expired.length;
  }

  private async end(entry: DownloadEntry, now: number): Promise<void> {
    entry.endedAt = now;
    // A movie kept before stays kept when it's watched again.
    if (this.data.settings.alwaysKeep || entry.inKept) {
      entry.state = "kept";
      entry.deleteAt = null;
      await this.moveToKept(entry);
    } else {
      entry.state = "pending";
      entry.deleteAt = now + PENDING_DELETE_AFTER_MS;
    }
  }

  /**
   * Moves a kept download from Temp to Kept/<its name>. If it can't be moved (a file still in
   * use), it stays where it is, still kept, and the reason is returned.
   */
  private async moveToKept(entry: DownloadEntry): Promise<string | null> {
    if (entry.inKept) return null;
    const keptDir = join(this.folder, KEPT_FOLDER);
    try {
      await mkdir(keptDir, { recursive: true });
      const target = await freePath(join(keptDir, folderName(entry.name)));
      if (await exists(entry.dir)) {
        try {
          await rename(entry.dir, target);
        } catch {
          // On another drive (the movies folder changed since): copy, then delete the original.
          await cp(entry.dir, target, { recursive: true });
          await rm(entry.dir, { recursive: true, force: true });
        }
      }
      entry.dir = target;
      entry.inKept = true;
      return null;
    } catch (error) {
      return `Kept, but couldn't move it to the Kept folder: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  private find(infoHash: string): DownloadEntry | undefined {
    return this.data.downloads.find((e) => e.infoHash === infoHash);
  }

  private async remove(infoHash: string): Promise<void> {
    await rm(this.downloadDir(infoHash), { recursive: true, force: true });
    this.data.downloads = this.data.downloads.filter((e) => e.infoHash !== infoHash);
    await this.save();
  }

  private async save(): Promise<void> {
    const file = join(this.dataDir, "backrow.json");
    await writeFile(`${file}.tmp`, JSON.stringify(this.data, null, 2));
    await rename(`${file}.tmp`, file);
  }
}

const exists = (path: string) => stat(path).then(() => true, () => false);

/** A folder name for a kept movie: its name without the video extension, safe on Windows. */
export function folderName(name: string): string {
  const clean = [...name.replace(/\.(mkv|mp4|m4v|webm|avi|mov)$/i, "")]
    .map((c) => (c.charCodeAt(0) < 32 || '<>:"/\\|?*'.includes(c) ? " " : c))
    .join("")
    .replace(/\s+/g, " ")
    .slice(0, 120)
    .replace(/[. ]+$/, "")
    .trim();
  return clean || "Movie";
}

/** path, or path (2), path (3)… whichever doesn't exist yet. */
async function freePath(path: string): Promise<string> {
  if (!(await exists(path))) return path;
  for (let n = 2; ; n++) {
    const candidate = `${path} (${n})`;
    if (!(await exists(candidate))) return candidate;
  }
}
