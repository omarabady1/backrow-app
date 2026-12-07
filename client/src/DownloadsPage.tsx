import { useEffect, useState } from "react";
import type { AppSettings, DownloadEntry } from "@backrow/shared";
import { api } from "./desktop";
import { formatBytes } from "./format";
import { SpeedLimit } from "./DownloadCard";
import { useSubtitleStyle } from "./prefs";
import { SubtitleLookFields } from "./subtitles";
import { Lobby } from "./ui";

const STATE: Record<DownloadEntry["state"], string> = {
  active: "In use by a party",
  pending: "Keep or delete?",
  kept: "Kept",
};

/** The movies BackRow downloaded, what happens to them, and the app's settings. */
export function DownloadsPage() {
  const [downloads, setDownloads] = useState<DownloadEntry[] | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [folder, setFolder] = useState("");
  const [version, setVersion] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [subtitleLook, setSubtitleLook] = useSubtitleStyle();

  useEffect(() => {
    const app = api();
    Promise.all([app.downloads(), app.settings(), app.downloadFolder(), app.version()]).then(
      ([d, s, f, v]) => {
        setDownloads(d);
        setSettings(s);
        setFolder(f);
        setVersion(v);
      },
      (e: Error) => setError(e.message),
    );
  }, []);

  const run = (work: Promise<unknown>) => {
    setError(null);
    return work.catch((e: Error) => setError(e.message));
  };
  const decide = (infoHash: string, keep: boolean) =>
    run(
      api()
        .decide(infoHash, keep)
        .then(({ downloads, problem }) => {
          setDownloads(downloads);
          if (problem) setError(problem);
        }),
    );
  const update = (patch: Partial<AppSettings>) => run(api().updateSettings(patch).then(setSettings));
  const changeFolder = () =>
    run(
      (async () => {
        const picked = await api().chooseFolder();
        if (!picked) return;
        setSettings(await api().updateSettings({ downloadFolder: picked }));
        setFolder(await api().downloadFolder());
      })(),
    );

  return (
    <Lobby>
      <div>
        <h1>Downloads</h1>
        <p className="lede">
          Movies from your parties. When a party ends you choose to keep or delete your copy. Kept movies move to the
          Kept folder; unanswered ones are deleted after 7 days.
        </p>
      </div>
      {downloads && downloads.length === 0 && <p className="lede">Nothing downloaded yet.</p>}
      {downloads?.map((d) => (
        <div className="keep" key={d.infoHash}>
          <p className="lede">
            <b>{d.name}</b> ({formatBytes(d.sizeBytes)}) · {STATE[d.state]}
            {d.state === "pending" && d.deleteAt !== null && `, deleted ${new Date(d.deleteAt).toLocaleDateString()} otherwise`}
          </p>
          <div className="actions">
            {d.state === "pending" && (
              <button className="btn btn-pri" onClick={() => void decide(d.infoHash, true)}>
                Keep it
              </button>
            )}
            {d.state !== "active" && (
              <button className="btn btn-out" onClick={() => void run(api().reveal(d.infoHash))}>
                Show in folder
              </button>
            )}
            {d.state !== "active" && (
              <button className="btn btn-out btn-danger" onClick={() => void decide(d.infoHash, false)}>
                Delete
              </button>
            )}
          </div>
        </div>
      ))}
      {settings && (
        <section className="settings" aria-label="Settings">
          <div className="row">
            <div>
              <b>Movies folder</b>
              <p className="path" title={folder}>
                {folder}
              </p>
              <p>Parties download into Temp inside it, and kept movies move to Kept. Changing it affects new downloads.</p>
            </div>
            <button className="btn btn-out" onClick={() => void changeFolder()}>
              Change
            </button>
          </div>
          <div className="row">
            <div>
              <label htmlFor="download-limit">
                <b>Download speed</b>
              </label>
              <p>Leave room for the rest of your internet. Pause and resume from the room while you watch.</p>
            </div>
            <SpeedLimit
              id="download-limit"
              value={settings.downloadLimitKBps}
              onChange={(kbps) => void update({ downloadLimitKBps: kbps })}
            />
          </div>
          <div className="row">
            <div>
              <label htmlFor="always-keep">
                <b>Always keep</b>
              </label>
              <p>Keep every movie without asking when a party ends.</p>
            </div>
            <span className="switch">
              <input
                id="always-keep"
                type="checkbox"
                role="switch"
                checked={settings.alwaysKeep}
                onChange={(e) => void update({ alwaysKeep: e.target.checked })}
              />
              <span />
            </span>
          </div>
          <div className="field">
            <label htmlFor="upload-limit">Upload limit (KB/s)</label>
            <input
              id="upload-limit"
              className="input"
              type="number"
              min={1}
              defaultValue={settings.uploadLimitKBps}
              onBlur={(e) => {
                const kbps = Number(e.target.value);
                if (kbps >= 1 && kbps !== settings.uploadLimitKBps) void update({ uploadLimitKBps: kbps });
              }}
            />
          </div>
          <div className="subs-look">
            <div>
              <b>Subtitles</b>
              <p>How your subtitles look. Only you see this, and you can also change it from the subtitle menu while you watch.</p>
            </div>
            <div className="subs-preview" aria-hidden="true">
              <div className={`subtitle subtitle-${subtitleLook.size} subtitle-bg-${subtitleLook.background}`}>
                <p dir="rtl">
                  <span>أهلاً بكم في الصف الأخير</span>
                </p>
                <p dir="ltr">
                  <span>Welcome to the back row.</span>
                </p>
              </div>
            </div>
            <SubtitleLookFields look={subtitleLook} onLook={setSubtitleLook} />
          </div>
        </section>
      )}
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <p className="lede">
        BackRow {version}. Includes <a href="https://ffmpeg.org">FFmpeg</a>, under the{" "}
        <a href="https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html">LGPL 2.1</a>.
      </p>
      <div className="actions">
        <a className="btn btn-out" href="/">
          Back to home
        </a>
      </div>
    </Lobby>
  );
}
