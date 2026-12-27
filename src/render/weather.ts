import { bayer, hash } from './iso.ts';
import { C, PALETTE } from './palette.ts';

/** What the weather needs of the frame being drawn. */
export interface Frame {
  out: Uint32Array;
  vw: number; vh: number;
  camX: number; camY: number;
}

const wrap = (v: number, n: number) => ((v % n) + n) % n;
/** Sideways drift of the rain, in pixels per pixel fallen. */
const SLANT = -0.28;

/** Drops bursting on the ground. Goes down before people are drawn. */
export function splashes(f: Frame, floor: Uint8Array, amount: number, now: number): void {
  const n = Math.round(amount * 130);
  for (let i = 0; i < n; i++) {
    const beat = now / 0.26 + hash(i, 7) * 9, slot = Math.floor(beat), age = beat - slot;
    // Fixed to the ground, so they stay put while the view moves.
    const x = wrap(Math.floor(hash(i, slot, 301) * 4096) - f.camX, f.vw), y = wrap(Math.floor(hash(i, slot, 302) * 4096) - f.camY, f.vh);
    const k = y * f.vw + x;
    if (!floor[k] || x < 2 || x >= f.vw - 2 || y < 2) continue;
    if (age < 0.4) f.out[k] = PALETTE[C.splash];
    else {
      f.out[k - 1 - f.vw] = f.out[k + 1 - f.vw] = PALETTE[C.rain];
      if (age > 0.7) f.out[k - 2] = f.out[k + 2] = PALETTE[C.rainDim];
    }
  }
}

/** Two depths of falling rain over everything. */
export function rain(f: Frame, amount: number, now: number): void {
  for (const [seed, count, speed, length, colour, follow] of [
    [311, 150, 330, 6, C.rainDim, 0.8], [312, 120, 470, 11, C.rain, 1.15],
  ] as const) {
    const W = f.vw + 60, H = f.vh + 40, n = Math.round(count * amount);
    for (let i = 0; i < n; i++) {
      const fall = now * speed * (0.9 + hash(i, 3, seed) * 0.2);
      const y = Math.floor(wrap(hash(i, 2, seed) * H + fall - f.camY * follow, H)) - 20;
      const x = Math.floor(wrap(hash(i, 1, seed) * W + fall * SLANT - f.camX * follow, W)) - 30;
      for (let q = 0; q < length; q++) {
        const px = x + Math.round(q * SLANT), py = y + q;
        if (px >= 0 && py >= 0 && px < f.vw && py < f.vh && (q > 1 || bayer(px, py) < 0.5)) f.out[py * f.vw + px] = PALETTE[colour];
      }
    }
  }
}
