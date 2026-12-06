import { createServer, type Server } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import type { TorrentEngine } from "./torrents.js";

/**
 * FFmpeg is a separate program, so it can't read app:// addresses. It reads torrent files from
 * this small server instead: on 127.0.0.1 only, at a random port, and only with a random token.
 */
export class Loopback {
  private readonly token = randomBytes(24).toString("base64url");
  private readonly server: Server;
  private port = 0;

  constructor(engine: Pick<TorrentEngine, "stream">) {
    this.server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const m = /^\/stream\/([0-9a-f]{40})\/(\d+)$/.exec(url.pathname);
      const given = Buffer.from(url.searchParams.get("token") ?? "");
      const ok =
        req.headers.host === `127.0.0.1:${this.port}` &&
        given.length === this.token.length &&
        timingSafeEqual(given, Buffer.from(this.token));
      if (!ok || !m || (req.method !== "GET" && req.method !== "HEAD")) return void res.writeHead(404).end();

      engine.stream(m[1]!, Number(m[2]), req.headers.range ?? null, req.method).then(
        (response) => {
          res.writeHead(response.status, Object.fromEntries(response.headers));
          if (!response.body) return void res.end();
          const body = Readable.fromWeb(response.body as NodeReadableStream<Uint8Array>);
          res.once("close", () => body.destroy());
          body.once("error", () => res.destroy());
          body.pipe(res);
        },
        (error: Error) => res.writeHead(404).end(error.message),
      );
    });
  }

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(0, "127.0.0.1", () => {
        this.port = (this.server.address() as AddressInfo).port;
        resolve();
      });
    });
  }

  url(infoHash: string, index: number): string {
    return `http://127.0.0.1:${this.port}/stream/${infoHash}/${index}?token=${this.token}`;
  }

  close(): void {
    this.server.close();
  }
}
