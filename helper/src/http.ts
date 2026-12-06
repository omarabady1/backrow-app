import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  HELPER_ORIGIN,
  HELPER_PORT,
  SITE_ORIGINS,
  type HelperHealth,
  type HelperSettings,
  type PairResponse,
  streamUrl,
} from "@backrow/shared";
import type { HelperStore } from "./store.js";
import type { TorrentEngine } from "./torrents.js";
import type { Converter } from "./convert.js";
import { HttpError } from "./errors.js";
import { helperPage } from "./page.js";

const MAX_BODY_BYTES = 8 * 1024 * 1024;

export interface HelperServerOptions {
  version: string;
  store: HelperStore;
  engine: Pick<TorrentEngine, "add" | "status" | "stream" | "release" | "applySettings" | "isActive">;
  /** Null when FFmpeg isn't available: then files play only as they are. */
  converter: Pick<Converter, "probe" | "stream"> | null;
  /** Opens a download's folder in Explorer. */
  reveal(path: string): void;
  /** Applies "start with Windows". */
  setStartWithWindows(enabled: boolean): void;
  port?: number;
  /** Sites allowed to use the helper; defaults to SITE_ORIGINS. */
  siteOrigins?: string[];
}

/**
 * The helper's HTTP API on 127.0.0.1. Three checks keep other websites out:
 * the Host header must be this machine (stops DNS rebinding), a request's Origin must be
 * BackRow or the helper itself, and everything but /health and /pair needs the
 * pairing token, which only BackRow's pages can read.
 */
