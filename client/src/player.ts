/** What the <video> plays: a file as it is, or the app's conversion of it. */
export type PlayerMedia =
  | { kind: "direct"; url: string }
  | {
      kind: "convert";
      /** The converted stream starting at a time in the movie. */
      url: (startSec: number) => string;
      durationSec: number;
    };

/**
 * The room's view of the <video>: the movie's time and length, and seeking. A converted
 * stream can't seek by itself, so a seek outside what's loaded restarts the conversion there,
 * then lands on the exact time once that part arrives. The stream keeps the movie's own
 * timestamps, so the element's currentTime is the movie's time either way.
 */
export class Player {
  private media: PlayerMedia | null = null;
  private src = "";
  /** A seek waiting for its part of a restarted conversion. */
  private pending: number | null = null;
  private attached: HTMLVideoElement | null = null;

  constructor(private readonly ref: { readonly current: HTMLVideoElement | null }) {}

  get video(): HTMLVideoElement | null {
    const video = this.ref.current;
    if (video && video !== this.attached) {
      this.attached = video;
      const land = () => this.landPending();
      video.addEventListener("progress", land);
      video.addEventListener("loadeddata", land);
    }
    return video;
  }

  /** Where the movie is, in seconds (a pending seek counts as already there). */
  get time(): number {
    return this.pending ?? this.video?.currentTime ?? 0;
  }

  get duration(): number {
    if (this.media?.kind === "convert") return this.media.durationSec;
    const d = this.video?.duration ?? 0;
    return Number.isFinite(d) ? d : 0;
  }

  /** Whether a seek is still waiting for its part to load. */
  get seeking(): boolean {
    return this.pending !== null || Boolean(this.video?.seeking);
  }

  setMedia(media: PlayerMedia | null): void {
    const video = this.video;
    const key = media ? (media.kind === "direct" ? media.url : media.url(0)) : "";
    const current = this.media ? (this.media.kind === "direct" ? this.media.url : this.media.url(0)) : "";
    if (!video || key === current) return;
    this.media = media;
    this.pending = null;
    this.load(media ? (media.kind === "direct" ? media.url : media.url(0)) : "");
  }

  seek(sec: number): void {
    const video = this.video;
    if (!video || !this.media) return;
    if (this.media.kind === "direct" || this.isLoaded(sec)) {
      this.pending = null;
      video.currentTime = sec;
      return;
    }
    this.pending = sec;
    this.load(this.media.url(sec));
  }

  /** Seconds of video loaded ahead of the playhead. */
  bufferedAhead(): number {
    const video = this.video;
    if (!video || this.pending !== null) return 0;
    const t = video.currentTime;
    for (let i = 0; i < video.buffered.length; i++) {
      if (video.buffered.start(i) <= t + 0.5 && video.buffered.end(i) >= t) return video.buffered.end(i) - t;
    }
    return 0;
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
      if (video.buffered.start(i) <= sec && sec <= video.buffered.end(i) - 0.5) return true;
    }
    return false;
  }

  private load(src: string): void {
    const video = this.video;
    if (!video || src === this.src) return;
    this.src = src;
    if (src) video.src = src;
    else video.removeAttribute("src");
    if (!src) video.load();
  }

  private landPending(): void {
    const video = this.attached;
    if (this.pending === null || !video) return;
    if (this.isLoaded(this.pending)) {
      video.currentTime = this.pending;
      this.pending = null;
    }
  }
}
