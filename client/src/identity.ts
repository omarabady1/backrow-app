import { serverOrigin } from "./desktop";

// What this browser remembers: the display name, and per room the member id, invite token and host key.

const NAME_KEY = "wp.name";

export function savedName(): string {
  return localStorage.getItem(NAME_KEY) ?? "";
}

export function saveName(name: string): void {
  localStorage.setItem(NAME_KEY, name);
}

function randomId(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

export interface RoomIdentity {
  memberId: string;
  inviteToken: string | null;
  hostKey: string | null;
}

/** Reads (and on first visit, creates) this browser's identity for a room. */
export function roomIdentity(code: string, inviteTokenFromLink: string | null): RoomIdentity {
  const key = (part: string) => `wp.room.${code}.${part}`;
  let memberId = localStorage.getItem(key("member"));
  if (!memberId) {
    memberId = randomId();
    localStorage.setItem(key("member"), memberId);
  }
  if (inviteTokenFromLink) localStorage.setItem(key("invite"), inviteTokenFromLink);
  return {
    memberId,
    inviteToken: inviteTokenFromLink ?? localStorage.getItem(key("invite")),
    hostKey: localStorage.getItem(key("host")),
  };
}

export function saveHostKey(code: string, hostKey: string): void {
  localStorage.setItem(`wp.room.${code}.host`, hostKey);
}

/** Invite links point at the website, which opens the app (or offers to install it). */
export function inviteLink(code: string, inviteToken: string): string {
  return `${serverOrigin}/r/${code}#t=${inviteToken}`;
}

/** Splits an invite link (or just a path) into room code and token. */
export function parseInviteLink(link: string): { code: string; token: string | null } | null {
  try {
    // backrow://r/CODE#t=… reads like any other invite link once it has a normal scheme.
    const url = new URL(link.replace(/^backrow:\/\//i, "https://backrow/"), location.origin);
    const match = /^\/r\/([A-Z0-9]{6})$/.exec(url.pathname);
    if (!match?.[1]) return null;
    return { code: match[1], token: new URLSearchParams(url.hash.slice(1)).get("t") };
  } catch {
    return null;
  }
}

/** This PC's member id in a room it has been in, or null. */
export function savedMemberId(code: string): string | null {
  return localStorage.getItem(`wp.room.${code}.member`);
}
