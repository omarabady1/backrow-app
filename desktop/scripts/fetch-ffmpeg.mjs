// Downloads the LGPL Windows build of FFmpeg (BtbN/FFmpeg-Builds) into desktop/vendor/,
// where development runs and the installer build find it. About 180 MB to download.
import { execFileSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import { copyFile, mkdir, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const URL_ =
  "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-lgpl.zip";
const vendor = fileURLToPath(new URL("../vendor/", import.meta.url));
const target = join(vendor, "ffmpeg.exe");

if (await stat(target).catch(() => null)) {
  console.log(`Already there: ${target}`);
  process.exit(0);
}

const work = await mkdtemp(join(tmpdir(), "wp-ffmpeg-"));
try {
  const zip = join(work, "ffmpeg.zip");
  console.log(`Downloading ${URL_}`);
  const res = await fetch(URL_);
  if (!res.ok || !res.body) throw new Error(`Download failed: ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(zip));

  // Windows 10 and later ship bsdtar, which reads zip files. Name it in full: Git Bash's GNU tar can't.
  const out = join(work, "out");
  await mkdir(out);
  const tar = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  execFileSync(tar, ["-xf", zip, "-C", out], { stdio: "inherit" });
  const [folder] = await readdir(out);
  await mkdir(vendor, { recursive: true });
  await copyFile(join(out, folder, "bin", "ffmpeg.exe"), target);
  await copyFile(join(out, folder, "LICENSE.txt"), join(vendor, "FFMPEG-LICENSE.txt"));
  console.log(`Saved ${target}`);
} finally {
  await rm(work, { recursive: true, force: true });
}
