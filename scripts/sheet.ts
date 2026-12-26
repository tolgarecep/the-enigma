/** Development aid: writes character sprites to a PPM sheet. node scripts/sheet.ts out.ppm */
import { writeFileSync } from 'node:fs';
import { bakeAll, figureSprite, type Look } from '../src/render/figure.ts';
import { PALETTE } from '../src/render/palette.ts';
const t0 = performance.now(); let n = 0;
for (const _ of bakeAll()) n++;
console.log(n, 'sprites', (performance.now() - t0).toFixed(0), 'ms');
const rows: [Look, boolean, number][] = [
  [{ kind: 'man', crouched: false, loaded: false }, false, 0],
  [{ kind: 'man', crouched: false, loaded: false }, true, 1],
  [{ kind: 'man', crouched: false, loaded: false }, true, 5],
  [{ kind: 'man', crouched: false, loaded: true }, true, 1],
  [{ kind: 'man', crouched: true, loaded: false }, true, 1],
  [{ kind: 'man', crouched: true, loaded: true }, false, 0],
  [{ kind: 0, crouched: false, loaded: false }, true, 1],
  [{ kind: 1, crouched: false, loaded: false }, false, 0],
  [{ kind: 2, crouched: false, loaded: false }, true, 4],
];
const S = 3, CW = 60, CH = 62, W = CW * 8, H = CH * rows.length;
const px = new Uint32Array(W * H).fill(0xff56627c);
rows.forEach(([look, mv, f], r) => {
  for (let d = 0; d < 8; d++) {
    const s = figureSprite(look, (d * Math.PI) / 4, mv, f);
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const c = (d & 1 ? s.shade : s.lit)[y * s.w + x];
      const X = d * CW + 30 + s.x + x, Y = r * CH + 50 + s.y + y;
      if (c !== 255 && X >= 0 && X < W && Y >= 0 && Y < H) px[Y * W + X] = PALETTE[c];
    }
  }
});
const out = Buffer.alloc(W * S * H * S * 3);
for (let y = 0; y < H * S; y++) for (let x = 0; x < W * S; x++) {
  const c = px[((y / S) | 0) * W + ((x / S) | 0)], o = (y * W * S + x) * 3;
  out[o] = c & 255; out[o + 1] = (c >> 8) & 255; out[o + 2] = (c >> 16) & 255;
}
writeFileSync(process.argv[2], Buffer.concat([Buffer.from(`P6 ${W * S} ${H * S} 255\n`), out]));
