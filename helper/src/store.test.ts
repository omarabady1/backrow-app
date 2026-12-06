import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PENDING_DELETE_AFTER_MS } from "@watchparty/shared";
import { HelperStore } from "./store.js";

const HASH = "a".repeat(40);
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "wp-helper-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function withFile(store: HelperStore) {
  await mkdir(store.downloadDir(HASH), { recursive: true });
  await writeFile(join(store.downloadDir(HASH), "film.mp4"), "data");
}

const exists = (path: string) => stat(path).then(() => true, () => false);

it("starts with default settings and remembers changes", async () => {
  const store = await HelperStore.open(dir);
  expect(store.settings).toEqual({ uploadLimitKBps: 50, alwaysKeep: false, startWithWindows: false });
  await store.updateSettings({ uploadLimitKBps: 100 });
  expect((await HelperStore.open(dir)).settings.uploadLimitKBps).toBe(100);
});

it("asks to keep or delete when a party ends, and deletes after 7 days without an answer", async () => {
  const store = await HelperStore.open(dir);
  await withFile(store);
  await store.markActive(HASH, "Film");
  const pending = await store.markEnded(HASH, 4, 1000);
  expect(pending).toMatchObject({ state: "pending", deleteAt: 1000 + PENDING_DELETE_AFTER_MS });

  expect(await store.sweep(1000 + PENDING_DELETE_AFTER_MS - 1)).toBe(0);
  expect(await store.sweep(1000 + PENDING_DELETE_AFTER_MS)).toBe(1);
  expect(store.downloads).toEqual([]);
  expect(await exists(store.downloadDir(HASH))).toBe(false);
});

it("keeps or deletes on the person's answer", async () => {
  const store = await HelperStore.open(dir);
  await withFile(store);
  await store.markActive(HASH, "Film");
  await store.markEnded(HASH, 4);
  await store.decide(HASH, true);
  expect(store.downloads[0]).toMatchObject({ state: "kept", deleteAt: null });
  expect(await store.sweep(Number.MAX_SAFE_INTEGER)).toBe(0);

  await store.decide(HASH, false);
  expect(store.downloads).toEqual([]);
  expect(await exists(store.downloadDir(HASH))).toBe(false);
});

it("keeps without asking when 'always keep' is on", async () => {
  const store = await HelperStore.open(dir);
  await store.updateSettings({ alwaysKeep: true });
  await store.markActive(HASH, "Film");
  expect(await store.markEnded(HASH, 4)).toBeNull();
  expect(store.downloads[0]?.state).toBe("kept");
});

it("drops a torrent that never downloaded anything", async () => {
  const store = await HelperStore.open(dir);
  await store.markActive(HASH, "Film");
  expect(await store.markEnded(HASH, 0)).toBeNull();
  expect(store.downloads).toEqual([]);
});

it("treats downloads left active by a crash as ended", async () => {
  const store = await HelperStore.open(dir);
  await store.markActive(HASH, "Film");
  const reopened = await HelperStore.open(dir);
  expect(reopened.downloads[0]?.state).toBe("pending");
});
