import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type RefObject } from "react";
import {
  MAX_CHAT_LENGTH,
  MAX_NAME_LENGTH,
  expectedPosition,
  formatTime,
  type ChatMessage,
  type CloseReason,
  type LastAction,
  type Member,
  type PlaybackSource,
} from "@watchparty/shared";
import { inviteLink, roomIdentity, saveName, savedName } from "./identity";
import { RoomClient, type RoomSnapshot } from "./roomClient";
import { useVideoSync } from "./useVideoSync";
import { useHelper, type HelperState } from "./useHelper";
import { useTorrentSource, type TorrentSourceState } from "./useTorrentSource";
import { HostTools, HelperSteps } from "./HostTools";
import { decide, release } from "./helperClient";
import { formatBytes, formatSpeed } from "./format";
import { Avatar, Icon, Lobby, Mark, nameColor } from "./ui";

const CLOSED: Record<CloseReason, { title: string; text: string }> = {
  ended: { title: "That's a wrap", text: "The host ended the party. Thanks for watching from the back row." },
  kicked: { title: "You've left the party", text: "The host removed you from this room." },
  full: { title: "Every seat is taken", text: "This room is full. Ask the host to make space, then open the link again." },
  badInvite: {
    title: "This ticket doesn't work",
    text: "The invite link isn't valid, or the party has already ended. Ask the host for a fresh link.",
  },
  replaced: { title: "You're watching in another tab", text: "This room is open in another tab, so this one stepped aside." },
};

export function RoomPage({ code, tokenFromLink }: { code: string; tokenFromLink: string | null }) {
  const identity = useMemo(() => roomIdentity(code, tokenFromLink), [code, tokenFromLink]);
  const [name, setName] = useState<string | null>(() => savedName() || null);

  if (!identity.inviteToken) {
    return (
      <Lobby>
        <div>
          <h1>This link is missing a piece</h1>
          <p className="lede">The invite token is cut off. Ask the host to send the full link again.</p>
        </div>
        <div className="actions">
          <a className="btn btn-out btn-lg" href="/">
            Back to home
          </a>
        </div>
      </Lobby>
    );
  }
  if (!name) return <TakeASeat code={code} onDone={setName} />;
  return <Room code={code} name={name} identity={{ ...identity, inviteToken: identity.inviteToken }} />;
}

