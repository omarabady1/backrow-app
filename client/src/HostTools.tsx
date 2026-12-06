import { useState, type FormEvent } from "react";
import type { TorrentInfo } from "@watchparty/shared";
import { addMagnet, addTorrentFile } from "./helperClient";
import type { HelperState } from "./useHelper";
import type { RoomClient } from "./roomClient";
import { formatBytes } from "./format";

const VIDEO_FILE = /\.(mp4|m4v|webm|mkv|mov)$/i;

export function HostTools({
  client,
  helper,
  waitForBuffering,
}: {
  client: RoomClient;
  helper: HelperState;
  waitForBuffering: boolean;
}) {
  return (
    <section>
      <h2>Host</h2>
      <TorrentPicker client={client} helper={helper} />
      <UrlPicker client={client} />
      <p>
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
      </p>
    </section>
  );
}

function UrlPicker({ client }: { client: RoomClient }) {
  const [url, setUrl] = useState("");
  function load(event: FormEvent) {
    event.preventDefault();
    if (url.trim()) {
      client.send({ type: "setSource", source: { kind: "url", url: url.trim() }, rightsConfirmed: false });
    }
  }
  return (
    <form onSubmit={load}>
      <h3>Or a direct video link</h3>
      <label>
        Video URL (MP4 or WebM) <input value={url} size={50} onChange={(e) => setUrl(e.target.value)} />
      </label>{" "}
      <button type="submit">Load for everyone</button>
    </form>
  );
}

/** Open a .torrent or paste a magnet, confirm the rights, pick the video file inside. */
function TorrentPicker({ client, helper }: { client: RoomClient; helper: HelperState }) {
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
    if (!file && !magnet.trim()) return setError("Open a .torrent file or paste a magnet link.");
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
  }

  if (helper.status !== "ready") {
    return <p>To play a torrent, start the WatchParty Helper on this PC first (see below).</p>;
  }

  return (
    <div>
      <form onSubmit={open}>
        <h3>Torrent</h3>
        <p>
          <label>
            .torrent file{" "}
            <input type="file" accept=".torrent" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>{" "}
          or{" "}
          <label>
            magnet link <input value={magnet} size={40} onChange={(e) => setMagnet(e.target.value)} />
          </label>
        </p>
        <p>
          <label>
            <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} /> I have
            the rights to share and watch this.
          </label>
        </p>
        <button type="submit" disabled={busy}>
          {busy ? "Finding the files…" : "Open torrent"}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {info && (
        <fieldset>
          <legend>Which file? ({info.name})</legend>
          {info.files.map((f) => (
            <p key={f.index}>
              <label>
                <input
                  type="radio"
                  name="torrent-file"
                  checked={fileIndex === f.index}
                  onChange={() => setFileIndex(f.index)}
                />{" "}
                {f.name} ({formatBytes(f.length)})
                {!VIDEO_FILE.test(f.name) && " (not a video)"}
                {/\.(mkv|mov)$/i.test(f.name) && " (may not play in the browser; MP4 is safest)"}
              </label>
            </p>
          ))}
          <button disabled={fileIndex === null} onClick={load}>
            Load for everyone
          </button>
        </fieldset>
      )}
    </div>
  );
}
