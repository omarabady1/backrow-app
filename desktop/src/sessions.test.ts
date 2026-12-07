import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { MAX_SAVED_SESSIONS, ROOM_CODE_ALPHABET, type SavedSession } from "@backrow/shared";
import { SessionStore } from "./sessions.js";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "backrow-sessions-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function session(code: string, lastSeenAt: number): SavedSession {
  return {
    code,
    inviteToken: "invite_token_1",
    hosted: false,
    firstJoinedAt: lastSeenAt - 1000,
    lastSeenAt,
    state: "open",
    source: null,
    positionSec: 42,
    people: [{ id: "member_one", name: "Sara" }],
    chat: [{ id: 1, memberId: "member_one", name: "Sara", text: "hi", movieTimeSec: 3, sentAt: lastSeenAt }],
  };
}

it("saves, lists newest first without the chat, reads back and removes", async () => {
  const store = await SessionStore.open(dir);
  await store.save(session("ABCDEF", 1));
  await store.save(session("GHJKMN", 2));
  await store.save({ ...session("ABCDEF", 3), positionSec: 99 });

  const list = await store.list();
  expect(list.map((s) => s.code)).toEqual(["ABCDEF", "GHJKMN"]);
  expect(list[0]).toMatchObject({ positionSec: 99, messages: 1 });
  expect(list[0]).not.toHaveProperty("chat");
  expect((await store.get("ABCDEF"))?.chat[0]?.text).toBe("hi");

  await store.remove("ABCDEF");
  expect(await store.get("ABCDEF")).toBeNull();
  expect((await store.list()).map((s) => s.code)).toEqual(["GHJKMN"]);
});

it("keeps only the newest sessions", async () => {
  const store = await SessionStore.open(dir);
  const codes = Array.from({ length: MAX_SAVED_SESSIONS + 2 }, (_, i) => `AAAA${ROOM_CODE_ALPHABET[Math.floor(i / 31)]}${ROOM_CODE_ALPHABET[i % 31]}`);
  for (const [i, code] of codes.entries()) await store.save(session(code, i));
  const list = await store.list();
  expect(list).toHaveLength(MAX_SAVED_SESSIONS);
  expect(list.at(-1)?.code).toBe(codes[2]);
});

it("refuses things that aren't sessions, and bad codes", async () => {
  const store = await SessionStore.open(dir);
  expect(() => store.save({ ...session("ABCDEF", 1), code: "../../x" })).toThrow();
  expect(() => store.save({ ...session("ABCDEF", 1), chat: "no" })).toThrow();
  await expect(store.get("..\\x")).rejects.toThrow();
  // A damaged file is skipped, not fatal.
  await writeFile(join(dir, "sessions", "ZZZZZZ.json"), "{");
  expect(await store.list()).toEqual([]);
});
