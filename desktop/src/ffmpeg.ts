import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Finds FFmpeg: next to the app's resources once installed, or desktop/vendor/ffmpeg.exe in
 * development (`npm run fetch-ffmpeg -w desktop` downloads it). BACKROW_FFMPEG overrides both.
 * Null when there's none; then only MP4 and WebM files play.
 */
export function findFfmpeg(resourcesPath: string | null): string | null {
  const candidates = [
    process.env.BACKROW_FFMPEG,
    resourcesPath && join(resourcesPath, "ffmpeg.exe"),
    fileURLToPath(new URL("../vendor/ffmpeg.exe", import.meta.url)),
  ];
  return candidates.find((path): path is string => Boolean(path && existsSync(path))) ?? null;
}
