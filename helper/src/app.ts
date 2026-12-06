import { createServer, type Server } from "node:http";
import type { HelperHealth } from "@watchparty/shared";

// Phase 1 skeleton. Torrent streaming, pairing with the site and the tray icon come in phase 3.
export function createHelper(version: string): Server {
  return createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      const body: HelperHealth = { app: "watchparty-helper", version };
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
      return;
    }
    res.writeHead(404).end();
  });
}
