import { useState, type FormEvent } from "react";
import { isRoomCode, MAX_NAME_LENGTH, type CreateRoomResponse } from "@watchparty/shared";
import { parseInviteLink, saveHostKey, saveName, savedName } from "./identity";

export function HomePage() {
  const [name, setName] = useState(savedName);
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  async function createRoom(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError("Pick a display name first.");
    saveName(name.trim());
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/rooms", { method: "POST" });
      if (!res.ok) throw new Error(`Server said ${res.status}`);
      const room = (await res.json()) as CreateRoomResponse;
      saveHostKey(room.code, room.hostKey);
      location.assign(`/r/${room.code}#t=${room.inviteToken}`);
    } catch (e) {
      setError(`Couldn't create a room: ${e instanceof Error ? e.message : String(e)}`);
      setCreating(false);
    }
  }

  function joinRoom(event: FormEvent) {
    event.preventDefault();
    const parsed = parseInviteLink(link.trim());
    if (!parsed || !isRoomCode(parsed.code) || !parsed.token) {
      return setError("That doesn't look like a WatchParty invite link.");
    }
    if (name.trim()) saveName(name.trim());
    location.assign(`/r/${parsed.code}#t=${parsed.token}`);
  }

  return (
    <main>
      <h1>WatchParty</h1>
      <form onSubmit={createRoom}>
        <label>
          Display name{" "}
          <input
            value={name}
            maxLength={MAX_NAME_LENGTH}
            onChange={(e) => setName(e.target.value)}
          />
        </label>{" "}
        <button type="submit" disabled={creating}>
          Create room
        </button>
      </form>
      <form onSubmit={joinRoom}>
        <label>
          Invite link <input value={link} onChange={(e) => setLink(e.target.value)} />
        </label>{" "}
        <button type="submit">Join</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
