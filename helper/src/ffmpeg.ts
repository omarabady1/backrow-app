import { existsSync } from "node:fs";
import { mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Finds FFmpeg. The packaged helper carries it inside the .exe and unpacks it once into the
 * data folder (Windows can only run it from a file); development uses helper/vendor/ffmpeg.exe,
 * which `npm run fetch-ffmpeg -w helper` downloads. Null when there's none.
 */
export async function findFfmpeg(dataDir: string, version: string): Promise<string | null> {
  if (process.env.BACKROW_FFMPEG) return process.env.BACKROW_FFMPEG;
  const sea = await import("node:sea").catch(() => null);
  if (sea?.isSea()) {
    let asset: ArrayBuffer;
    try {
      asset = sea.getRawAsset("ffmpeg.exe");
    } catch {
      return null;
    }
    const dir = join(dataDir, "bin");
    const target = join(dir, `ffmpeg-${version}.exe`);
    if ((await stat(target).catch(() => null))?.size !== asset.byteLength) {
      await mkdir(dir, { recursive: true });
      // Remove copies from older versions.
      for (const name of await readdir(dir)) {
        if (name.startsWith("ffmpeg-")) await rm(join(dir, name), { force: true }).catch(() => undefined);
      }
      await writeFile(`${target}.part`, new Uint8Array(asset));
      await rename(`${target}.part`, target);
    }
    return target;
  }
  const vendored = fileURLToPath(new URL("../vendor/ffmpeg.exe", import.meta.url));
  return existsSync(vendored) ? vendored : null;
}
