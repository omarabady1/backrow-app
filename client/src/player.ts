import { SAME_TIMING, type CopyTiming } from "@backrow/shared";

/** What the <video> plays: a file as it is, or the app's conversion of it. */
export type PlayerMedia =
  | { kind: "direct"; url: string }
  | {
      kind: "convert";
      /** Identifies the file, so the same media isn't reloaded. */
      key: string;
      /** The converted stream (fragmented MP4) starting at a time in the movie. */
      url: (startSec: number) => string;
      /** Its MediaSource type, from mediaSourceType(). */
      type: string;
      durationSec: number;
    };

/** Stop reading a conversion this far ahead of the playhead; FFmpeg and the torrent wait too. */
const MAX_AHEAD_SEC = 90;
/** On a full buffer, drop what's this far behind the playhead. */
const KEEP_BEHIND_SEC = 20;

/**
 * The room's view of the <video>: the movie's time and length, and seeking. Files the player
 * reads as they are play from their URL. Converted files are fed through a MediaSource: the
 * converter keeps the movie's timestamps, so each stream lands at its true place in the buffer.
 * A seek outside what's loaded starts a new stream there; earlier parts stay loaded.
 *
 * Times here are the room's, unless they say "file". A person's own copy of the movie can run
 * on a slightly different clock (a different release: see CopyTiming); the player maps between
 * the two, so the rest of the app only deals in the room's time.
 */
export class Player {
  private media: PlayerMedia | null = null;
  private feed: Feed | null = null;
  private attached: HTMLVideoElement | null = null;
  private timing: CopyTiming = SAME_TIMING;

  constructor(private readonly ref: { readonly current: HTMLVideoElement | null }) {}

  get video(): HTMLVideoElement | null {
    const video = this.ref.current;
    if (video && video !== this.attached) this.attached = video;
    return video;
  }

  /** Where the movie is, in the room's time. */
  get time(): number {
    return this.toRoom(this.fileTime);
  }

  /** Where this copy's file is (for subtitles read out of the file itself). */
  get fileTime(): number {
    return this.video?.currentTime ?? 0;
  }

  /** The movie's length, in the room's time. */
  get duration(): number {
    const d = this.fileDuration;
    return d > 0 ? this.toRoom(d) : 0;
  }

  private get fileDuration(): number {
    if (this.media?.kind === "convert") return this.media.durationSec;
    const d = this.video?.duration ?? 0;
    return Number.isFinite(d) ? d : 0;
  }

  /** How this copy lines up with the room (SAME_TIMING for the room's own file). */
  setTiming(timing: CopyTiming): void {
    this.timing = timing;
  }

  /** Whether the room is at a time before this copy's file starts (a copy held back at the start). */
  beforeStart(roomSec: number): boolean {
    return this.toFile(roomSec) < 0;
  }

  /** Plays at this speed relative to the room (1 keeps pace; drift correction nudges it). */
  setRate(rate: number): void {
    const video = this.video;
    if (video) video.playbackRate = rate * this.timing.scale;
  }

  private toFile(roomSec: number): number {
    return roomSec * this.timing.scale - this.timing.delaySec;
  }

  private toRoom(fileSec: number): number {
    return (fileSec + this.timing.delaySec) / this.timing.scale;
  }

  get seeking(): boolean {
    return Boolean(this.video?.seeking);
  }

  setMedia(media: PlayerMedia | null): void {
    const video = this.video;
    if (!video || sameMedia(media, this.media)) return;
    this.media = media;
    this.feed?.close();
    this.feed = null;
    if (!media) {
      video.removeAttribute("src");
      video.load();
    } else if (media.kind === "direct") {
      video.src = media.url;
    } else {
      this.feed = new Feed(video, media);
    }
  }

  /** Moves to a time in the room's movie. */
  seek(roomSec: number): void {
    const video = this.video;
    if (!video || !this.media) return;
    const sec = Math.max(0, this.toFile(roomSec));
    video.currentTime = sec;
    if (this.feed && !this.isLoaded(sec)) this.feed.load(sec);
  }

  /** Keeps a converted file loading at the playhead (called every tick). */
  keepLoading(): void {
    const video = this.video;
    if (!video || !this.feed || this.feed.reading) return;
    const t = video.currentTime;
    if (!this.isLoaded(t) && t < this.fileDuration - 0.5) this.feed.load(t);
  }

  /** Seconds of the room's movie loaded ahead of the playhead. */
  bufferedAhead(): number {
    return this.video ? bufferedAhead(this.video) / this.timing.scale : 0;
  }

