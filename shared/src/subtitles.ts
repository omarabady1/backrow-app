// Subtitle text (SRT or WebVTT) as timed cues, for the player's own subtitle layer.

import type { SubtitleLanguage } from "./desktop.js";

export interface Cue {
  startSec: number;
  endSec: number;
  /** Lines of text; a run inside <i>…</i> is marked italic. */
  lines: CueRun[][];
  /** Placed at the top of the picture ({an8} and friends), usually so it doesn't cover on-screen text. */
  top: boolean;
}

export interface CueRun {
  text: string;
  italic: boolean;
}

const TIMING = /((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})/;

/** Reads SRT or WebVTT. Styling tags other than italics are dropped; cues come back sorted by start. */
export function parseSubtitles(text: string): Cue[] {
  const cues: Cue[] = [];
  const blocks = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n");
    const at = lines.findIndex((line) => TIMING.test(line));
    if (at < 0) continue;
    const m = TIMING.exec(lines[at]!)!;
    const startSec = toSeconds(m[1]!);
    const endSec = toSeconds(m[2]!);
    const body = lines
      .slice(at + 1)
      .map(cleanLine)
      .filter((runs) => runs.some((r) => r.text.trim()));
    if (body.length === 0 || !(endSec > startSec)) continue;
    cues.push({ startSec, endSec, lines: body, top: /\{\\an[789]\}/.test(block) });
  }
  return cues.sort((a, b) => a.startSec - b.startSec);
}

/** The cues showing at sec, in order (usually one; overlapping speakers give two). */
export function activeCues(cues: readonly Cue[], sec: number): Cue[] {
  // The last cue that starts at or before sec, then back over earlier ones that still overlap.
  let lo = 0;
  let hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid]!.startSec <= sec) lo = mid + 1;
    else hi = mid;
  }
  const out: Cue[] = [];
  // Cues rarely last more than 10 s, so a short look back finds every overlap.
  for (let i = lo - 1; i >= 0 && sec - cues[i]!.startSec < 30; i--) {
    if (cues[i]!.endSec > sec) out.unshift(cues[i]!);
  }
  return out;
}

const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-ﻼ]/;

/**
 * Which way a line reads. Many Arabic subtitle files put the closing punctuation first
 * (".سجل الإمبراطورية"), written for players that lay every line out left to right; those lines
 * only look right laid out left to right. Everything else follows its own letters.
 */
export function lineDirection(text: string): "ltr" | "auto" {
  const m = /^[\s.!?,،؟:;"'…-]+(.)/u.exec(text);
  return m && ARABIC.test(m[1]!) ? "ltr" : "auto";
}

function toSeconds(stamp: string): number {
  const parts = stamp.replace(",", ".").split(":").map(Number);
  return parts.reduce((total, part) => total * 60 + part, 0);
}

/** One line of cue text as runs, keeping italics and dropping other tags ({\an8}, <font>, <b>). */
function cleanLine(line: string): CueRun[] {
  const runs: CueRun[] = [];
  let italic = false;
  for (const piece of line.replace(/\{\\[^}]*\}/g, "").split(/(<\/?i>)/i)) {
    if (/^<i>$/i.test(piece)) italic = true;
    else if (/^<\/i>$/i.test(piece)) italic = false;
    else {
      const text = decodeEntities(piece.replace(/<[^>]*>/g, ""));
      if (text) runs.push({ text, italic });
    }
  }
  return runs;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/**
 * A movie's title and year from a release file name, for searching:
 * "Dune.Part.Two.2024.2160p.WEB-DL.mkv" → { title: "Dune Part Two", year: 2024 }.
 */
/** Arabic or English, by which script most of the text is in (a file added from a PC doesn't say). */
export function guessLanguage(cues: readonly Cue[]): SubtitleLanguage {
  let arabic = 0;
  let latin = 0;
  for (const cue of cues) {
    for (const line of cue.lines) {
      for (const run of line) {
        arabic += run.text.match(/[؀-ۿ]/g)?.length ?? 0;
        latin += run.text.match(/[A-Za-z]/g)?.length ?? 0;
      }
    }
  }
  return arabic > latin ? "ar" : "en";
}

export function titleFromFileName(fileName: string): { title: string; year: number | null } {
  const base = (fileName.split(/[\\/]/).pop() ?? fileName).replace(/\.[a-z0-9]{2,4}$/i, "");
  const words = base.replace(/[._]+/g, " ").replace(/[[\](){}]/g, " ").trim();
  // The year is the last 19xx or 20xx that isn't the first word (a film may be called "1917").
  const years = [...words.matchAll(/\b(19\d\d|20\d\d)\b/g)].filter((m) => (m.index ?? 0) > 0);
  const year = years.at(-1);
  if (year) return { title: tidy(words.slice(0, year.index)), year: Number(year[1]) };
  // No year: cut at the first quality or source tag.
  const tag = /\b(2160p|1080p|720p|480p|4k|uhd|web[- ]?dl|webrip|bluray|blu[- ]ray|brrip|hdrip|dvdrip|remux|x264|x265|h264|h265|hevc|s\d\de\d\d)\b/i.exec(words);
  return { title: tidy(tag ? words.slice(0, tag.index) : words), year: null };
}

function tidy(text: string): string {
  return text.replace(/\s+/g, " ").replace(/[\s-]+$/, "").trim();
}