function TakeASeat({ code, onDone }: { code: string; onDone: (name: string) => void }) {
  const [value, setValue] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!value.trim()) return;
    saveName(value.trim());
    onDone(value.trim());
  }
  return (
    <Lobby>
      <div>
        <h1>Take a seat</h1>
        <p className="lede">
          You're invited to a Back Row party in room <b className="num">{code}</b>. Tell your friends who just walked in.
        </p>
      </div>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="seat-name">Your name</label>
          <input
            id="seat-name"
            className="input"
            autoFocus
            autoComplete="nickname"
            value={value}
            maxLength={MAX_NAME_LENGTH}
            placeholder="What friends call you"
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
        <div className="actions">
          <button type="submit" className="btn btn-pri btn-lg" disabled={!value.trim()}>
            Join the party
          </button>
        </div>
      </form>
    </Lobby>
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
  const playerRef = useRef<HTMLElement>(null);
  const hostSheet = useRef<HTMLDialogElement>(null);
  const playback = room.playback;
  const source = playback?.source ?? null;
  const { helper, retry } = useHelper(room.isHost || source?.kind === "torrent");
  const torrent = useTorrentSource(room.closedReason ? null : source, helper, client, videoRef);
  const videoUrl = source?.kind === "url" ? source.url : torrent.status === "ready" ? torrent.url : null;
  const { autoplayBlocked, unblock } = useVideoSync(videoRef, client, playback, videoUrl);

  if (room.closedReason) {
    const closed = CLOSED[room.closedReason];
    return (
      <Lobby>
        <div>
          <h1>{closed.title}</h1>
          <p className="lede">{closed.text}</p>
        </div>
        {room.closedReason === "ended" && (room.chat.length > 0 || source) && <Recap room={room} />}
        {source?.kind === "torrent" && helper.status === "ready" && (
          <KeepOrDelete infoHash={source.infoHash} name={source.fileName} size={source.fileSize} />
        )}
        <div className="actions">
          <a className="btn btn-pri btn-lg" href="/">
            Start another party
          </a>
        </div>
      </Lobby>
    );
  }

  const seek = (sec: number) => client.control("seek", sec);
  const openHost = () => hostSheet.current?.showModal();

  return (
    <>
      <header className="bar">
        <Mark />
        <div className="crumb">
          <span className="slash" aria-hidden="true">
            /
          </span>
          <h1>
            Room <span className="num">{code}</span>
          </h1>
        </div>
        <div className="end">
          <Connection room={room} />
          {room.isHost && (
            <button className="btn btn-text hide-sm" onClick={openHost}>
              Host tools
            </button>
          )}
          <CopyInvite code={code} token={identity.inviteToken} />
        </div>
      </header>

      <main className="stage">
        <section className="player" ref={playerRef} aria-label="Player">
          <div className="screen">
            <video ref={videoRef} playsInline preload="auto" />
            <ScreenOverlay
              isHost={room.isHost}
              source={source}
              helper={helper}
              onRetry={retry}
              torrent={torrent}
              autoplayBlocked={autoplayBlocked}
              unblock={unblock}
              openHost={openHost}
            />
            <Toast action={playback?.lastAction ?? null} version={playback?.version ?? 0} />
          </div>
          <Controls
            videoRef={videoRef}
            playerRef={playerRef}
            client={client}
            status={playback?.status ?? "idle"}
            enabled={Boolean(source)}
            chat={room.chat}
            onSeek={seek}
            title={sourceTitle(source)}
          />
        </section>

        <aside className="side">
          <People room={room} client={client} code={code} token={identity.inviteToken} />
          <Chat
            client={client}
            messages={room.chat}
            onJump={seek}
            canJump={Boolean(source)}
            nowSec={() => (playback ? expectedPosition(playback, client.serverNow()) : 0)}
          />
        </aside>
      </main>

      {room.error && (
        <p className="room-alert" role="alert">
          {room.error}
        </p>
      )}

      {room.isHost && (
        <dialog className="sheet" ref={hostSheet} aria-labelledby="host-title">
          <button className="icon-btn sheet-close" aria-label="Close" onClick={() => hostSheet.current?.close()}>
            {Icon.close}
          </button>
          <HostTools
            client={client}
            helper={helper}
            onRetry={retry}
            waitForBuffering={room.settings.waitForBuffering}
            onDone={() => hostSheet.current?.close()}
          />
        </dialog>
      )}
    </>
  );
}

function sourceTitle(source: PlaybackSource | null): { name: string; meta: string } | null {
  if (!source) return null;
  if (source.kind === "torrent") return { name: source.fileName, meta: `${formatBytes(source.fileSize)} · torrent` };
  let file = source.url;
  try {
    file = decodeURIComponent(new URL(source.url).pathname.split("/").pop() || source.url);
  } catch {
    /* keep the raw url */
  }
  return { name: file, meta: "direct link" };
}

function Connection({ room }: { room: RoomSnapshot }) {
  const open = room.connection === "open" && room.joined;
  const text = open
    ? room.roundTripMs !== null
      ? `In sync · ${room.roundTripMs} ms`
      : "In sync"
    : room.connection === "open"
      ? "Joining…"
      : "Reconnecting…";
  return (
    <span className={`conn num ${open ? "" : "wait"}`} role="status">
      {text}
    </span>
  );
}

function useCopy(text: string) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return { copied, copy: () => void navigator.clipboard.writeText(text).then(() => setCopied(true)) };
}

