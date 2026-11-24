// Generuje ikony PWA (public/ikona-*.png) bez zewnętrznych narzędzi: rysunek domku z favicon.svg,
// rasteryzowany z wygładzaniem 3x3 i zapisany jako PNG (zlib). Uruchom: node scripts/generuj-ikony.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

function crc32(buf) {
  let c,
    crc = ~0;
  for (const b of buf) {
    c = (crc ^ b) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return ~crc >>> 0;
}
function kawalek(typ, dane) {
  const d = Buffer.concat([Buffer.from(typ), dane]);
  const n = Buffer.alloc(4);
  n.writeUInt32BE(dane.length);
  const s = Buffer.alloc(4);
  s.writeUInt32BE(crc32(d));
  return Buffer.concat([n, d, s]);
}
const odl = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax,
    dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
/** Kolor [r,g,b,a] w układzie 32x32 (jak favicon.svg); pełne tło albo zaokrąglony kwadrat. */
function piksel(x, y, pelne) {
  const dach = Math.min(odl(x, y, 8, 12, 16, 5), odl(x, y, 16, 5, 24, 12)) <= 1.25;
  if (dach || (x >= 10 && x <= 22 && y >= 11 && y <= 22)) return [255, 255, 255, 255];
  if (pelne) return [21, 128, 61, 255];
  const r = 3,
    cx = Math.min(Math.max(x, 3 + r), 29 - r),
    cy = Math.min(Math.max(y, 3 + r), 29 - r);
  const w = x >= 3 && x <= 29 && y >= 3 && y <= 29 && Math.hypot(x - cx, y - cy) <= r;
  return w ? [21, 128, 61, 255] : [0, 0, 0, 0];
}
function png(rozmiar, pelne) {
  const surowe = Buffer.alloc((rozmiar * 4 + 1) * rozmiar);
  for (let j = 0; j < rozmiar; j++) {
    surowe[j * (rozmiar * 4 + 1)] = 0;
    for (let i = 0; i < rozmiar; i++) {
      const s = [0, 0, 0, 0];
      for (let a = 0; a < 3; a++)
        for (let b = 0; b < 3; b++) {
          const p = piksel(
            ((i + (a + 0.5) / 3) / rozmiar) * 32,
            ((j + (b + 0.5) / 3) / rozmiar) * 32,
            pelne,
          );
          for (let k = 0; k < 3; k++) s[k] += p[k] * p[3];
          s[3] += p[3];
        }
      const o = j * (rozmiar * 4 + 1) + 1 + i * 4;
      for (let k = 0; k < 3; k++) surowe[o + k] = s[3] ? Math.round(s[k] / s[3]) : 0;
      surowe[o + 3] = Math.round(s[3] / 9);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(rozmiar, 0);
  ihdr.writeUInt32BE(rozmiar, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    kawalek('IHDR', ihdr),
    kawalek('IDAT', deflateSync(surowe)),
    kawalek('IEND', Buffer.alloc(0)),
  ]);
}
writeFileSync('public/ikona-192.png', png(192, false));
writeFileSync('public/ikona-512.png', png(512, false));
writeFileSync('public/ikona-maskowalna-512.png', png(512, true));
