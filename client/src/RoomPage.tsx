import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import {
  MAX_CHAT_LENGTH,
  MAX_NAME_LENGTH,
  expectedPosition,
  formatTime,
  type CloseReason,
  type LastAction,
} from "@watchparty/shared";
import { inviteLink, roomIdentity, saveName, savedName } from "./identity";
import { RoomClient } from "./roomClient";
import { useVideoSync } from "./useVideoSync";

const CLOSED_TEXT: Record<CloseReason, string> = {
  kicked: "The host removed you from this room.",
  ended: "The host ended this room.",
  full: "This room is full.",
  badInvite: "This invite link isn't valid, or the room has closed.",
  replaced: "You opened this room in another tab.",
};

export function RoomPage({ code, tokenFromLink }: { code: string; tokenFromLink: string | null }) {
  const identity = useMemo(() => roomIdentity(code, tokenFromLink), [code, tokenFromLink]);
  const [name, setName] = useState<string | null>(() => savedName() || null);

  if (!identity.inviteToken) return <p>This link is missing its invite token. Ask the host for the full link.</p>;
  if (!name) return <NameForm onDone={setName} />;
  return <Room code={code} name={name} identity={{ ...identity, inviteToken: identity.inviteToken }} />;
}

function NameForm({ onDone }: { onDone: (name: string) => void }) {
  const [value, setValue] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!value.trim()) return;
    saveName(value.trim());
    onDone(value.trim());
  }
  return (
    <main>
      <h1>WatchParty</h1>
      <form onSubmit={submit}>
        <label>
          Your name <input autoFocus value={value} maxLength={MAX_NAME_LENGTH} onChange={(e) => setValue(e.target.value)} />
        </label>{" "}
        <button type="submit">Join</button>
      </form>
    </main>
  );
}

function Room({
  code,
  name,
  identity,
}: {
  code: string;
  name: string;
  identity: { memberId: string; inviteToken: string; hostKey: string | null };
}) {
  const client = useMemo(
    () =>
      new RoomClient(code, {
        type: "join",
        inviteToken: identity.inviteToken,
        memberId: identity.memberId,
        name,
        ...(identity.hostKey && { hostKey: identity.hostKey }),
      }),
    [code, name, identity.inviteToken, identity.memberId, identity.hostKey],
  );
  useEffect(() => {
    client.start();
    return () => client.stop();
  }, [client]);
  const room = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const videoRef = useRef<HTMLVideoElement>(null);
  const { autoplayBlocked, unblock } = useVideoSync(videoRef, client, room.playback);

  if (room.closedReason) {
    return (
      <main>
        <p>{CLOSED_TEXT[room.closedReason]}</p>
        <a href="/">Back to home</a>
      </main>
    );
  }

  const playback = room.playback;
  const seek = (sec: number) => client.control("seek", sec);

  return (
    <main>
      <h1>Room {code}</h1>
      <p>
        {room.connection === "open" ? (room.joined ? "Connected" : "Joining…") : "Reconnecting…"}
        {room.roundTripMs !== null && ` (round trip ${room.roundTripMs} ms)`}
      </p>
      <InviteLink code={code} token={identity.inviteToken} />
      {room.error && <p role="alert">{room.error}</p>}

      {room.isHost && <HostTools client={client} waitForBuffering={room.settings.waitForBuffering} />}

      <section>
        <h2>Video</h2>
        <video ref={videoRef} playsInline preload="auto" width={640} />
        {autoplayBlocked && (
          <p>
            <button onClick={unblock}>Click to start playback</button> (your browser needs a click first)
          </p>
        )}
        {playback?.source ? (
          <Controls
            videoRef={videoRef}
            client={client}
            status={playback.status}
            onSeek={seek}
          />
        ) : (
          <p>No video yet. {room.isHost ? "Load one above." : "Waiting for the host to load one."}</p>
        )}
        <Toast action={playback?.lastAction ?? null} version={playback?.version ?? 0} />
      </section>

      <section>
        <h2>People</h2>
        <ul>
          {room.members.map((m) => (
            <li key={m.id}>
              {m.name}
              {m.id === room.memberId && " (you)"}
              {m.isHost && " (host)"}
              {!m.connected && " (offline)"}
              {m.buffering && " (buffering)"}
              {room.isHost && m.id !== room.memberId && (
                <>
                  {" "}
                  <button onClick={() => client.send({ type: "kick", memberId: m.id })}>Remove</button>
                </>
              )}
            </li>
          ))}
        </ul>
      </section>

      <Chat
        client={client}
        messages={room.chat}
        onJump={seek}
        canJump={Boolean(playback?.source)}
        nowSec={() => (playback ? expectedPosition(playback, client.serverNow()) : 0)}
      />
    </main>
  );
}

function InviteLink({ code, token }: { code: string; token: string }) {
  const link = inviteLink(code, token);
  const [copied, setCopied] = useState(false);
  return (
    <p>
      Invite link: <input readOnly value={link} size={50} onFocus={(e) => e.target.select()} />{" "}
      <button
        onClick={() => {
          void navigator.clipboard.writeText(link).then(() => setCopied(true));
        }}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </p>
  );
}

