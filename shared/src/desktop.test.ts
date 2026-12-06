import { describe, expect, it } from "vitest";
import { choosePlayMode, deepLinkPath, type MediaInfo } from "./desktop.js";

const media = (video: string | null, ...audio: string[]): MediaInfo => ({
  durationSec: 100,
  video: video ? { codec: video, profile: null } : null,
  audio: audio.map((codec, i) => ({ index: i + 1, codec, language: null, isDefault: i === 0 })),
});

describe("choosePlayMode", () => {
  it("plays browser-friendly MP4 and WebM as they are", () => {
    expect(choosePlayMode("a.mp4", media("h264", "aac"), false)).toEqual({ kind: "direct" });
    expect(choosePlayMode("a.webm", media("vp9", "opus"), false)).toEqual({ kind: "direct" });
  });

  it("repackages MKV and fixes sound the browser can't play, copying the video", () => {
    expect(choosePlayMode("a.mkv", media("h264", "aac"), false)).toEqual({ kind: "convert", video: "copy" });
    expect(choosePlayMode("a.mp4", media("h264", "ac3"), false)).toEqual({ kind: "convert", video: "copy" });
  });

  it("copies HEVC only when this PC can decode it", () => {
    expect(choosePlayMode("a.mkv", media("hevc", "eac3"), true)).toEqual({ kind: "convert", video: "copy" });
    expect(choosePlayMode("a.mkv", media("hevc", "eac3"), false)).toEqual({ kind: "convert", video: "h264" });
    expect(choosePlayMode("a.mp4", media("hevc", "aac"), true)).toEqual({ kind: "direct" });
  });

  it("re-encodes old codecs", () => {
    expect(choosePlayMode("a.avi", media("mpeg4", "mp3"), true)).toEqual({ kind: "convert", video: "h264" });
  });
});

describe("deepLinkPath", () => {
  it("turns invite links into app paths", () => {
    expect(deepLinkPath("backrow://r/ABC234#t=tok_en-1")).toBe("/r/ABC234#t=tok_en-1");
    expect(deepLinkPath("backrow://r/ABC234/#t=x")).toBe("/r/ABC234#t=x");
    expect(deepLinkPath("https://backrow.example.dev/r/ABC234#t=x")).toBe("/r/ABC234#t=x");
  });

  it("ignores anything else", () => {
    expect(deepLinkPath("backrow://settings")).toBeNull();
    expect(deepLinkPath("--flag")).toBeNull();
    expect(deepLinkPath("backrow://r/ABC234#t=<script>")).toBeNull();
  });
});