function CopyInvite({ code, token }: { code: string; token: string }) {
  const { copied, copy } = useCopy(inviteLink(code, token));
  return (
    <button className="btn btn-out" onClick={copy}>
      {Icon.link}
      <span aria-live="polite">{copied ? "Link copied" : "Copy invite"}</span>
    </button>
  );
}

function ScreenOverlay({
  isHost,
  source,
  helper,
  onRetry,
  torrent,
  autoplayBlocked,
  unblock,
  openHost,
}: {
  isHost: boolean;
  source: PlaybackSource | null;
  helper: HelperState;
  onRetry: () => void;
  torrent: TorrentSourceState;
  autoplayBlocked: boolean;
  unblock: () => void;
  openHost: () => void;
}) {
  if (!source) {
    return (
      <div className="over">
        <h2>The screen is dark</h2>
        {isHost ? (
          <>
            <p>Load a torrent or a video link and it starts for everyone at once.</p>
            <button className="btn btn-pri btn-lg" onClick={openHost}>
              Load a movie
            </button>
          </>
        ) : (
          <p>The host hasn't picked a movie yet. Grab a snack, it starts for everyone at once.</p>
        )}
      </div>
    );
  }
  if (source.kind === "torrent" && helper.status === "missing") {
    return (
      <div className="over">
        <h2>One step before the movie</h2>
        <HelperSteps onRetry={onRetry} />
      </div>
    );
  }
  if (source.kind === "torrent" && torrent.status === "preparing") {
    return (
      <div className="over">
        <h2>Finding your copy</h2>
        <p>
          Connecting to {source.fileName} ({formatBytes(source.fileSize)}). It downloads to your PC while you watch.
        </p>
      </div>
    );
  }
  if (source.kind === "torrent" && torrent.status === "error") {
    return (
      <div className="over">
        <h2>The torrent didn't start</h2>
        <p role="alert">{torrent.error}</p>
      </div>
    );
  }
  if (autoplayBlocked) {
    return (
      <div className="over">
        <button className="btn btn-pri btn-lg" onClick={unblock}>
          Join the playback
        </button>
        <p>Your browser needs one click before it plays sound.</p>
      </div>
    );
  }
  return null;
}

