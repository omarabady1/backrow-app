import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { request } from "node:http";
import { createHelperServer, type HelperServerOptions } from "./http.js";
import { HelperStore } from "./store.js";

const SITE = "https://backrow.example";
const HASH = "b".repeat(40);

let dir: string;
let server: Server;
let port: number;
let engine: HelperServerOptions["engine"];
let setStartWithWindows: ReturnType<typeof vi.fn<(enabled: boolean) => void>>;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "wp-http-"));
  const store = await HelperStore.open(dir);
  engine = {
    add: vi.fn(async () => ({ infoHash: HASH, name: "Film", magnet: "magnet:?xt=urn:btih:" + HASH, files: [] })),
    status: vi.fn(async () => ({ downloadBps: 1, uploadBps: 2, progress: 0.5, peers: 3 })),
    stream: vi.fn(async (_req, res) => void res.end("video")),
    release: vi.fn(async () => undefined),
    applySettings: vi.fn(),
    isActive: vi.fn(async () => false),
  };
  setStartWithWindows = vi.fn<(enabled: boolean) => void>();
  // Port 0 picks a free port; the Host check needs to know it, so listen first, then rebuild.
  const probe = createHelperServer({ version: "1.0.0", store, engine, converter: null, reveal: vi.fn(), setStartWithWindows });
  await new Promise<void>((r) => probe.listen(0, "127.0.0.1", r));
  port = (probe.address() as AddressInfo).port;
  await new Promise((r) => probe.close(r));
  server = createHelperServer({
    version: "1.0.0",
    store,
    engine,
    converter: null,
    reveal: vi.fn(),
    setStartWithWindows,
    port,
    siteOrigins: [SITE],
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
});

afterEach(async () => {
  await new Promise((r) => server.close(r));
  await rm(dir, { recursive: true, force: true });
});

/** Raw request, so Host and Origin can be set freely (fetch won't allow that). */
function call(
  path: string,
  { method = "GET", headers = {}, body }: { method?: string; headers?: Record<string, string>; body?: unknown } = {},
): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; json: () => unknown }> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: "127.0.0.1", port, path, method, headers: { host: `127.0.0.1:${port}`, ...headers } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString();
          resolve({ status: res.statusCode!, headers: res.headers, json: () => JSON.parse(text) });
        });
      },
    );
    req.on("error", reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

async function pair(): Promise<string> {
  const res = await call("/pair", { method: "POST", headers: { origin: SITE } });
  return (res.json() as { token: string }).token;
}

describe("who may use the helper", () => {
  it("answers health checks with CORS for the site", async () => {
    const res = await call("/health", { headers: { origin: SITE } });
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe(SITE);
    expect(res.json()).toEqual({ app: "backrow-helper", version: "1.0.0" });
  });

  it("refuses other websites", async () => {
    expect((await call("/health", { headers: { origin: "https://evil.example" } })).status).toBe(403);
    expect((await call("/pair", { method: "POST", headers: { origin: "https://evil.example" } })).status).toBe(403);
  });

  it("refuses requests addressed to another host name (DNS rebinding)", async () => {
    expect((await call("/health", { headers: { host: `evil.example:${port}` } })).status).toBe(403);
  });

  it("only pairs with a page that sends an Origin", async () => {
    expect((await call("/pair", { method: "POST" })).status).toBe(403);
  });

  it("needs the token for everything else", async () => {
    expect((await call("/downloads", { headers: { origin: SITE } })).status).toBe(401);
    expect((await call(`/stream/${HASH}/0`)).status).toBe(401);
    const token = await pair();
    expect((await call("/downloads", { headers: { origin: SITE, authorization: `Bearer ${token}` } })).status).toBe(200);
    expect((await call(`/stream/${HASH}/0?token=${token}`)).status).toBe(200);
  });

  it("answers CORS preflights, including Chrome's local network one", async () => {
    const res = await call("/torrents", { method: "OPTIONS", headers: { origin: SITE } });
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-private-network"]).toBe("true");
  });
});

describe("API", () => {
  it("adds a torrent by magnet", async () => {
    const token = await pair();
    const res = await call("/torrents", {
      method: "POST",
      headers: { origin: SITE, authorization: `Bearer ${token}` },
      body: { magnet: "magnet:?xt=urn:btih:" + HASH },
    });
    expect(res.status).toBe(200);
    expect(engine.add).toHaveBeenCalledWith("magnet:?xt=urn:btih:" + HASH);
  });

  it("validates and saves settings", async () => {
    const token = await pair();
    const auth = { origin: SITE, authorization: `Bearer ${token}` };
    const bad = await call("/settings", { method: "PUT", headers: auth, body: { uploadLimitKBps: 0 } });
    expect(bad.status).toBe(400);
    const good = await call("/settings", {
      method: "PUT",
      headers: auth,
      body: { uploadLimitKBps: 80, startWithWindows: true },
    });
    expect(good.json()).toMatchObject({ uploadLimitKBps: 80, startWithWindows: true });
    expect(engine.applySettings).toHaveBeenCalled();
    expect(setStartWithWindows).toHaveBeenCalledWith(true);
  });

  it("won't delete a download a party is still using", async () => {
    const token = await pair();
    vi.mocked(engine.isActive).mockResolvedValue(true);
    const res = await call(`/downloads/${HASH}`, {
      method: "POST",
      headers: { origin: SITE, authorization: `Bearer ${token}` },
      body: { keep: false },
    });
    expect(res.status).toBe(409);
  });
});
