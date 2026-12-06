import { useEffect, useRef, useState } from "react";
import {
  activeCues,
  lineDirection,
  parseSubtitles,
  titleFromFileName,
  type Cue,
  type SubtitleLanguage,
  type SubtitleResult,
  type SubtitleStream,
} from "@backrow/shared";
import { backrow } from "./desktop";
import type { Player } from "./player";
import type { MovieSubtitles, SubtitleChoice, SubtitleSize } from "./prefs";
import { SUBTITLE_SIZES } from "./prefs";
import { Icon } from "./ui";

/** Ask again for a track inside the file this often while the file is still downloading. */
const GROWING_POLL_MS = 10_000;

/** The playing movie, as far as subtitles care. */
export interface SubtitleTarget {
  /** Names the file, for remembering choices. */
  key: string;
  fileName: string;
  /** For a torrent: lets the app read tracks inside it and match it by fingerprint. */
  file: { infoHash: string; fileIndex: number } | null;
  /** Tracks inside the file (empty until FFmpeg has read it, or when it can't). */
  embedded: SubtitleStream[];
}

export type TrackState =
  | { status: "off" }
  | { status: "loading" }
  /** Read so far; a track inside a file that's still downloading keeps growing. */
  | { status: "ready"; cues: Cue[]; growing: boolean }
  | { status: "error"; error: string };

function choiceKey(choice: SubtitleChoice): string {
  return choice.kind === "off" ? "off" : choice.kind === "file" ? `file:${choice.stream}` : `online:${choice.id}`;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(error);
}

/** The cues of the chosen subtitles. */
export function useSubtitleTrack(target: SubtitleTarget | null, choice: SubtitleChoice): TrackState {
  const key = target ? `${target.key}|${choiceKey(choice)}` : "none";
  const [state, setState] = useState<{ key: string; track: TrackState }>({ key: "", track: { status: "off" } });
  const file = target?.file ?? null;
  const infoHash = file?.infoHash ?? null;
  const fileIndex = file?.fileIndex ?? null;
  const stream = choice.kind === "file" ? choice.stream : null;
  const onlineId = choice.kind === "online" ? choice.id : null;

  useEffect(() => {
    if (!backrow || (stream === null && onlineId === null)) return;
    const api = backrow;
    let cancelled = false;
    let timer: number | undefined;
    const set = (track: TrackState) => !cancelled && setState({ key, track });

    if (onlineId !== null) {
      api.downloadSubtitle(onlineId).then(
        (text) => set({ status: "ready", cues: parseSubtitles(text), growing: false }),
        (error: unknown) => set({ status: "error", error: message(error) }),
      );
    } else if (infoHash !== null && fileIndex !== null && stream !== null) {
      const poll = () =>
        api.embeddedSubtitle(infoHash, fileIndex, stream).then(
          ({ text, complete }) => {
            set({ status: "ready", cues: parseSubtitles(text), growing: !complete });
            if (!complete && !cancelled) timer = window.setTimeout(poll, GROWING_POLL_MS);
          },
          (error: unknown) => set({ status: "error", error: message(error) }),
        );
      void poll();
    }
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, infoHash, fileIndex, stream, onlineId]);

  if (choice.kind === "off" || !target) return { status: "off" };
  if (!backrow) return { status: "error", error: "Subtitles work in the BackRow app." };
  if (choice.kind === "file" && !target.file) return { status: "off" };
  return state.key === key ? state.track : { status: "loading" };
}

export type SearchState =
  | { status: "idle" }
  | { status: "searching" }
  | { status: "done"; results: SubtitleResult[] }
  | { status: "error"; error: string };

