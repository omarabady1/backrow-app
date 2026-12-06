import { describe, expect, it } from "vitest";
import { parseMediaInfo } from "./convert.js";

const MKV = `Input #0, matroska,webm, from 'http://127.0.0.1:47800/stream/x/0?token=t':
  Metadata:
    title           : Film
  Duration: 01:52:07.48, start: 0.000000, bitrate: N/A
  Stream #0:0(eng): Video: hevc (Main 10), yuv420p10le(tv, bt709), 1920x800, SAR 1:1 DAR 12:5, 23.98 fps, 23.98 tbr, 1k tbn (default)
  Stream #0:1(eng): Audio: eac3, 48000 Hz, 5.1(side), fltp, 640 kb/s
  Stream #0:2(jpn): Audio: aac (LC), 48000 Hz, stereo, fltp (default)
  Stream #0:3(eng): Subtitle: subrip
      Metadata:
        title           : English SDH
  Stream #0:5(ara): Subtitle: subrip (default) (forced)
  Stream #0:6(eng): Subtitle: hdmv_pgs_subtitle, 1920x1080
  Stream #0:4: Video: mjpeg (Baseline), yuvj420p(pc), 600x882, 90k tbr, 90k tbn (attached pic)
At least one output file must be specified`;

const MP4 = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'film.mp4':
  Duration: 00:09:56.47, start: 0.000000, bitrate: 2119 kb/s
  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(progressive), 1280x720, 1991 kb/s, 24 fps (default)
  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 44100 Hz, stereo, fltp, 125 kb/s (default)`;

describe("parseMediaInfo", () => {
  it("reads an MKV's duration, video and sound tracks", () => {
    expect(parseMediaInfo(MKV)).toEqual({
      durationSec: 6727.48,
      video: { codec: "hevc", profile: "Main 10" },
      audio: [
        { index: 1, codec: "eac3", language: "eng", isDefault: false },
        { index: 2, codec: "aac", language: "jpn", isDefault: true },
      ],
      subtitles: [
        { index: 3, codec: "subrip", language: "eng", title: "English SDH", isDefault: false, isForced: false, isText: true },
        { index: 5, codec: "subrip", language: "ara", title: null, isDefault: true, isForced: true, isText: true },
        { index: 6, codec: "hdmv_pgs_subtitle", language: "eng", title: null, isDefault: false, isForced: false, isText: false },
      ],
    });
  });

  it("reads MP4 stream lines with ids and tags", () => {
    expect(parseMediaInfo(MP4)).toEqual({
      durationSec: 596.47,
      video: { codec: "h264", profile: "High" },
      audio: [{ index: 1, codec: "aac", language: null, isDefault: true }],
      subtitles: [],
    });
  });

  it("returns null when FFmpeg couldn't open the input", () => {
    expect(parseMediaInfo("http://x: Server returned 404 Not Found")).toBeNull();
  });
});
