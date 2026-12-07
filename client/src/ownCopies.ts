import { useCallback, useSyncExternalStore } from "react";
import { MAX_DELAY_SEC, type PlaybackSource } from "@backrow/shared";

// Which copy of each movie this PC plays: the room's torrent, or a file of the person's own (and
// how far they nudged its timing). Kept on this PC per movie, so rejoining or starting a party
// again picks the same copy. The room only hears whether it's an own copy and its length.

export interface StoredCopy {
  /** The picked file's id in the app (see LocalFileInfo), or null for the room's torrent. */
  id: string | null;
  /** The person's timing nudge (CopyTiming.delaySec). */
  delaySec: number;
}

const PREFIX = "backrow.copy.";
const NONE: StoredCopy = { id: null, delaySec: 0 };
const listeners = new Set<() => void>();
const cache = new Map<string, StoredCopy>();

/** Names a movie the same way on every PC: the torrent's file, or the host's file by name and size. */
export function movieKey(source: PlaybackSource | null): string | null {
  if (source?.kind === "torrent") return `t:${source.infoHash}/${source.fileIndex}`;
  if (source?.kind === "file") return `f:${source.fileSize}:${source.fileName}`;
  return null;
}

export function loadCopy(key: string | null): StoredCopy {
  if (!key) return NONE;
  const known = cache.get(key);
  if (known) return known;
  let value = NONE;
  try {
    const raw = JSON.parse(localStorage.getItem(PREFIX + key) ?? "null") as Partial<StoredCopy> | null;
    if (raw && (raw.id === null || (typeof raw.id === "string" && /^[0-9a-f]{40}$/.test(raw.id))) && Number.isFinite(raw.delaySec)) {
      value = { id: raw.id, delaySec: Math.max(-MAX_DELAY_SEC, Math.min(MAX_DELAY_SEC, raw.delaySec!)) };
    }
  } catch {
    // Unreadable: the room's copy, untouched.
  }
  cache.set(key, value);
  return value;
}

export function saveCopy(key: string, patch: Partial<StoredCopy>): void {
  const value = { ...loadCopy(key), ...patch };
  cache.set(key, value);
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the choice lasts until the window closes.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** This PC's copy of the movie named by key, and a way to change it. */
export function useStoredCopy(key: string | null): [StoredCopy, (patch: Partial<StoredCopy>) => void] {
  const value = useSyncExternalStore(subscribe, () => loadCopy(key));
  const update = useCallback((patch: Partial<StoredCopy>) => key && saveCopy(key, patch), [key]);
  return [value, update];
}