/** Online results for the playing movie; searches once per movie, the first time it's wanted. */
export function useSubtitleSearch(target: SubtitleTarget | null, wanted: boolean): SearchState {
  const [state, setState] = useState<{ key: string; search: SearchState }>({ key: "", search: { status: "idle" } });
  const key = target?.key ?? "";
  const fileName = target?.fileName ?? "";
  const infoHash = target?.file?.infoHash ?? null;
  const fileIndex = target?.file?.fileIndex ?? null;
  // A search that failed runs again the next time the menu opens.
  const settled = state.key === key && (state.search.status === "searching" || state.search.status === "done");
  const inFlight = useRef<string | null>(null);
  const failed = useRef<string | null>(null);

  useEffect(() => {
    if (!wanted) {
      failed.current = null;
      return;
    }
    if (!key || settled || inFlight.current === key || failed.current === key || !backrow) return;
    inFlight.current = key;
    // Answers are labelled with their movie, so one that arrives after the movie changed is ignored.
    const set = (search: SearchState) => setState({ key, search });
    void Promise.resolve().then(() => set({ status: "searching" }));
    const file = infoHash !== null && fileIndex !== null ? { infoHash, fileIndex } : null;
    backrow
      .searchSubtitles(fileName, file)
      .then(
        (results) => set({ status: "done", results }),
        (error: unknown) => {
          failed.current = key;
          set({ status: "error", error: message(error) });
        },
      )
      .finally(() => {
        if (inFlight.current === key) inFlight.current = null;
      });
  }, [wanted, key, settled, fileName, infoHash, fileIndex]);

  if (!backrow) return { status: "error", error: "Subtitle search works in the BackRow app." };
  return state.key === key ? state.search : { status: "idle" };
}

