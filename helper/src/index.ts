import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { HELPER_HOST, HELPER_ORIGIN, HELPER_PORT } from "@backrow/shared";
import { HelperStore } from "./store.js";
import { TorrentEngine } from "./torrents.js";
import { createHelperServer } from "./http.js";
import { Converter } from "./convert.js";
import { findFfmpeg } from "./ffmpeg.js";
import { Tray } from "./tray.js";
import { openUrl, revealFolder, setStartWithWindows } from "./system.js";

declare const HELPER_VERSION: string;
declare const IS_PACKAGED: boolean;

const IDLE_CHECK_MS = 30_000;
const SWEEP_MS = 60 * 60_000;

const dataDir = join(process.env.LOCALAPPDATA ?? process.cwd(), "BackRow");

function log(message: string): void {
  const line = `${new Date().toISOString()} ${message}\n`;
  if (IS_PACKAGED) {
    try {
      appendFileSync(join(dataDir, "helper.log"), line);
    } catch {
      // Nowhere to log to.
    }
  } else {
    process.stdout.write(line);
  }
}

async function main(): Promise<void> {
  const store = await HelperStore.open(dataDir);
  let tray: Tray | null = null;
  const engine = new TorrentEngine(store, (name) => {
    tray?.notify(
      "Keep the file?",
      `The watch party for "${name}" ended. Click to keep or delete it. Otherwise it's deleted in 7 days.`,
    );
  });
  const ffmpeg = await findFfmpeg(dataDir, HELPER_VERSION).catch((e: Error) => {
    log(`FFmpeg unavailable: ${e.message}`);
    return null;
  });
  if (!ffmpeg) log("No FFmpeg: only MP4 and WebM files will play");
  const converter = ffmpeg ? new Converter(ffmpeg) : null;
  const server = createHelperServer({
    version: HELPER_VERSION,
    store,
    engine,
    converter,
    reveal: revealFolder,
    setStartWithWindows: (enabled) => setStartWithWindows(enabled, IS_PACKAGED),
  });

  server.once("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") {
      // Already running: show the running one instead of starting twice.
      openUrl(`${HELPER_ORIGIN}/`);
      process.exit(0);
    }
    log(`Server error: ${error.message}`);
    process.exit(1);
  });

  server.listen(HELPER_PORT, HELPER_HOST, () => {
    log(`BackRow Helper ${HELPER_VERSION} on ${HELPER_ORIGIN} (data in ${dataDir})`);
    tray = new Tray({ onOpen: () => openUrl(`${HELPER_ORIGIN}/`), onQuit: () => void quit() });
  });

  const idleTimer = setInterval(() => void engine.releaseIdle().catch((e: Error) => log(e.message)), IDLE_CHECK_MS);
  const sweep = () =>
    void store.sweep().then(
      (n) => n && log(`Deleted ${n} download(s) nobody kept`),
      (e: Error) => log(e.message),
    );
  sweep();
  const sweepTimer = setInterval(sweep, SWEEP_MS);

  async function quit(): Promise<void> {
    clearInterval(idleTimer);
    clearInterval(sweepTimer);
    tray?.close();
    converter?.stopAll();
    server.close();
    // Ending the helper ends its parties; downloads then wait for a keep-or-delete answer.
    for (const entry of store.downloads) {
      if (entry.state === "active") await engine.release(entry.infoHash).catch(() => undefined);
    }
    await engine.destroy();
    process.exit(0);
  }
  process.on("SIGINT", () => void quit());
}

main().catch((error: unknown) => {
  log(`Failed to start: ${error instanceof Error ? error.stack : String(error)}`);
  process.exit(1);
});