  /**
   * Whether this copy can start playing without stalling soon. A converted file loads ahead
   * while paused, so it waits for wantedSec buffered. A file played as it is loads at the
   * browser's pace: while paused, the browser stops after a short stretch (about 20 s) and
   * resumes once playing, so it is ready when the browser expects to play through.
   */
  readyToStart(wantedSec: number): boolean {
    const video = this.video;
    if (!video || !this.media) return false;
    if (this.loadedToEnd()) return true;
    if (this.feed) return this.bufferedAhead() >= wantedSec;
    return video.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA;
  }

  /** Whether everything from the playhead to the end is loaded. */
  loadedToEnd(): boolean {
    const d = this.duration;
    return d > 0 && this.time + this.bufferedAhead() >= d - 0.5;
  }

  private isLoaded(sec: number): boolean {
    const video = this.video;
    if (!video) return false;
    for (let i = 0; i < video.buffered.length; i++) {
      if (video.buffered.start(i) <= sec + 0.1 && sec <= video.buffered.end(i) - 0.5) return true;
    }
    return false;
  }
}

function sameMedia(a: PlayerMedia | null, b: PlayerMedia | null): boolean {
  if (!a || !b) return a === b;
  if (a.kind === "direct" && b.kind === "direct") return a.url === b.url;
  if (a.kind === "convert" && b.kind === "convert") return a.key === b.key;
  return false;
}

function bufferedAhead(video: HTMLVideoElement): number {
  const t = video.currentTime;
  for (let i = 0; i < video.buffered.length; i++) {
    if (video.buffered.start(i) <= t + 0.5 && video.buffered.end(i) >= t) return video.buffered.end(i) - t;
  }
  return 0;
}

/** One converted file feeding a MediaSource, one stream at a time. */
class Feed {
  private readonly source = new MediaSource();
  private readonly url: string;
  private buffer: SourceBuffer | null = null;
  private stream: AbortController | null = null;
  /** Counts streams; an older stream stops at its next chunk. */
  private generation = 0;
  private closed = false;
  reading = false;

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly media: Extract<PlayerMedia, { kind: "convert" }>,
  ) {
    this.url = URL.createObjectURL(this.source);
    video.src = this.url;
    this.source.addEventListener(
      "sourceopen",
      () => {
        if (this.closed) return;
        this.source.duration = media.durationSec;
        this.buffer = this.source.addSourceBuffer(media.type);
        this.load(video.currentTime);
      },
      { once: true },
    );
  }

  /** Starts streaming from startSec, replacing the stream in progress. */
  load(startSec: number): void {
    if (!this.buffer || this.closed) return;
    const generation = ++this.generation;
    this.stream?.abort();
    const stream = (this.stream = new AbortController());
    this.reading = true;
    void this.run(Math.max(0, startSec), generation, stream.signal)
      .catch(() => undefined)
      .finally(() => {
        if (generation === this.generation) this.reading = false;
      });
  }

  close(): void {
    this.closed = true;
    this.generation++;
    this.stream?.abort();
    URL.revokeObjectURL(this.url);
  }

  private async run(startSec: number, generation: number, signal: AbortSignal): Promise<void> {
    const buffer = this.buffer!;
    const current = () => generation === this.generation && !this.closed;
    await idle(buffer);
    if (!current()) return;
    // A new stream starts with its own header; drop any half-appended fragment of the last one.
    if (this.source.readyState === "open") buffer.abort();
    const res = await fetch(this.media.url(startSec), { signal });
    if (!res.ok || !res.body) throw new Error(await res.text());
    const reader = res.body.getReader();
    try {
      for (;;) {
        // Let the playhead catch up before reading more.
        while (current() && bufferedAhead(this.video) > MAX_AHEAD_SEC) await sleep(1000);
        if (!current()) return;
        const { done, value } = await reader.read();
        if (done || !current()) {
          if (done && current()) {
            // FFmpeg reached the end of the movie. (A later seek's append reopens the source.)
            await idle(buffer);
            if (current() && this.source.readyState === "open") this.source.endOfStream();
          }
          return;
        }
        await this.append(value, current);
      }
    } finally {
      reader.cancel().catch(() => undefined);
    }
  }

  private async append(chunk: Uint8Array<ArrayBuffer>, current: () => boolean): Promise<void> {
    const buffer = this.buffer!;
    for (let attempt = 0; attempt < 2; attempt++) {
      await idle(buffer);
      if (!current()) return;
      try {
        buffer.appendBuffer(chunk);
        await idle(buffer);
        return;
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "QuotaExceededError")) throw error;
        // Full: forget what's well behind the playhead, then try again.
        const behind = this.video.currentTime - KEEP_BEHIND_SEC;
        if (behind <= 0) throw error;
        buffer.remove(0, behind);
      }
    }
  }
}

function idle(buffer: SourceBuffer): Promise<void> {
  if (!buffer.updating) return Promise.resolve();
  return new Promise((resolve) => buffer.addEventListener("updateend", () => resolve(), { once: true }));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