/** Draws the current line over the picture, following the video's own clock. */
export function SubtitleLayer({
  player,
  track,
  offsetSec,
  size,
}: {
  player: Player;
  track: TrackState;
  offsetSec: number;
  size: SubtitleSize;
}) {
  const cues = track.status === "ready" ? track.cues : null;
  const [showing, setShowing] = useState<Cue[]>([]);

  useEffect(() => {
    if (!cues) return;
    let frame = 0;
    let last: Cue[] = [];
    const tick = () => {
      const now = activeCues(cues, player.time - offsetSec);
      if (now.length !== last.length || now.some((c, i) => c !== last[i])) {
        last = now;
        setShowing(now);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [cues, player, offsetSec]);

  if (!cues || showing.length === 0) return null;
  const lines = (cues: Cue[]) =>
    cues.flatMap((cue, c) =>
      cue.lines.map((runs, l) => (
        <p key={`${c}-${l}`} dir={lineDirection(runs.map((r) => r.text).join(""))}>
          <span>{runs.map((run, r) => (run.italic ? <i key={r}>{run.text}</i> : <span key={r}>{run.text}</span>))}</span>
        </p>
      )),
    );
  const top = showing.filter((c) => c.top);
  const bottom = showing.filter((c) => !c.top);
  return (
    <>
      {top.length > 0 && <div className={`subtitle subtitle-top subtitle-${size}`}>{lines(top)}</div>}
      {bottom.length > 0 && <div className={`subtitle subtitle-${size}`}>{lines(bottom)}</div>}
    </>
  );
}

type Tab = "file" | SubtitleLanguage;

const LANGUAGE_NAMES = new Intl.DisplayNames(["en"], { type: "language" });

function languageName(code: string | null): string | null {
  if (!code) return null;
  try {
    const name = LANGUAGE_NAMES.of(code);
    return name && name !== code ? name : code;
  } catch {
    return code;
  }
}

/** "English SDH", "Arabic · Forced", "Track 4" */
export function streamLabel(stream: SubtitleStream): { name: string; meta: string } {
  const language = languageName(stream.language);
  const name = stream.title ?? language ?? `Track ${stream.index}`;
  const meta = [
    stream.title && language && !stream.title.toLowerCase().includes(language.toLowerCase()) ? language : null,
    stream.isForced ? "Forced" : null,
    stream.isDefault ? "Default" : null,
    stream.isText ? null : "Picture subtitles, can't be shown",
  ].filter(Boolean);
  return { name, meta: meta.join(" · ") };
}

/** What's on, in a few words, for the menu's heading and the shortcut hints. */
export function choiceLabel(choice: SubtitleChoice, embedded: SubtitleStream[]): string {
  if (choice.kind === "off") return "Off";
  if (choice.kind === "online") return `${choice.language === "ar" ? "Arabic" : "English"} · ${choice.release}`;
  const stream = embedded.find((s) => s.index === choice.stream);
  return stream ? streamLabel(stream).name : `Track ${choice.stream}`;
}

function compactCount(n: number): string {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

export function formatOffset(sec: number): string {
  if (Math.abs(sec) < 0.05) return "On time";
  return `${Math.abs(sec).toFixed(1)} s ${sec > 0 ? "later" : "earlier"}`;
}

/** The subtitle menu: tracks inside the file, Arabic and English from OpenSubtitles, timing and size. */
export function SubtitleMenu({
  target,
  subs,
  track,
  search,
  size,
  onChoose,
  onOffset,
  onSize,
  onClose,
}: {
  target: SubtitleTarget | null;
  subs: MovieSubtitles;
  track: TrackState;
  search: SearchState;
  size: SubtitleSize;
  onChoose: (choice: SubtitleChoice) => void;
  onOffset: (sec: number) => void;
  onSize: (size: SubtitleSize) => void;
  onClose: () => void;
}) {
  const { choice } = subs;
  const embedded = target?.embedded ?? [];
  // Open where the current subtitles are; with none, at the file's own tracks if it has any.
  const [tab, setTab] = useState<Tab>(() =>
    choice.kind === "online" ? choice.language : choice.kind === "file" || embedded.some((s) => s.isText) ? "file" : "ar",
  );
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Focus the menu itself, so Tab moves through it and Escape closes it.
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element;
      if (!ref.current?.contains(el) && !el.closest("[data-subtitle-toggle]")) onClose();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [onClose]);

  const results = search.status === "done" ? search.results : [];
  const counts: Record<Tab, number | null> = {
    file: embedded.length,
    ar: search.status === "done" ? results.filter((r) => r.language === "ar").length : null,
    en: search.status === "done" ? results.filter((r) => r.language === "en").length : null,
  };
  const tabs: { id: Tab; label: string }[] = [
    { id: "file", label: "In the file" },
    { id: "ar", label: "Arabic" },
    { id: "en", label: "English" },
  ];
  const loadingThis = (c: SubtitleChoice) => track.status === "loading" && choiceKey(c) === choiceKey(choice);
  const title = target ? titleFromFileName(target.fileName) : null;

  return (
    <div className="subs-menu" ref={ref} role="dialog" aria-label="Subtitles" tabIndex={-1}>
      <div className="subs-head">
        <h2>Subtitles</h2>
        {choice.kind !== "off" && (
          <button className="btn btn-text" onClick={() => onChoose({ kind: "off" })}>
            Turn off
          </button>
        )}
      </div>

      <div className="segmented" role="tablist" aria-label="Where subtitles come from">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}
            {counts[t.id] !== null && <span className="num">{counts[t.id]}</span>}
          </button>
        ))}
      </div>

      <div className="subs-list" role="tabpanel">
        {tab === "file" ? (
          embedded.length === 0 ? (
            <p className="subs-note">
              {target?.file
                ? "This file has no subtitles of its own. Try Arabic or English."
                : "Subtitles inside a file can only be read from torrents."}
            </p>
          ) : (
            <ul>
              {embedded.map((s) => {
                const c: SubtitleChoice = { kind: "file", stream: s.index };
                const label = streamLabel(s);
                const on = choice.kind === "file" && choice.stream === s.index;
                return (
                  <li key={s.index}>
                    <button className="subs-row" aria-pressed={on} disabled={!s.isText} onClick={() => onChoose(c)}>
                      <span className="subs-text">
                        <b dir="auto">{label.name}</b>
                        {label.meta && <small>{label.meta}</small>}
                      </span>
                      <RowState on={on} loading={loadingThis(c)} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : search.status === "searching" || search.status === "idle" ? (
          <p className="subs-note">Searching OpenSubtitles…</p>
        ) : search.status === "error" ? (
          <p className="subs-note alert" role="alert">
            {search.error}
          </p>
        ) : (
          <SearchResults
            results={results.filter((r) => r.language === tab)}
            language={tab}
            title={title ? `${title.title}${title.year ? ` (${title.year})` : ""}` : "this movie"}
            choice={choice}
            loading={loadingThis}
            onChoose={onChoose}
          />
        )}
      </div>

      {track.status === "error" && (
        <p className="subs-note alert subs-error" role="alert">
          {track.error}
        </p>
      )}
      {track.status === "ready" && track.growing && (
        <p className="subs-note subs-error">Reading the rest as the movie downloads. Later lines appear as it arrives.</p>
      )}

      <div className="subs-foot">
        <div className="subs-setting">
          <span>Timing</span>
          <div className="stepper">
            <button className="icon-btn" aria-label="Show subtitles earlier" onClick={() => onOffset(subs.offsetSec - 0.5)}>
              {Icon.minus}
            </button>
            <button
              className="stepper-value num"
              title="Back to on time"
              aria-label={`Subtitle timing: ${formatOffset(subs.offsetSec)}. Reset`}
              onClick={() => onOffset(0)}
            >
              {formatOffset(subs.offsetSec)}
            </button>
            <button className="icon-btn" aria-label="Show subtitles later" onClick={() => onOffset(subs.offsetSec + 0.5)}>
              {Icon.plus}
            </button>
          </div>
        </div>
        <div className="subs-setting">
          <span id="subs-size">Size</span>
          <div className="segmented small" role="radiogroup" aria-labelledby="subs-size">
            {SUBTITLE_SIZES.map((s) => (
              <button key={s} role="radio" aria-checked={size === s} onClick={() => onSize(s)}>
                {s === "small" ? "S" : s === "medium" ? "M" : "L"}
                <span className="sr-only">{s}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function SearchResults({
  results,
  language,
  title,
  choice,
  loading,
  onChoose,
}: {
  results: SubtitleResult[];
  language: SubtitleLanguage;
  title: string;
  choice: SubtitleChoice;
  loading: (c: SubtitleChoice) => boolean;
  onChoose: (c: SubtitleChoice) => void;
}) {
  if (results.length === 0) {
    return (
      <p className="subs-note">
        No {language === "ar" ? "Arabic" : "English"} subtitles found for {title}.
      </p>
    );
  }
  return (
    <>
      <ul>
        {results.map((r) => {
          const c: SubtitleChoice = { kind: "online", id: r.id, language: r.language, release: r.release };
          const on = choice.kind === "online" && choice.id === r.id;
          const meta = [
            r.matchesFile ? "Made for this file" : null,
            `${compactCount(r.downloads)} downloads`,
            r.hearingImpaired ? "Hearing impaired" : null,
          ].filter(Boolean);
          return (
            <li key={r.id}>
              <button className="subs-row" aria-pressed={on} title={r.release} onClick={() => onChoose(c)}>
                <span className="subs-text">
                  <b>{r.release}</b>
                  <small className={r.matchesFile ? "match" : ""}>{meta.join(" · ")}</small>
                </span>
                <RowState on={on} loading={loading(c)} />
              </button>
            </li>
          );
        })}
      </ul>
      <p className="subs-note fine">From OpenSubtitles. Each new pick counts toward your 5 downloads a day.</p>
    </>
  );
}

function RowState({ on, loading }: { on: boolean; loading: boolean }) {
  if (loading) return <span className="subs-state">Loading…</span>;
  return on ? <span className="subs-state on">{Icon.check}</span> : null;
}
