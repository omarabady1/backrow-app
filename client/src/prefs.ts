import { useCallback, useState } from "react";
import type { SubtitleLanguage } from "@backrow/shared";

// This person's own player settings, kept on this PC. Nothing here goes to the room.

function load<T>(key: string, fallback: T, valid: (value: unknown) => boolean): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const value: unknown = JSON.parse(raw);
    return valid(value) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the setting lasts until the window closes.
  }
}

/** A setting kept in localStorage under a fixed key. */
export function useStored<T>(key: string, fallback: T, valid: (value: unknown) => boolean) {
  const [value, setValue] = useState<T>(() => load(key, fallback, valid));
  const update = useCallback(
    (next: T | ((prev: T) => T)) =>
      setValue((prev) => {
        const value = typeof next === "function" ? (next as (prev: T) => T)(prev) : next;
        save(key, value);
        return value;
      }),
    [key],
  );
  return [value, update] as const;
}

export interface Sound {
  /** 0 to 1. */
  volume: number;
  muted: boolean;
}

export const isSound = (v: unknown): boolean =>
  typeof v === "object" && v !== null && typeof (v as Sound).volume === "number" && typeof (v as Sound).muted === "boolean";

export type SubtitleSize = "small" | "medium" | "large";
export const SUBTITLE_SIZES: SubtitleSize[] = ["small", "medium", "large"];

/** Where lines sit: near the bottom of the screen (in the black bar of a wide movie), on the picture, or higher up it. */
export type SubtitlePosition = "bottom" | "picture" | "high";
export const SUBTITLE_POSITIONS: SubtitlePosition[] = ["bottom", "picture", "high"];

/** Outlined text on its own, or on a see-through dark box. */
export type SubtitleBackground = "none" | "box";
export const SUBTITLE_BACKGROUNDS: SubtitleBackground[] = ["none", "box"];

/** How this person's subtitles look. Each person picks their own; the room never sees it. */
export interface SubtitleStyle {
  size: SubtitleSize;
  position: SubtitlePosition;
  background: SubtitleBackground;
}

const isSubtitleStyle = (v: unknown): boolean => {
  const s = v as SubtitleStyle;
  return (
    typeof v === "object" &&
    v !== null &&
    SUBTITLE_SIZES.includes(s.size) &&
    SUBTITLE_POSITIONS.includes(s.position) &&
    SUBTITLE_BACKGROUNDS.includes(s.background)
  );
};

/** This person's subtitle look, shared by the player's menu and the settings page. */
export function useSubtitleStyle() {
  // Size used to be kept on its own: carry it over.
  const [size] = useState(() =>
    load<SubtitleSize>("backrow.subtitleSize", "medium", (v) => SUBTITLE_SIZES.includes(v as SubtitleSize)),
  );
  return useStored<SubtitleStyle>("backrow.subtitleStyle", { size, position: "bottom", background: "none" }, isSubtitleStyle);
}

/** Which subtitles this person shows for one movie. */
export type SubtitleChoice =
  | { kind: "off" }
  | { kind: "file"; stream: number }
  | { kind: "online"; id: string; language: SubtitleLanguage; release: string };

export interface MovieSubtitles {
  choice: SubtitleChoice;
  /** The last subtitles shown, so C can turn them back on. */
  last: SubtitleChoice | null;
  /** Positive shows each line later, negative earlier. */
  offsetSec: number;
}

const NO_SUBTITLES: MovieSubtitles = { choice: { kind: "off" }, last: null, offsetSec: 0 };

function loadMovie(key: string | null): MovieSubtitles {
  if (!key) return NO_SUBTITLES;
  return load(`backrow.subtitles.${key}`, NO_SUBTITLES, (v) => typeof v === "object" && v !== null && "choice" in v);
}

/** The subtitle choice for the movie playing (key names the file), remembered per movie. */
export function useMovieSubtitles(key: string | null) {
  const [state, setState] = useState(() => ({ key, value: loadMovie(key) }));
  let current = state;
  if (state.key !== key) {
    // A different movie: pick up what this person chose for it last time.
    current = { key, value: loadMovie(key) };
    setState(current);
  }
  const update = useCallback(
    (patch: (prev: MovieSubtitles) => Partial<MovieSubtitles>) =>
      setState((s) => {
        const value = { ...s.value, ...patch(s.value) };
        if (s.key) save(`backrow.subtitles.${s.key}`, value);
        return { key: s.key, value };
      }),
    [],
  );
  return [current.value, update] as const;
}
