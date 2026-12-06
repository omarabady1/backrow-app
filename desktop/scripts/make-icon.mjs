// Draws the BackRow mark (see client/src/ui.tsx) on a black tile and writes build/icon.ico,
// the app and installer icon. Run it again only if the mark changes.
import { mkdir, writeFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";

// [x, y, w, h, radius, rgb] in the mark's 24-unit grid.
const RED = [0xe8, 0x33, 0x3a];
const GREY = [0x55, 0x55, 0x55];
const WHITE = [0xff, 0xff, 0xff];
const SHAPES = [
  [2, 2, 20, 7, 2, RED],
  ...[3, 9.5, 16].map((x) => [x, 12, 5, 4, 1.5, GREY]),
  ...[3, 9.5, 16].map((x) => [x, 18, 5, 4, 1.5, WHITE]),
];
const TILE_RADIUS = 5;

function inRoundRect(px, py, [x, y, w, h, r]) {
  if (px < x || py < y || px > x + w || py > y + h) return false;
  const cx = Math.min(Math.max(px, x + r), x + w - r);
  const cy = Math.min(Math.max(py, y + r), y + h - r);
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
}

/** RGBA pixels at size×size, 4×4 supersampled. The mark is inset so the tile has a margin. */
function draw(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const ss = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          // Tile covers 0..24; the mark is scaled to 80% and centred on it.
          const u = ((x + (sx + 0.5) / ss) / size) * 24;
          const v = ((y + (sy + 0.5) / ss) / size) * 24;
          if (!inRoundRect(u, v, [0, 0, 24, 24, TILE_RADIUS])) continue;
          const mu = (u - 2.4) / 0.8;
          const mv = (v - 2.4) / 0.8;
          const shape = SHAPES.find((s) => inRoundRect(mu, mv, s));
          const [cr, cg, cb] = shape ? shape[5] : [0, 0, 0];
          r += cr; g += cg; b += cb; a += 255;
        }
      }
      const n = ss * ss;
      const i = (y * size + x) * 4;
      const cover = a / 255;
      pixels[i] = cover ? r / cover : 0;
      pixels[i + 1] = cover ? g / cover : 0;
      pixels[i + 2] = cover ? b / cover : 0;
      pixels[i + 3] = a / n;
    }
  }
  return pixels;
}

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const byte of buf) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function png(size) {
  const pixels = draw(size);
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) pixels.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// An .ico holding PNG images, which Windows Vista and later read.
const sizes = [256, 64, 48, 32, 24, 16];
const images = sizes.map(png);
const dir = Buffer.alloc(6 + sizes.length * 16);
dir.writeUInt16LE(1, 2);
dir.writeUInt16LE(sizes.length, 4);
let offset = dir.length;
sizes.forEach((size, i) => {
  const e = 6 + i * 16;
  dir[e] = size === 256 ? 0 : size;
  dir[e + 1] = size === 256 ? 0 : size;
  dir.writeUInt16LE(1, e + 4);
  dir.writeUInt16LE(32, e + 6);
  dir.writeUInt32LE(images[i].length, e + 8);
  dir.writeUInt32LE(offset, e + 12);
  offset += images[i].length;
});
const buildDir = fileURLToPath(new URL("../build/", import.meta.url));
await mkdir(buildDir, { recursive: true });
await writeFile(`${buildDir}icon.ico`, Buffer.concat([dir, ...images]));
await writeFile(`${buildDir}icon.png`, images[0]);
console.log("Wrote desktop/build/icon.ico");