function HostTools({ client, waitForBuffering }: { client: RoomClient; waitForBuffering: boolean }) {
  const [url, setUrl] = useState("");
  function load(event: FormEvent) {
    event.preventDefault();
    if (url.trim()) client.send({ type: "setSource", url: url.trim() });
  }
  return (
    <section>
      <h2>Host</h2>
      <form onSubmit={load}>
        <label>
          Video URL (MP4 or WebM) <input value={url} size={50} onChange={(e) => setUrl(e.target.value)} />
        </label>{" "}
        <button type="submit">Load for everyone</button>
      </form>
      <label>
        <input
          type="checkbox"
          checked={waitForBuffering}
          onChange={(e) => client.send({ type: "setWaitForBuffering", enabled: e.target.checked })}
        />{" "}
        Pause everyone while someone is buffering
      </label>{" "}
      <button
        onClick={() => {
          if (confirm("End the room for everyone?")) client.send({ type: "endRoom" });
        }}
      >
        End room
      </button>
    </section>
  );
}

function Controls({
  videoRef,
  client,
  status,
  onSeek,
}: {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  client: RoomClient;
  status: string;
  onSeek: (sec: number) => void;
}) {
  const [time, setTime] = useState({ current: 0, duration: 0 });
  const [dragging, setDragging] = useState<number | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const update = () => setTime({ current: video.currentTime, duration: video.duration || 0 });
    video.addEventListener("timeupdate", update);
    video.addEventListener("durationchange", update);
    return () => {
      video.removeEventListener("timeupdate", update);
      video.removeEventListener("durationchange", update);
    };
  }, [videoRef]);

  const current = () => videoRef.current?.currentTime ?? 0;
  const playing = status === "playing" || status === "waiting";

  return (
    <div>
      <button onClick={() => client.control(playing ? "pause" : "play", current())}>
        {playing ? "Pause" : "Play"}
      </button>{" "}
      <button onClick={() => onSeek(Math.max(0, current() - 10))}>-10s</button>{" "}
      <button onClick={() => onSeek(current() + 10)}>+10s</button>{" "}
      <button onClick={() => client.control("stop")}>Stop</button>{" "}
      <input
        type="range"
        min={0}
        max={time.duration || 0}
        step={1}
        value={dragging ?? time.current}
        onChange={(e) => setDragging(Number(e.target.value))}
        onPointerUp={() => {
          if (dragging !== null) onSeek(dragging);
          setDragging(null);
        }}
        onKeyUp={() => {
          if (dragging !== null) onSeek(dragging);
          setDragging(null);
        }}
        aria-label="Seek"
      />{" "}
      {formatTime(dragging ?? time.current)} / {formatTime(time.duration)}
      {status === "waiting" && " (waiting for everyone to buffer)"}
      {" "}
      <button onClick={() => void videoRef.current?.requestFullscreen()}>Fullscreen</button>
    </div>
  );
}

function describe(action: LastAction): string {
  const who = action.name ?? "Someone";
  const at = formatTime(action.positionSec);
  switch (action.kind) {
    case "play":
      return `${who} pressed play at ${at}`;
    case "pause":
      return `${who} paused at ${at}`;
    case "seek":
      return `${who} skipped to ${at}`;
    case "stop":
      return `${who} stopped the video`;
    case "source":
      return `${who} loaded a new video`;
    case "wait":
      return `Waiting for ${who} to buffer`;
    case "resume":
      return "Everyone's ready, playing";
  }
}

/** Shows who did what for a few seconds after each change. */
function Toast({ action, version }: { action: LastAction | null; version: number }) {
  const [expired, setExpired] = useState<number | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setExpired(version), 4000);
    return () => window.clearTimeout(timer);
  }, [version]);
  if (!action || expired === version) return null;
  return <p role="status">{describe(action)}</p>;
}

function Chat({
  client,
  messages,
  onJump,
  canJump,
  nowSec,
}: {
  client: RoomClient;
  messages: { id: number; name: string; text: string; movieTimeSec: number }[];
  onJump: (sec: number) => void;
  canJump: boolean;
  nowSec: () => number;
}) {
  const [text, setText] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    client.send({ type: "chat", text: text.trim() });
    setText("");
  }
  return (
    <section>
      <h2>Chat</h2>
      <ul>
        {messages.map((m) => (
          <li key={m.id}>
            {canJump ? (
              <button title="Jump everyone here" onClick={() => onJump(m.movieTimeSec)}>
                {formatTime(m.movieTimeSec)}
              </button>
            ) : (
              formatTime(m.movieTimeSec)
            )}{" "}
            {m.name}: {m.text}
          </li>
        ))}
      </ul>
      <form onSubmit={submit}>
        <input
          value={text}
          maxLength={MAX_CHAT_LENGTH}
          placeholder={`Message at ${formatTime(nowSec())}`}
          onChange={(e) => setText(e.target.value)}
        />{" "}
        <button type="submit">Send</button>
      </form>
    </section>
  );
}
