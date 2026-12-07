import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SERVER_ORIGIN, parseServerConfig } from "@backrow/shared";
import { resolveServerOrigin } from "./server-origin.js";

const NEW = "https://backrow.watch.workers.dev";
const noLog = () => undefined;

describe("resolveServerOrigin", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "backrow-origin-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("uses the published address and remembers it", async () => {
    expect(await resolveServerOrigin(dir, noLog, async () => ({ serverOrigin: NEW }))).toBe(NEW);
    expect(JSON.parse(await readFile(join(dir, "server.json"), "utf8"))).toEqual({ serverOrigin: NEW });
  });

  it("falls back to the remembered address when offline", async () => {
    await writeFile(join(dir, "server.json"), JSON.stringify({ serverOrigin: NEW }));
    const offline = async () => {
      throw new Error("offline");
    };
    expect(await resolveServerOrigin(dir, noLog, offline)).toBe(NEW);
  });

  it("falls back to the built-in address with nothing else to go on", async () => {
    expect(await resolveServerOrigin(dir, noLog, async () => ({ serverOrigin: "http://evil.test" }))).toBe(SERVER_ORIGIN);
  });
});

describe("parseServerConfig", () => {
  it("accepts only a bare https origin", () => {
    expect(parseServerConfig({ serverOrigin: NEW })).toBe(NEW);
    expect(parseServerConfig({ serverOrigin: `${NEW}/` })).toBeNull();
    expect(parseServerConfig({ serverOrigin: `${NEW}/path` })).toBeNull();
    expect(parseServerConfig({ serverOrigin: "http://backrow.test" })).toBeNull();
    expect(parseServerConfig({ serverOrigin: 42 })).toBeNull();
    expect(parseServerConfig(null)).toBeNull();
  });
});
