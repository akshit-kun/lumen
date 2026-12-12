// Generates Lumen's PNG icons (on + off states) with zero dependencies.
// Run: node tools/make-icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'extension', 'icons');
mkdirSync(out, { recursive: true });

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Shapes in unit space [-1, 1]
const inRoundRect = (x, y, r = 0.42) => {
  const qx = Math.abs(x) - (1 - r), qy = Math.abs(y) - (1 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r <= 0;
};
// Astroid sparkle: |x|^p + |y|^p <= R^p
const inSparkle = (x, y, cx, cy, R) => {
  const dx = Math.abs(x - cx) / R, dy = Math.abs(y - cy) / R;
  return Math.pow(dx, 0.55) + Math.pow(dy, 0.55) <= 1;
};
const inDot = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) <= r;

function render(size, on) {
  const buf = Buffer.alloc(size * size * 4);
  const SS = 5;
  // Flat fill — no gradient.
  const bgTop = on ? [217, 119, 87] : [140, 138, 131];
  const bgBot = bgTop;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let a = 0, r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const x = ((px + (sx + 0.5) / SS) / size) * 2 - 1;
        const y = ((py + (sy + 0.5) / SS) / size) * 2 - 1;
        if (!inRoundRect(x, y)) continue;
        const t = (y + 1) / 2;
        let c = bgTop.map((v, i) => v + (bgBot[i] - v) * t);
        if (inSparkle(x, y, -0.06, 0.06, 0.66) || inSparkle(x, y, 0.5, -0.5, 0.24) || inDot(x, y, 0.5, 0.52, 0.07)) {
          c = on ? [255, 250, 244] : [235, 233, 228];
        }
        r += c[0]; g += c[1]; b += c[2]; a += 1;
      }
      const n = SS * SS, i = (py * size + px) * 4;
      if (a) { buf[i] = r / a; buf[i + 1] = g / a; buf[i + 2] = b / a; }
      buf[i + 3] = Math.round((a / n) * 255);
    }
  }
  return png(size, buf);
}

for (const size of [16, 32, 48, 128]) {
  writeFileSync(join(out, `icon${size}.png`), render(size, true));
  writeFileSync(join(out, `icon${size}-off.png`), render(size, false));
}
console.log('icons written to', out);
