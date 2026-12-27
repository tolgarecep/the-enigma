import { TUNING } from '../config.ts';
import { bayer } from './iso.ts';
import { C, PALETTE } from './palette.ts';

/**
 * The title card. The interface font is far too small to blow up without breaking the one pixel
 * size, so these capitals are drawn at full size: heavy stems, hairline strokes, fine serifs.
 */
interface Letter { w: number; h: number; bits: Uint8Array }

function letter(ch: string, H: number): Letter {
  const thick = Math.max(2, Math.round(H * 0.15)), thin = H > 20 ? 2 : 1, serif = Math.max(1, Math.round(H * 0.09));
  const wide: Record<string, number> = { T: 0.84, H: 0.94, E: 0.76, N: 0.98, I: 0.34, G: 0.92, M: 1.16, A: 0.96 };
  const w = Math.round(H * wide[ch]), bits = new Uint8Array(w * H);
  const dot = (x: number, y: number) => { if (x >= 0 && y >= 0 && x < w && y < H) bits[y * w + x] = 1; };
  const box = (x: number, y: number, bw: number, bh: number) => { for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) dot(Math.round(x) + i, Math.round(y) + j); };
  /** A stem with its serifs. */
  const stem = (x: number, bw: number, top = true, bottom = true) => {
    box(x, 0, bw, H);
    if (top) box(x - serif, 0, bw + serif * 2, thin);
    if (bottom) box(x - serif, H - thin, bw + serif * 2, thin);
  };
  /** A slanted stroke, given by its left edge at the top and the bottom. */
  const slant = (x0: number, x1: number, bw: number) => { for (let y = 0; y < H; y++) box(x0 + ((x1 - x0) * y) / (H - 1), y, bw, 1); };
  const right = w - serif;
  switch (ch) {
    case 'T':
      stem((w - thick) / 2, thick, false);
      box(0, 0, w, thin);
      for (const x of [0, w - thin]) box(x, 0, thin, H * 0.22);
      break;
    case 'H':
      stem(serif, thick);
      stem(right - thick, thick);
      box(serif, H * 0.48, w - serif * 2, thin);
      break;
    case 'E':
      stem(serif, thick);
      box(serif, 0, w - serif, thin);
      box(serif, H * 0.47, w * 0.62, thin);
      box(serif, H - thin, w - serif, thin);
      box(w - thin, 0, thin, H * 0.2);
      box(w - thin, H * 0.76, thin, H * 0.24);
      box(serif + w * 0.62 - thin, H * 0.38, thin, H * 0.22);
      break;
    case 'N':
      stem(serif, thin);
      stem(right - thin, thin, true, false);
      slant(serif - 1, right - thick, thick);
      break;
    case 'I':
      stem((w - thick) / 2, thick);
      break;
    case 'M':
      stem(serif, thin);
      stem(right - thick, thick);
      for (let y = 0; y < H * 0.86; y++) {
        const t = y / (H * 0.86);
        box(serif + (w / 2 - thick / 2 - serif) * t, y, thick, 1);
        box(right - thick + (w / 2 - right + thick) * t, y, thin, 1);
      }
      break;
    case 'A':
      slant(w / 2 - thin, serif + 1, thin);
      slant(w / 2 - thick / 2, right - thick, thick);
      box(w * 0.27, H * 0.64, w * 0.46, thin);
      box(0, H - thin, serif * 2 + thin + 1, thin);
      box(right - thick - serif, H - thin, thick + serif * 2, thin);
      break;
    case 'G': {
      const cx = (w - 1) / 2, cy = (H - 1) / 2;
      for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) {
        const dx = x - cx, dy = y - cy;
        const inner = (dx / (cx + 0.5 - thick)) ** 2 + (dy / (cy + 0.5 - thin)) ** 2;
        if ((dx / (cx + 0.5)) ** 2 + (dy / (cy + 0.5)) ** 2 <= 1 && inner >= 1 && !(dx > w * 0.18 && dy > -H * 0.26 && dy < H * 0.1)) dot(x, y);
      }
      box(w - thick - serif, H * 0.54, thick, H * 0.38);
      box(w - thick - serif * 3, H * 0.54, thick + serif * 4, thin);
      box(w - thin - 1, H * 0.06, thin, H * 0.22);
      break;
    }
  }
  return { w, h: H, bits };
}

const LINES = [{ text: 'THE', size: 15, gap: 13, y: -26 }, { text: 'ENIGMA', size: 38, gap: 12, y: -2 }]
  .map((l) => ({ ...l, letters: [...l.text].map((ch) => letter(ch, l.size)) }));

const ease = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

export const TITLE_LENGTH = TUNING.title.bars * 2 + TUNING.title.appear + TUNING.title.hold + TUNING.title.vanish;

/** Draws the card `t` seconds after it was called up. */
export function drawTitle(out: Uint32Array, vw: number, vh: number, t: number): void {
  const T = TUNING.title;
  if (t < 0 || t >= TITLE_LENGTH) return;
  const outAt = T.bars + T.appear + T.hold;

  // Bars close over the interface, and open again once the letters are gone.
  const bar = Math.round(36 * Math.min(ease(t / T.bars), ease((TITLE_LENGTH - t) / T.bars)));
  out.fill(PALETTE[C.outline], 0, bar * vw);
  out.fill(PALETTE[C.outline], (vh - bar) * vw);

  // Below him: he walks toward the camera, so the view leads him down the road.
  // The letters drift slowly apart the whole time.
  const drift = (t - T.bars) / (outAt + T.vanish - T.bars), cy = Math.round(vh * 0.69);
  for (const { letters, gap, size, y } of LINES) {
    const space = gap + drift * 5;
    const total = letters.reduce((s, l) => s + l.w, 0) + space * (letters.length - 1);
    let x = (vw - total) / 2;
    letters.forEach((l, n) => {
      const order = n / letters.length;
      const shown = Math.min(ease((t - T.bars - order * T.appear * 0.55) / (T.appear * 0.45)), 1 - ease((t - outAt - order * T.vanish * 0.4) / (T.vanish * 0.6)));
      const X = Math.round(x), Y = cy + y;
      x += l.w + space;
      if (shown <= 0) return;
      const on = (i: number, j: number) => i >= 0 && j >= 0 && i < l.w && j < l.h && l.bits[j * l.w + i] === 1;
      const plot = (i: number, j: number, c: number) => {
        const px = X + i, py = Y + j;
        if (px >= 0 && py >= 0 && px < vw && py < vh && bayer(i, j) < shown) out[py * vw + px] = PALETTE[c];
      };
      for (let j = -1; j <= l.h + 1; j++) for (let i = -1; i <= l.w + 1; i++) {
        if (on(i, j)) plot(i, j, j > size * 0.72 ? C.titleLow : C.title);
        else if (on(i - 1, j) || on(i + 1, j) || on(i, j - 1) || on(i, j + 1) || on(i - 1, j - 1)) plot(i, j, C.outline);
      }
    });
  }
}
