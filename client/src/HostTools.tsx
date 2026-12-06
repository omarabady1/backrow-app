import { useState, type FormEvent } from "react";
import type { TorrentInfo } from "@watchparty/shared";
import { HELPER_DOWNLOAD_URL, addMagnet, addTorrentFile } from "./helperClient";
import type { HelperState } from "./useHelper";
import type { RoomClient } from "./roomClient";
import { formatBytes } from "./format";

const VIDEO_FILE = /\.(mp4|m4v|webm|mkv|mov)$/i;

/** The host's sheet: load a movie (torrent or link), room settings, and ending the party. */
export function HostTools({
  client,
  helper,
  onRetry,
  waitForBuffering,
  onDone,
}: {
  client: RoomClient;
  helper: HelperState;
  onRetry: () => void;
  waitForBuffering: boolean;
  onDone: () => void;
}) {
  return (
    <>
      <section>
        <h2 id="host-title">Load a movie</h2>
        <p className="lede">It starts for everyone in the room at the same moment.</p>
        <TorrentPicker client={client} helper={helper} onRetry={onRetry} onDone={onDone} />
        <UrlPicker client={client} onDone={onDone} />
      </section>
      <section>
        <div className="row">
          <div>
            <label htmlFor="wait-buffering">
              <b>Wait for slow connections</b>
            </label>
            <p>Pause everyone while someone is still loading.</p>
          </div>
          <span className="switch">
            <input
              id="wait-buffering"
              type="checkbox"
              role="switch"
              checked={waitForBuffering}
              onChange={(e) => client.send({ type: "setWaitForBuffering", enabled: e.target.checked })}
            />
            <span />
          </span>
        </div>
      </section>
      <section>
        <div className="row">
          <div>
            <b>End the party</b>
            <p>Everyone leaves the room, and each person decides whether to keep their copy.</p>
          </div>
          <button
            className="btn btn-out btn-danger"
            onClick={() => {
              if (confirm("End the party for everyone?")) client.send({ type: "endRoom" });
            }}
          >
            End party
          </button>
        </div>
      </section>
    </>
  );
}

/** How to get the helper running, for anyone whose PC doesn't have it yet. */
export function HelperSteps({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="helper-steps">
      <p>Torrents play through the WatchParty Helper, a small app that downloads your own copy while you watch.</p>
      <ol>
        <li>
          <a href={HELPER_DOWNLOAD_URL} target="_blank" rel="noreferrer">
            Download the helper
          </a>
          . If Windows warns it's unrecognised, choose More info, then Run anyway.
        </li>
        <li>Run it. It sits in the system tray, near the clock.</li>
        <li>If your browser asks to let this site reach apps on your device, choose Allow.</li>
      </ol>
      <button className="btn btn-out" onClick={onRetry}>
        Check again
      </button>
    </div>
  );
}

function UrlPicker({ client, onDone }: { client: RoomClient; onDone: () => void }) {
  const [url, setUrl] = useState("");
  function load(event: FormEvent) {
    event.preventDefault();
    if (!url.trim()) return;
    client.send({ type: "setSource", source: { kind: "url", url: url.trim() }, rightsConfirmed: false });
    onDone();
  }
  return (
    <form onSubmit={load}>
      <div className="field">
        <label htmlFor="video-url">Or a direct video link</label>
        <div className="joined">
          <input
            id="video-url"
            className="input"
            value={url}
            placeholder="https://… .mp4 or .webm"
            onChange={(e) => setUrl(e.target.value)}
          />
          <button type="submit" className="btn btn-out">
            Play link
          </button>
        </div>
      </div>
    </form>
  );
}

/** Open a .torrent or paste a magnet, confirm the rights, pick the video file inside. */
function TorrentPicker({
  client,
  helper,
  onRetry,
  onDone,
}: {
  client: RoomClient;
  helper: HelperState;
  onRetry: () => void;
  onDone: () => void;
}) {
  const [magnet, setMagnet] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [rights, setRights] = useState(false);
  const [info, setInfo] = useState<TorrentInfo | null>(null);
  const [fileIndex, setFileIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open(event: FormEvent) {
    event.preventDefault();
    if (!rights) return setError("Tick the box to confirm you have the rights first.");
    if (!file && !magnet.trim()) return setError("Choose a .torrent file or paste a magnet link.");
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const result = file ? await addTorrentFile(file) : await addMagnet(magnet.trim());
      setInfo(result);
      const videos = result.files.filter((f) => VIDEO_FILE.test(f.name));
      const biggest = [...videos].sort((a, b) => b.length - a.length)[0];
      setFileIndex(biggest?.index ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function load() {
    const chosen = info?.files.find((f) => f.index === fileIndex);
    if (!info || !chosen) return;
    client.send({
      type: "setSource",
      rightsConfirmed: rights,
      source: {
        kind: "torrent",
        magnet: info.magnet,
        infoHash: info.infoHash,
        fileIndex: chosen.index,
        fileName: chosen.name.split(/[\\/]/).pop() ?? chosen.name,
        fileSize: chosen.length,
      },
    });
    setInfo(null);
    onDone();
  }

  if (helper.status === "checking") return <p className="lede">Looking for the WatchParty Helper on this PC…</p>;
  if (helper.status === "missing") return <HelperSteps onRetry={onRetry} />;

  if (info) {
    return (
      <fieldset className="files">
        <legend>Which file in {info.name}?</legend>
        {info.files.map((f) => (
          <label key={f.index} className="file">
            <input type="radio" name="torrent-file" checked={fileIndex === f.index} onChange={() => setFileIndex(f.index)} />
            <span className="file-name">{f.name}</span>
            <span className="file-meta num">
              {formatBytes(f.length)}
              {!VIDEO_FILE.test(f.name) ? " · not a video" : /\.(mkv|mov)$/i.test(f.name) ? " · may not play, MP4 is safest" : ""}
            </span>
          </label>
        ))}
        <div className="actions">
          <button className="btn btn-pri" disabled={fileIndex === null} onClick={load}>
            Play for everyone
          </button>
          <button className="btn btn-text" onClick={() => setInfo(null)}>
            Back
          </button>
        </div>
      </fieldset>
    );
  }

  return (
    <form onSubmit={open}>
      <div className="field">
        <label htmlFor="magnet">Torrent</label>
        <div className="joined">
          <input
            id="magnet"
            className="input"
            value={magnet}
            placeholder={file ? file.name : "Paste a magnet link"}
            onChange={(e) => {
              setMagnet(e.target.value);
              setFile(null);
            }}
          />
          <label className="btn btn-out file-btn">
            .torrent file
            <input
              type="file"
              accept=".torrent"
              className="sr-only"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setMagnet("");
              }}
            />
          </label>
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />I have the rights to share
        and watch this.
      </label>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="btn btn-pri" disabled={busy}>
          {busy ? "Finding the files…" : "Open torrent"}
        </button>
      </div>
    </form>
  );
}
