import { useState } from "react";
import { DELAY_STEP_SEC, MAX_DELAY_SEC, type PlaybackSource } from "@backrow/shared";
import { formatBytes } from "./format";
import { sameCut, type MovieCopy } from "./useMovieCopy";

/** "In step", or how far this person's copy is held back or moved ahead. */
export function formatDelay(sec: number): string {
  if (Math.abs(sec) < 0.01) return "In step";
  return `${Math.abs(sec).toFixed(1)} s ${sec > 0 ? "later" : "earlier"}`;
}

/**
 * Which copy of the movie this PC plays. With the room's torrent: a way to use a file already on
 * this PC instead. With an own copy: whether it matches the room's (and is shared with friends),
 * a timing nudge for a different release, and the way back to the torrent.
 */
export function CopyCard({ source, copy }: { source: PlaybackSource; copy: MovieCopy }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (source.kind === "url") return null;
  const torrent = source.kind === "torrent";

  const pick = () => {
    setBusy(true);
    setError(null);
    copy
      .pickOwn()
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  };
  const nudge = (by: number) =>
    copy.setDelay(Math.round(Math.max(-MAX_DELAY_SEC, Math.min(MAX_DELAY_SEC, copy.timing.delaySec + by)) * 10) / 10);
  const alert = error && (
    <p className="alert" role="alert">
      {error}
    </p>
  );

  if (copy.ownMissing) {
    return (
      <section className="card download" aria-label="Your copy">
        <h2>Your copy</h2>
        <p className="download-note">The file you picked for this movie was moved or changed{torrent ? ", so the torrent plays for now" : ""}.</p>
        <div className="download-actions">
          <button className="btn btn-out btn-sm" disabled={busy} onClick={pick}>
            Pick it again
          </button>
          {torrent && (
            <button className="btn btn-text btn-sm" onClick={copy.useRoomCopy}>
              Keep the torrent
            </button>
          )}
        </div>
        {alert}
      </section>
    );
  }

  if (!copy.own) {
    // The room's torrent plays; a file from the host's PC has no copy here yet (the screen asks for one).
    if (!torrent) return null;
    return (
      <section className="card download" aria-label="Your copy">
        <h2>Have it already?</h2>
        <p className="download-note">Play a copy from your PC instead of downloading this one. It can be another release.</p>
        <div className="download-actions">
          <button className="btn btn-out btn-sm" disabled={busy} onClick={pick}>
            Use a copy on my PC
          </button>
        </div>
        {alert}
      </section>
    );
  }

  const { match, sharing } = copy;
  const notes: string[] = [];
  if (sharing === "checking") notes.push("Checking it against the torrent's file…");
  if (sharing === "sharing") notes.push("It's the torrent's exact file, so friends still downloading get it from you too. BackRow only reads it.");
  if (match?.speedUp) {
    notes.push(
      `It runs at another frame rate (PAL), so BackRow plays it at the film's own speed.${sameCut(match) ? ` Allowing for that, it matches ${possessive(match.against)} copy.` : ""}`,
    );
  }
  if (match && sameCut(match)) {
    if (sharing !== "sharing" && !match.speedUp) notes.push(`Same length as ${possessive(match.against)} copy, so it should line up.`);
  } else if (match) {
    const gap = Math.abs(match.gapSec);
    notes.push(
      `It's ${gap < 10 ? gap.toFixed(1) : Math.round(gap)} s ${match.gapSec > 0 ? "longer" : "shorter"} than ${possessive(match.against)} copy, maybe an extra logo or a trimmed intro. If it's out of step, nudge it below.`,
    );
  }

  return (
    <section className="card download" aria-label="Your copy">
      <h2>
        Your copy <small className="num">{formatBytes(copy.own.size)}</small>
      </h2>
      <p className="copy-name" title={copy.own.name}>
        {copy.own.name}
      </p>
      {notes.map((note) => (
        <p key={note} className="download-note">
          {note}
        </p>
      ))}
      <div className="download-actions" role="group" aria-label="Your copy's timing">
        <button className="btn btn-out btn-sm" onClick={() => nudge(-DELAY_STEP_SEC)} aria-label={`Earlier by ${DELAY_STEP_SEC} seconds`}>
          Earlier
        </button>
        <span className="num" aria-live="polite">
          {formatDelay(copy.timing.delaySec)}
        </span>
        <button className="btn btn-out btn-sm" onClick={() => nudge(DELAY_STEP_SEC)} aria-label={`Later by ${DELAY_STEP_SEC} seconds`}>
          Later
        </button>
      </div>
      <p className="download-note">Ahead of everyone? Press Later. Behind? Press Earlier. Only your screen moves.</p>
      <div className="download-actions">
        <button className="btn btn-text btn-sm" disabled={busy} onClick={pick}>
          Pick another file
        </button>
        {torrent && (
          <button className="btn btn-text btn-sm" onClick={copy.useRoomCopy}>
            Download the torrent instead
          </button>
        )}
      </div>
      {alert}
    </section>
  );
}

function possessive(name: string): string {
  if (name === "the torrent") return "the torrent's";
  return name.endsWith("s") ? `${name}'` : `${name}'s`;
}