export function createHelperServer(options: HelperServerOptions): Server {
  const port = options.port ?? HELPER_PORT;
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const allowedOrigins = new Set([...(options.siteOrigins ?? SITE_ORIGINS), HELPER_ORIGIN]);
  const token = randomBytes(24).toString("base64url");
  const { store, engine } = options;

  /** FFmpeg reads torrent files through the helper's own stream, like the browser does. */
  const selfUrl = (infoHash: string, index: string) =>
    streamUrl(infoHash, Number(index), token).replace(HELPER_ORIGIN, `http://127.0.0.1:${port}`);

  function authorized(req: IncomingMessage, url: URL): boolean {
    const given = req.headers.authorization?.replace(/^Bearer /, "") ?? url.searchParams.get("token") ?? "";
    const a = Buffer.from(given);
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  async function route(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const path = url.pathname;
    const method = req.method ?? "GET";

    if (path === "/health" && method === "GET") {
      const health: HelperHealth = { app: "backrow-helper", version: options.version };
      return json(res, 200, health);
    }
    if (path === "/" && method === "GET") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      return void res.end(helperPage(token, options.version));
    }
    if (path === "/pair" && method === "POST") {
      // Only a page from an allowed site sends an allowed Origin, so only it gets the token.
      if (!req.headers.origin) throw new HttpError(403, "Pairing needs a BackRow page");
      const body: PairResponse = { token };
      return json(res, 200, body);
    }

    if (!authorized(req, url)) throw new HttpError(401, "Not paired with this helper");

    let m = /^\/stream\/([0-9a-f]{40})\/(\d+)$/.exec(path);
    if (m && (method === "GET" || method === "HEAD")) {
      return engine.stream(req, res, m[1]!, Number(m[2]));
    }
    m = /^\/torrents\/([0-9a-f]{40})\/files\/(\d+)\/media$/.exec(path);
    if (m && method === "GET") {
      if (!options.converter) throw new HttpError(501, "This helper can't read video files");
      return json(res, 200, await options.converter.probe(`${m[1]}/${m[2]}`, selfUrl(m[1]!, m[2]!)));
    }
    m = /^\/convert\/([0-9a-f]{40})\/(\d+)$/.exec(path);
    if (m && (method === "GET" || method === "HEAD")) {
      if (!options.converter) throw new HttpError(501, "This helper can't convert videos");
      const start = Number(url.searchParams.get("start") ?? "0");
      const video = url.searchParams.get("video");
      if (!Number.isFinite(start) || start < 0) throw new HttpError(400, "Bad start time");
      if (video !== "copy" && video !== "h264") throw new HttpError(400, "video must be copy or h264");
      return options.converter.stream(req, res, `${m[1]}/${m[2]}`, selfUrl(m[1]!, m[2]!), start, video);
    }
    if (path === "/torrents" && method === "POST") {
      const body = await readJson(req);
      if (typeof body.magnet === "string") return json(res, 200, await engine.add(body.magnet));
      if (typeof body.torrentFile === "string") {
        return json(res, 200, await engine.add(Buffer.from(body.torrentFile, "base64")));
      }
      throw new HttpError(400, "Send a magnet link or a .torrent file");
    }
    m = /^\/torrents\/([0-9a-f]{40})\/files\/(\d+)\/status$/.exec(path);
    if (m && method === "GET") return json(res, 200, await engine.status(m[1]!, Number(m[2])));
    m = /^\/torrents\/([0-9a-f]{40})\/release$/.exec(path);
    if (m && method === "POST") {
      await engine.release(m[1]!);
      return json(res, 200, {});
    }

    if (path === "/downloads" && method === "GET") return json(res, 200, store.downloads);
    m = /^\/downloads\/([0-9a-f]{40})$/.exec(path);
    if (m && method === "POST") {
      const body = await readJson(req);
      if (typeof body.keep !== "boolean") throw new HttpError(400, "Say keep: true or false");
      if (await engine.isActive(m[1]!)) throw new HttpError(409, "That download is still in use");
      await store.decide(m[1]!, body.keep);
      return json(res, 200, store.downloads);
    }
    m = /^\/downloads\/([0-9a-f]{40})\/reveal$/.exec(path);
    if (m && method === "POST") {
      if (!store.downloads.some((d) => d.infoHash === m![1])) throw new HttpError(404, "No such download");
      options.reveal(store.downloadDir(m[1]!));
      return json(res, 200, {});
    }

    if (path === "/settings" && method === "GET") return json(res, 200, store.settings);
    if (path === "/settings" && method === "PUT") {
      const patch = parseSettings(await readJson(req));
      const before = store.settings.startWithWindows;
      const settings = await store.updateSettings(patch);
      engine.applySettings();
      if (settings.startWithWindows !== before) options.setStartWithWindows(settings.startWithWindows);
      return json(res, 200, settings);
    }

    throw new HttpError(404, "Not found");
  }

  return createServer((req, res) => {
    if (!allowedHosts.has(req.headers.host ?? "")) return void res.writeHead(403).end();
    const origin = req.headers.origin;
    if (origin !== undefined) {
      if (!allowedOrigins.has(origin)) return void res.writeHead(403).end();
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("vary", "Origin");
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-methods": "GET, POST, PUT",
        "access-control-allow-headers": "authorization, content-type",
        // Older Chrome versions ask this before a public site may reach a local one.
        "access-control-allow-private-network": "true",
        "access-control-max-age": "600",
      });
      return void res.end();
    }
    const url = new URL(req.url ?? "/", HELPER_ORIGIN);
    route(req, res, url).catch((error: unknown) => {
      const status = error instanceof HttpError ? error.status : 500;
      const message = error instanceof Error ? error.message : "Something went wrong";
      if (!res.headersSent) json(res, status, { error: message });
      else res.end();
    });
  });
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "Too large");
    chunks.push(chunk);
  }
  try {
    const data: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (typeof data === "object" && data !== null && !Array.isArray(data)) {
      return data as Record<string, unknown>;
    }
  } catch {
    // Fall through.
  }
  throw new HttpError(400, "Expected a JSON object");
}

function parseSettings(body: Record<string, unknown>): Partial<HelperSettings> {
  const patch: Partial<HelperSettings> = {};
  if (body.uploadLimitKBps !== undefined) {
    const kbps = body.uploadLimitKBps;
    if (typeof kbps !== "number" || !Number.isFinite(kbps) || kbps < 1 || kbps > 1_000_000) {
      throw new HttpError(400, "Upload limit must be at least 1 KB/s");
    }
    patch.uploadLimitKBps = Math.round(kbps);
  }
  for (const key of ["alwaysKeep", "startWithWindows"] as const) {
    if (body[key] !== undefined) {
      if (typeof body[key] !== "boolean") throw new HttpError(400, `${key} must be true or false`);
      patch[key] = body[key];
    }
  }
  return patch;
}
