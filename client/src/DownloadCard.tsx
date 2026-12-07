import { useEffect, useState } from "react";
import { DOWNLOAD_LIMITS_KBPS, type FileStatus } from "@backrow/shared";
import { backrow } from "./desktop";
import { formatSpeed } from "./format";
import { Icon } from "./ui";

const POLL_MS = 2000;

export function limitLabel(kbps: number): string {
  if (kbps === 0) return "No limit";
  // In Mbps, like the speeds shown in the room and like internet plans.
  return `${Math.round(((kbps * 8) / 1000) * 10) / 10} Mbps`;
}

/** The speed limits to offer, with the saved one even if it isn't a usual choice. */
export function limitOptions(current: number): number[] {
  return DOWNLOAD_LIMITS_KBPS.includes(current) ? DOWNLOAD_LIMITS_KBPS : [...DOWNLOAD_LIMITS_KBPS, current];
}

/** A speed limit picker, saved to the app's settings. */
export function SpeedLimit({ value, onChange, id }: { value: number; onChange: (kbps: number) => void; id: string }) {
  return (
    <select id={id} className="select" value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {limitOptions(value).map((kbps) => (
        <option key={kbps} value={kbps}>
          {limitLabel(kbps)}
        </option>
      ))}
    </select>
  );
}

/** This PC's copy of the movie: how far along it is, pause or resume, and a speed limit. */
export function DownloadCard({ infoHash, fileIndex }: { infoHash: string; fileIndex: number }) {
  const [status, setStatus] = useState<FileStatus | null>(null);
  const [limit, setLimit] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!backrow) return;
    const api = backrow;
    let live = true;
    // Until the torrent has joined, the app says it isn't loaded: the card waits.
    const poll = () => api.fileStatus(infoHash, fileIndex).then((s) => live && setStatus(s), () => undefined);
    void poll();
    const timer = window.setInterval(poll, POLL_MS);
    api.settings().then((s) => live && setLimit(s.downloadLimitKBps), () => undefined);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [infoHash, fileIndex]);

  if (!backrow || !status) return null;
  const api = backrow;
  const pct = Math.floor(status.progress * 100);
  const done = status.progress >= 1;

  const togglePause = () => {
    setBusy(true);
    setError(null);
    api
      .pauseDownloads(!status.paused)
      .then((paused) => setStatus((s) => s && { ...s, paused }), (e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };
  const changeLimit = (kbps: number) => {
    setLimit(kbps);
    setError(null);
    api.updateSettings({ downloadLimitKBps: kbps }).catch((e: Error) => setError(e.message));
  };

  return (
    <section className="card download" aria-label="Your download">
      <h2>
        Your download
        <small className="num">
          {done ? "Downloaded" : status.paused ? `Paused at ${pct}%` : `${pct}% · ${formatSpeed(status.downloadBps)}`}
        </small>
      </h2>
      <div className="meter" role="progressbar" aria-label="Downloaded" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <span style={{ width: `${pct}%` }} />
      </div>
      {!done && (
        <div className="download-actions">
          <button className="btn btn-out btn-sm" disabled={busy} onClick={togglePause}>
            {status.paused ? Icon.play : Icon.pause}
            {status.paused ? "Resume" : "Pause"}
          </button>
          {limit !== null && (
            <label className="limit" htmlFor="room-speed-limit">
              Speed
              <SpeedLimit id="room-speed-limit" value={limit} onChange={changeLimit} />
            </label>
          )}
        </div>
      )}
      {status.paused && !done && <p className="download-note">Playback carries on with what's already downloaded.</p>}
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
