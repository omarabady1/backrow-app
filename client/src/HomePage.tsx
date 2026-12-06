import { useState, type FormEvent } from "react";
import { isRoomCode, MAX_NAME_LENGTH, type CreateRoomResponse } from "@backrow/shared";
import { parseInviteLink, saveHostKey, saveName, savedName } from "./identity";
import { serverOrigin } from "./desktop";
import { Lobby } from "./ui";

export function HomePage() {
  const [name, setName] = useState(savedName);
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  async function createRoom(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError("Pick a name first, so your friends know who's hosting.");
    saveName(name.trim());
    setCreating(true);
    setError(null);
    try {
      const res = await fetch(`${serverOrigin}/api/rooms`, { method: "POST" });
      if (!res.ok) throw new Error(`Server said ${res.status}`);
      const room = (await res.json()) as CreateRoomResponse;
      saveHostKey(room.code, room.hostKey);
      location.assign(`/r/${room.code}#t=${room.inviteToken}`);
    } catch (e) {
      setError(`Couldn't start a party: ${e instanceof Error ? e.message : String(e)}`);
      setCreating(false);
    }
  }

  function joinRoom(event: FormEvent) {
    event.preventDefault();
    const parsed = parseInviteLink(link.trim());
    if (!parsed || !isRoomCode(parsed.code) || !parsed.token) {
      return setError("That doesn't look like a BackRow invite link.");
    }
    if (name.trim()) saveName(name.trim());
    location.assign(`/r/${parsed.code}#t=${parsed.token}`);
  }

  return (
    <Lobby>
      <div>
        <h1>Movie night, in sync</h1>
        <p className="lede">
          BackRow plays one movie for you and a few friends at exactly the same moment. Anyone can pause or skip, and
          every chat message is stamped with the scene it was about.
        </p>
      </div>

      <form onSubmit={createRoom}>
        <div className="field">
          <label htmlFor="name">Your name</label>
          <input
            id="name"
            className="input"
            value={name}
            maxLength={MAX_NAME_LENGTH}
            autoComplete="nickname"
            placeholder="What friends call you"
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="actions">
          <button type="submit" className="btn btn-pri btn-lg" disabled={creating}>
            {creating ? "Opening the doors…" : "Start a party"}
          </button>
        </div>
      </form>

      <p className="or">or join one</p>

      <form onSubmit={joinRoom}>
        <div className="field">
          <label htmlFor="invite">Invite link</label>
          <div className="joined">
            <input
              id="invite"
              className="input"
              value={link}
              placeholder="Paste the link a friend sent you"
              onChange={(e) => setLink(e.target.value)}
            />
            <button type="submit" className="btn btn-out">
              Join
            </button>
          </div>
        </div>
      </form>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <p className="or">
        <a href="/downloads">Downloads and settings</a>
      </p>
    </Lobby>
  );
}
