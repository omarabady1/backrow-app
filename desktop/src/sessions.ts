import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MAX_SAVED_SESSIONS, isRoomCode, type SavedSession, type SessionSummary } from "@backrow/shared";
import { HttpError } from "./errors.js";

/** A saved party is a few hundred chat lines at most; anything far bigger isn't one. */
const MAX_SESSION_BYTES = 2 * 1024 * 1024;

/**
 * The parties this PC was in, one JSON file each in <data folder>/sessions, named by room code.
 * Writes go one at a time, each to a temporary file that then replaces the old one.
 */
export class SessionStore {
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(private readonly dir: string) {}

  static async open(dataDir: string): Promise<SessionStore> {
    const dir = join(dataDir, "sessions");
    await mkdir(dir, { recursive: true });
    return new SessionStore(dir);
  }

  async list(): Promise<SessionSummary[]> {
    const sessions = await this.readAll();
    return sessions.map(({ chat, ...rest }) => ({ ...rest, messages: chat.length }));
  }

  async get(code: string): Promise<SavedSession | null> {
    if (!isRoomCode(code)) throw new HttpError(400, "Bad room code");
    return this.read(`${code}.json`);
  }

  /** Saves a session (replacing this room's earlier copy) and drops the oldest past the limit. */
  save(session: unknown): Promise<void> {
    const checked = checkSession(session);
    return this.serial(async () => {
      const file = join(this.dir, `${checked.code}.json`);
      await writeFile(`${file}.tmp`, JSON.stringify(checked));
      await rename(`${file}.tmp`, file);
      const all = await this.readAll();
      for (const old of all.slice(MAX_SAVED_SESSIONS)) await rm(join(this.dir, `${old.code}.json`), { force: true });
    });
  }

  remove(code: string): Promise<void> {
    if (!isRoomCode(code)) throw new HttpError(400, "Bad room code");
    return this.serial(() => rm(join(this.dir, `${code}.json`), { force: true }));
  }

  /** Every readable session, newest first. */
  private async readAll(): Promise<SavedSession[]> {
    const names = (await readdir(this.dir)).filter((n) => /^[A-Z0-9]{6}\.json$/.test(n));
    const sessions = (await Promise.all(names.map((n) => this.read(n)))).filter((s) => s !== null);
    return sessions.sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  }

  private async read(name: string): Promise<SavedSession | null> {
    try {
      return checkSession(JSON.parse(await readFile(join(this.dir, name), "utf8")));
    } catch {
      // Not saved yet, or unreadable: as good as not there.
      return null;
    }
  }

  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }
}

/** The window is the app's own page, but what it sends still has to look like a session. */
export function checkSession(value: unknown): SavedSession {
  const s = value as Partial<SavedSession> | null;
  const ok =
    typeof s === "object" &&
    s !== null &&
    typeof s.code === "string" &&
    isRoomCode(s.code) &&
    typeof s.inviteToken === "string" &&
    typeof s.hosted === "boolean" &&
    Number.isFinite(s.firstJoinedAt) &&
    Number.isFinite(s.lastSeenAt) &&
    (s.state === "open" || s.state === "closed") &&
    Number.isFinite(s.positionSec) &&
    Array.isArray(s.people) &&
    Array.isArray(s.chat) &&
    (s.source === null || (typeof s.source === "object" && s.source !== undefined));
  if (!ok) throw new HttpError(400, "Not a saved session");
  if (JSON.stringify(s).length > MAX_SESSION_BYTES) throw new HttpError(400, "That session is too big to save");
  return s as SavedSession;
}
