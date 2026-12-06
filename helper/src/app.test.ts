import { afterEach, beforeEach, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createHelper } from "./app.js";

let helper: Server;
let base: string;

beforeEach(async () => {
  helper = createHelper("9.9.9");
  await new Promise<void>((resolve) => helper.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(helper.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => helper.close(resolve));
});

it("reports its health and version", async () => {
  const res = await fetch(`${base}/health`);
  expect(await res.json()).toEqual({ app: "watchparty-helper", version: "9.9.9" });
});

it("answers 404 for anything else", async () => {
  expect((await fetch(`${base}/stream/x`)).status).toBe(404);
});
