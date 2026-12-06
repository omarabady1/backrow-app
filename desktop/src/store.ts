import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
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

/**
 * The app's settings and the list of downloads, kept in backrow.json in its data folder.
 * Each torrent downloads into downloads/<infoHash>. When a party ends, a download is kept
 * (with "always keep" on) or waits for a keep-or-delete answer, and is deleted after 7 days without one.
 */
export class DownloadStore {
  private constructor(
    readonly dataDir: string,
    private data: SavedData,
  ) {}

  static async open(dataDir: string): Promise<DownloadStore> {
    await mkdir(join(dataDir, "downloads"), { recursive: true });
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
    const store = new DownloadStore(dataDir, data);
    // A download still "active" means the app stopped mid-party; that party has ended.
    for (const entry of data.downloads) if (entry.state === "active") store.end(entry, Date.now());
    await store.save();
    return store;
  }

  get settings(): AppSettings {
    return this.data.settings;
  }

  get downloads(): readonly DownloadEntry[] {
    return this.data.downloads;
  }

  downloadDir(infoHash: string): string {
    return join(this.dataDir, "downloads", infoHash);
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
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
    if (downloadedBytes === 0) {
      await this.remove(infoHash);
      return null;
    }
    this.end(entry, now);
    await this.save();
    // end() changed the state; re-read it rather than trust the narrowing above.
    return (entry.state as DownloadEntry["state"]) === "pending" ? entry : null;
  }

  /** The person's answer: keep the file, or delete it now. */
  async decide(infoHash: string, keep: boolean): Promise<void> {
    const entry = this.find(infoHash);
    if (!entry || entry.state === "active") return;
    if (keep) {
      Object.assign(entry, { state: "kept", deleteAt: null });
      await this.save();
    } else {
      await this.remove(infoHash);
    }
  }

  /** Deletes pending downloads nobody answered for. Returns how many were deleted. */
  async sweep(now = Date.now()): Promise<number> {
    const expired = this.data.downloads.filter(
      (e) => e.state === "pending" && e.deleteAt !== null && e.deleteAt <= now,
    );
    for (const entry of expired) await this.remove(entry.infoHash);
    return expired.length;
  }

  private end(entry: DownloadEntry, now: number): void {
    entry.endedAt = now;
    if (this.data.settings.alwaysKeep) {
      entry.state = "kept";
      entry.deleteAt = null;
    } else {
      entry.state = "pending";
      entry.deleteAt = now + PENDING_DELETE_AFTER_MS;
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