function Controls({
  videoRef,
  playerRef,
  client,
  status,
  enabled,
  chat,
  onSeek,
  title,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  playerRef: RefObject<HTMLElement | null>;
  client: RoomClient;
  status: string;
  enabled: boolean;
  chat: ChatMessage[];
  onSeek: (sec: number) => void;
  title: { name: string; meta: string } | null;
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
  const shown = dragging ?? time.current;
  const pct = time.duration ? Math.min(100, (shown / time.duration) * 100) : 0;
  const commit = (value: number) => {
    onSeek(value);
    setDragging(null);
  };

  return (
    <div className="deck">
      <div className="track">
        <div className="rail" />
        <div className="fill" style={{ width: `${pct}%` }} />
        <div className="head" style={{ left: `${pct}%` }} />
        {time.duration > 0 &&
          chat.map((m) => (
            <span key={m.id} className="tick" style={{ left: `${Math.min(100, (m.movieTimeSec / time.duration) * 100)}%` }} />
          ))}
        <input
          type="range"
          min={0}
          max={time.duration || 0}
          step={1}
          disabled={!enabled}
          value={shown}
          onChange={(e) => setDragging(Number(e.target.value))}
          // Seek once the person lets go (mouse, touch or keyboard), not on every step of a drag.
          onPointerUp={(e) => commit(Number(e.currentTarget.value))}
          onKeyUp={(e) => commit(Number(e.currentTarget.value))}
          aria-label="Seek"
          aria-valuetext={formatTime(shown)}
        />
      </div>
      <div className="controls">
        <button
          className="play"
          disabled={!enabled}
          aria-label={playing ? "Pause for everyone" : "Play for everyone"}
          onClick={() => client.control(playing ? "pause" : "play", current())}
        >
          {playing ? Icon.pause : Icon.play}
        </button>
        <button className="icon-btn skip" disabled={!enabled} aria-label="Back 10 seconds" onClick={() => onSeek(Math.max(0, current() - 10))}>
          {Icon.back}
        </button>
        <button className="icon-btn skip" disabled={!enabled} aria-label="Forward 10 seconds" onClick={() => onSeek(current() + 10)}>
          {Icon.forward}
        </button>
        <button className="icon-btn" disabled={!enabled} aria-label="Stop for everyone" onClick={() => client.control("stop")}>
          {Icon.stop}
        </button>
        <span className="time num">
          <b>{formatTime(shown)}</b> / {formatTime(time.duration)}
        </span>
        <p className="now-showing">
          {status === "waiting" ? (
            "Waiting for everyone to catch up"
          ) : title ? (
            <>
              <b>{title.name}</b>
              {title.meta}
            </>
          ) : (
            "Nothing loaded yet"
          )}
        </p>
        <button className="icon-btn" aria-label="Fullscreen" onClick={() => void playerRef.current?.requestFullscreen()}>
          {Icon.fullscreen}
        </button>
      </div>
    </div>
  );
}

function describe(action: LastAction): [string | null, string] {
  const who = action.name ?? "Someone";
  const at = formatTime(action.positionSec);
  switch (action.kind) {
    case "play":
      return [who, ` pressed play at ${at}`];
    case "pause":
      return [who, ` paused at ${at}`];
    case "seek":
      return [who, ` skipped to ${at}`];
    case "stop":
      return [who, " stopped the movie"];
    case "source":
      return [who, " loaded a new movie"];
    case "wait":
      return [null, `Waiting for ${who} to catch up`];
    case "resume":
      return [null, "Everyone's caught up, playing"];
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
  const [who, what] = describe(action);
  return (
    <p className="toast num" role="status" key={version}>
      {who && <b>{who}</b>}
      {what}
    </p>
  );
}

function memberState(m: Member): { text: string; buffering: boolean } {
  if (!m.connected) return { text: "Stepped out", buffering: false };
  if (m.buffering) return { text: "Catching up", buffering: true };
  return { text: "Watching", buffering: false };
}

function People({ room, client, code, token }: { room: RoomSnapshot; client: RoomClient; code: string; token: string }) {
  const { copied, copy } = useCopy(inviteLink(code, token));
  const here = room.members.filter((m) => m.connected).length;
  return (
    <section className="card">
      <h2>
        In the room <small className="num">{here === 1 ? "1 here" : `${here} here`}</small>
      </h2>
      <ul className="people">
        {room.members.map((m) => {
          const state = memberState(m);
          return (
            <li key={m.id} className={m.connected ? "" : "off"}>
              <Avatar id={m.id} name={m.name} />
              <div className="who">
                <span>
                  {m.name}
                  {m.id === room.memberId && " (you)"}
                </span>
                {m.isHost && <span className="pill">Host</span>}
              </div>
              {m.stats ? (
                <span
                  className="state num"
                  title={`${formatSpeed(m.stats.downloadBps)} down · ${m.stats.bufferedSec} s ready ahead · ${m.stats.peers} peers`}
                >
                  {Math.round(m.stats.progress * 100)}% · {state.buffering ? <em className="buffering">{state.text}</em> : `${m.stats.bufferedSec} s ahead`}
                </span>
              ) : (
                <span className={`state ${state.buffering ? "buffering" : ""}`}>{state.text}</span>
              )}
              {room.isHost && m.id !== room.memberId && (
                <button
                  className="btn btn-text remove"
                  aria-label={`Remove ${m.name}`}
                  onClick={() => {
                    if (confirm(`Remove ${m.name} from the party?`)) client.send({ type: "kick", memberId: m.id });
                  }}
                >
                  Remove
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {room.members.length <= 1 && (
        <div className="invite-empty">
          <p>Just you so far. Send the invite link to fill the row.</p>
          <div>
            <button className="btn btn-out" onClick={copy}>
              {Icon.link}
              {copied ? "Link copied" : "Copy invite link"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function Chat({
  client,
  messages,
  onJump,
  canJump,
  nowSec,
}: {
  client: RoomClient;
  messages: ChatMessage[];
  onJump: (sec: number) => void;
  canJump: boolean;
  nowSec: () => number;
}) {
  const [text, setText] = useState("");
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    client.send({ type: "chat", text: text.trim() });
    setText("");
  }
  return (
    <section className="card chat">
      <h2>
        Chat <small>{canJump ? "tap a time to take everyone there" : "stamped with the movie time"}</small>
      </h2>
      {messages.length === 0 ? (
        <p className="empty">No messages yet. Everything you send is stamped with the scene it's about.</p>
      ) : (
        <ul className="msgs" ref={list}>
          {messages.map((m) => (
            <li key={m.id}>
              <Avatar id={m.memberId} name={m.name} />
              <div className="meta">
                <b style={{ color: nameColor(m.memberId) }}>{m.name}</b>
                {canJump ? (
                  <button className="stamp num" title="Take everyone to this moment" onClick={() => onJump(m.movieTimeSec)}>
                    {formatTime(m.movieTimeSec)}
                  </button>
                ) : (
                  <span className="stamp num">{formatTime(m.movieTimeSec)}</span>
                )}
              </div>
              <p>{m.text}</p>
            </li>
          ))}
        </ul>
      )}
      <form className="compose" onSubmit={submit}>
        <div className="joined">
          <input
            className="input"
            value={text}
            maxLength={MAX_CHAT_LENGTH}
            placeholder={`Message at ${formatTime(nowSec())}`}
            aria-label="Message"
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="btn btn-pri">
            Send
          </button>
        </div>
      </form>
    </section>
  );
}

/** What the night added up to, from the room as it was when it closed. */
function Recap({ room }: { room: RoomSnapshot }) {
  const title = sourceTitle(room.playback?.source ?? null);
  const people = room.members.length;
  const messages = room.chat.length;
  return (
    <ul className="recap">
      {title && (
        <li>
          <span>Tonight's screening</span>
          <b>{title.name.replace(/\.[a-z0-9]+(\.[a-z0-9]+)*$/i, "").replace(/[_.]+/g, " ")}</b>
        </li>
      )}
      <li>
        <span>In the row</span>
        <b className="num">{people === 1 ? "1 person" : `${people} people`}</b>
      </li>
      <li>
        <span>Chat</span>
        <b className="num">{messages === 1 ? "1 message" : `${messages} messages`}</b>
      </li>
    </ul>
  );
}

/** After the room closes: keep this PC's copy, or delete it now. */
function KeepOrDelete({ infoHash, name, size }: { infoHash: string; name: string; size: number }) {
  const [done, setDone] = useState<string | null>(null);
  async function choose(keep: boolean) {
    try {
      await release(infoHash).catch(() => undefined);
      await decide(infoHash, keep);
      setDone(keep ? "Kept. You'll find it from the helper's tray icon." : "Deleted from this PC.");
    } catch (e) {
      setDone(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <div className="keep">
      <h2>Keep your copy?</h2>
      <p className="lede">
        <b>{name}</b> ({formatBytes(size)}) is on this PC. {done ?? "If you don't choose, it's deleted in 7 days."}
      </p>
      {!done && (
        <div className="actions">
          <button className="btn btn-pri" onClick={() => void choose(true)}>
            Keep it
          </button>
          <button className="btn btn-out" onClick={() => void choose(false)}>
            Delete now
          </button>
        </div>
      )}
    </div>
  );
}
