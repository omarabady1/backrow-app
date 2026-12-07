import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PENDING_DELETE_AFTER_MS } from "@backrow/shared";
import { DownloadStore, folderName } from "./store.js";

const HASH = "a".repeat(40);
let dir: string;
let movies: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "wp-helper-"));
  movies = join(dir, "Videos", "BackRow");
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const open = () => DownloadStore.open(join(dir, "data"), movies);

async function withFile(store: DownloadStore) {
  await mkdir(store.downloadDir(HASH), { recursive: true });
  await writeFile(join(store.downloadDir(HASH), "Film.2024.mkv"), "data");
}

const exists = (path: string) => stat(path).then(() => true, () => false);

it("starts with default settings and remembers changes", async () => {
  const store = await open();
  expect(store.settings).toEqual({ uploadLimitKBps: 50, downloadLimitKBps: 0, alwaysKeep: false, downloadFolder: null });
  await store.updateSettings({ uploadLimitKBps: 100, downloadLimitKBps: 2048 });
  expect((await open()).settings).toMatchObject({ uploadLimitKBps: 100, downloadLimitKBps: 2048 });
});

it("downloads into Temp in the movies folder, and a picked folder takes over for new downloads", async () => {
  const store = await open();
  expect(store.downloadDir(HASH)).toBe(join(movies, "Temp", HASH));
  const picked = join(dir, "D", "Movies");
  await store.updateSettings({ downloadFolder: picked });
  expect(await exists(join(picked, "Temp"))).toBe(true);
  expect(await exists(join(picked, "Kept"))).toBe(true);
  expect(store.downloadDir(HASH)).toBe(join(picked, "Temp", HASH));
});

it("asks to keep or delete when a party ends, and deletes after 7 days without an answer", async () => {
  const store = await open();
  await withFile(store);
  await store.markActive(HASH, "Film.2024.mkv");
  const pending = await store.markEnded(HASH, 4, 1000);
  expect(pending).toMatchObject({ state: "pending", deleteAt: 1000 + PENDING_DELETE_AFTER_MS });

  expect(await store.sweep(1000 + PENDING_DELETE_AFTER_MS - 1)).toBe(0);
  expect(await store.sweep(1000 + PENDING_DELETE_AFTER_MS)).toBe(1);
  expect(store.downloads).toEqual([]);
  expect(await exists(join(movies, "Temp", HASH))).toBe(false);
});

it("moves a kept movie to Kept, keeps it kept when watched again, and deletes it from there", async () => {
  const store = await open();
  await withFile(store);
  await store.markActive(HASH, "Film.2024.mkv");
  await store.markEnded(HASH, 4);
  expect(await store.decide(HASH, true)).toBeNull();
  const kept = join(movies, "Kept", "Film.2024");
  expect(store.downloads[0]).toMatchObject({ state: "kept", deleteAt: null, dir: kept, inKept: true });
  expect(await readFile(join(kept, "Film.2024.mkv"), "utf8")).toBe("data");
  expect(await exists(join(movies, "Temp", HASH))).toBe(false);
  expect(store.downloadDir(HASH)).toBe(kept);

  // Watched again: it plays from Kept and stays kept.
  await store.markActive(HASH, "Film.2024.mkv");
  expect(await store.markEnded(HASH, 4)).toBeNull();
  expect(store.downloads[0]).toMatchObject({ state: "kept", dir: kept });
  expect(await store.sweep(Number.MAX_SAFE_INTEGER)).toBe(0);

  await store.decide(HASH, false);
  expect(store.downloads).toEqual([]);
  expect(await exists(kept)).toBe(false);
});

it("doesn't overwrite a kept folder with the same name", async () => {
  await mkdir(join(movies, "Kept", "Film.2024"), { recursive: true });
  const store = await open();
  await withFile(store);
  await store.markActive(HASH, "Film.2024.mkv");
  await store.markEnded(HASH, 4);
  await store.decide(HASH, true);
  expect(store.downloads[0]?.dir).toBe(join(movies, "Kept", "Film.2024 (2)"));
});

it("keeps (and moves) without asking when 'always keep' is on", async () => {
  const store = await open();
  await store.updateSettings({ alwaysKeep: true });
  await withFile(store);
  await store.markActive(HASH, "Film.2024.mkv");
  expect(await store.markEnded(HASH, 4)).toBeNull();
  expect(store.downloads[0]).toMatchObject({ state: "kept", inKept: true });
  expect(await exists(join(movies, "Kept", "Film.2024", "Film.2024.mkv"))).toBe(true);
});

it("leaves downloads from before the movies folder where they are", async () => {
  const data = join(dir, "data");
  await mkdir(data, { recursive: true });
  const entry = { infoHash: HASH, name: "Old", state: "kept", sizeBytes: 4, endedAt: 1, deleteAt: null };
  await writeFile(join(data, "backrow.json"), JSON.stringify({ settings: {}, downloads: [entry] }));
  const store = await open();
  expect(store.downloadDir(HASH)).toBe(join(data, "downloads", HASH));
});

it("drops a torrent that never downloaded anything", async () => {
  const store = await open();
  await store.markActive(HASH, "Film");
  expect(await store.markEnded(HASH, 0)).toBeNull();
  expect(store.downloads).toEqual([]);
});

it("treats downloads left active by a crash as ended", async () => {
  const store = await open();
  await store.markActive(HASH, "Film");
  const reopened = await open();
  expect(reopened.downloads[0]?.state).toBe("pending");
});

it("throws away a download someone swapped for their own copy, but never a kept movie", async () => {
  const store = await open();
  await withFile(store);
  await store.markActive(HASH, "Film.2024.mkv");
  const partial = store.downloadDir(HASH);
  await store.discard(HASH);
  expect(store.downloads).toEqual([]);
  expect(await exists(partial)).toBe(false);

  await withFile(store);
  await store.markActive(HASH, "Film.2024.mkv");
  await store.markEnded(HASH, 4);
  await store.decide(HASH, true);
  const kept = store.downloadDir(HASH);
  await store.markActive(HASH, "Film.2024.mkv");
  await store.discard(HASH);
  expect(await exists(join(kept, "Film.2024.mkv"))).toBe(true);
  expect(store.downloads).toHaveLength(1);
});

it("names kept folders safely", () => {
  expect(folderName("X-Men.2000.1080p.mkv")).toBe("X-Men.2000.1080p");
  expect(folderName('Who: "Me"?. ')).toBe("Who Me");
  expect(folderName("...")).toBe("Movie");
});
