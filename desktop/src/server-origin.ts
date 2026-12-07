import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SERVER_CONFIG_URL, SERVER_ORIGIN, parseServerConfig } from "@backrow/shared";

const FETCH_TIMEOUT_MS = 3_000;
const CACHE_FILE = "server.json";

/**
 * Where the room server lives: SERVER_CONFIG_URL if it answers in time (remembered for the
 * next start), else the address remembered last time, else the one built into this version.
 * So moving the server only needs that file changed, and an offline start still works.
 */
export async function resolveServerOrigin(
  dataDir: string,
  log: (message: string) => void,
  fetchConfig: (url: string) => Promise<unknown> = fetchJson,
): Promise<string> {
  const cacheFile = join(dataDir, CACHE_FILE);
  try {
    const origin = parseServerConfig(await fetchConfig(SERVER_CONFIG_URL));
    if (origin) {
      await writeFile(cacheFile, JSON.stringify({ serverOrigin: origin })).catch(() => undefined);
      return origin;
    }
    log("The server address file didn't hold an https address");
  } catch (error) {
    log(`Couldn't read the server address: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    return parseServerConfig(JSON.parse(await readFile(cacheFile, "utf8"))) ?? SERVER_ORIGIN;
  } catch {
    return SERVER_ORIGIN;
  }
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
