import { describe, expect, it } from "vitest";
import { decodeText, hashChunks } from "./subtitles.js";

describe("hashChunks", () => {
  it("adds the size and every 64-bit little-endian word, wrapping at 64 bits", () => {
    const head = Buffer.alloc(16);
    head.writeBigUInt64LE(0xffffffffffffffffn, 0);
    head.writeBigUInt64LE(2n, 8);
    const tail = Buffer.alloc(8);
    tail.writeBigUInt64LE(0x10n, 0);
    // 0x100 + (2^64 - 1) + 2 + 0x10 wraps to 0x111.
    expect(hashChunks(0x100n, head, tail)).toBe("0000000000000111");
  });
});

describe("decodeText", () => {
  it("reads UTF-8 and drops a byte order mark", () => {
    expect(decodeText(new TextEncoder().encode("﻿مرحبا"))).toBe("مرحبا");
  });

  it("falls back to Windows-1256 for old Arabic files", () => {
    // "سلام" in Windows-1256.
    expect(decodeText(new Uint8Array([0xd3, 0xe1, 0xc7, 0xe3]))).toBe("سلام");
  });
});
