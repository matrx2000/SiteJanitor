// Draws the SiteJanitor toolbar icon (a sparkle on a teal tile) and writes it
// as PNG files into public/icon/. No dependencies: run `npm run icons`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const SIZES = [16, 32, 48, 96, 128];
const TEAL = [13, 148, 136];
const WHITE = [255, 255, 255];
const SAMPLES = 4; // 4x4 samples per pixel, for smooth edges

/** Rounded square filling the tile, in 0..1 coordinates. */
function inTile(x, y) {
  const inset = 0.03;
  const radius = 0.23;
  const dx = Math.max(Math.abs(x - 0.5) - (0.5 - inset - radius), 0);
  const dy = Math.max(Math.abs(y - 0.5) - (0.5 - inset - radius), 0);
  return dx * dx + dy * dy <= radius * radius;
}

/** Four-pointed sparkle centred on (cx, cy). */
function inSparkle(x, y, cx, cy, r) {
  const p = 0.62;
  return Math.abs(x - cx) ** p + Math.abs(y - cy) ** p <= r ** p;
}

function pixel(px, py, size) {
  let tile = 0;
  let spark = 0;
  for (let sy = 0; sy < SAMPLES; sy++) {
    for (let sx = 0; sx < SAMPLES; sx++) {
      const x = (px + (sx + 0.5) / SAMPLES) / size;
      const y = (py + (sy + 0.5) / SAMPLES) / size;
      if (!inTile(x, y)) continue;
      tile++;
      if (inSparkle(x, y, 0.43, 0.57, 0.37) || inSparkle(x, y, 0.77, 0.25, 0.17)) spark++;
    }
  }
  const total = SAMPLES * SAMPLES;
  const mix = tile ? spark / tile : 0;
  return [...TEAL.map((c, i) => Math.round(c + (WHITE[i] - c) * mix)), Math.round((tile / total) * 255)];
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([length, body, check]);
}

function png(size) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) raw.set(pixel(x, y, size), y * stride + 1 + x * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icon');
mkdirSync(out, { recursive: true });
for (const size of SIZES) writeFileSync(join(out, `${size}.png`), png(size));
console.log(`Wrote ${SIZES.length} icons to ${out}`);
