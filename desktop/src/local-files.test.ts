import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalFiles } from "./local-files.js";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "backrow-local-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

it("remembers picked files by id, streams them with ranges, and notices when one changes", async () => {
  const files = await LocalFiles.open(join(dir, "data"));
  const path = join(dir, "Film.mp4");
  await writeFile(path, "0123456789");
  const info = await files.add(path);
  expect(info).toMatchObject({ name: "Film.mp4", size: 10 });
  expect(info.id).toMatch(/^[0-9a-f]{40}$/);
  expect((await LocalFiles.open(join(dir, "data"))).has(info.id)).toBe(true);

  const res = await files.stream(info.id, "bytes=2-5");
  expect(res.status).toBe(206);
  expect(res.headers.get("content-range")).toBe("bytes 2-5/10");
  expect(await res.text()).toBe("2345");
  expect((await files.readBytes(info.id, 8, 10)).bytes.toString()).toBe("89");

  await writeFile(path, "changed!!!!");
  expect(await files.info(info.id)).toBeNull();
  await expect(files.stream(info.id, null)).rejects.toThrow(/moved or changed/);
});
