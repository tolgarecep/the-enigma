import { TUNING } from '../config.ts';
import { CALL, MENU, type Story } from '../sim/story.ts';
import { textWidth } from './font.ts';
import { bayer, hash, noise } from './iso.ts';
import { C, PALETTE } from './palette.ts';
import { PH, PW, type Portrait } from './portrait.ts';

/** The drawing the screens need from the renderer. */
export interface Painter {
  readonly vw: number; readonly vh: number;
  readonly out: Uint32Array;
  dot(x: number, y: number, c: number): void;
  rect(x: number, y: number, w: number, h: number, c: number): void;
  text(s: string, x: number, y: number, c: number): void;
}
export interface Rect { x: number; y: number; w: number; h: number }
export const inside = (r: Rect, x: number, y: number) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;

/** Portraits, once they are ready. */
export interface Faces { capsule: Portrait; man: { idle: Portrait[]; blink: Portrait; talk: Portrait } }

const ease = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

/** Covers the view grain by grain, 0 clear to 1 black. */
export function fade(p: Painter, amount: number): void {
  if (amount <= 0) return;
  for (let k = 0; k < p.out.length; k++) if (bayer(k % p.vw, (k / p.vw) | 0) < amount) p.out[k] = PALETTE[C.outline];
}

// --- The capsule's writing ---------------------------------------------------------------------

const RW = 7, RH = 9;
/** Signs built like one alphabet: a stem, with barbs and hooks hung on it. */
const RUNES: Uint8Array[] = Array.from({ length: 26 }, (_, n) => {
  const g = new Uint8Array(RW * RH);
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const s = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= s; i++) g[Math.round(y0 + ((y1 - y0) * i) / s) * RW + Math.round(x0 + ((x1 - x0) * i) / s)] = 1;
  };
  const strokes = [
    [3, 0, 0, 3], [3, 0, 6, 3], [0, 4, 3, 4], [3, 4, 6, 4], [3, 5, 0, 8], [3, 5, 6, 8],
    [0, 0, 0, 3], [6, 5, 6, 8], [0, 8, 3, 8], [3, 0, 6, 0], [6, 0, 6, 2], [0, 6, 0, 8],
  ];
  const stem = n % 4;
  line(3, stem === 1 ? 2 : 0, 3, stem === 2 ? 6 : 8);
  // Three strokes, picked so that no two signs share the same set.
  for (const q of [n % 12, (n * 5 + 3) % 12, (n * 7 + 6 + Math.floor(n / 12)) % 12]) line(...(strokes[q] as [number, number, number, number]));
  if (stem === 2) g[8 * RW + 3] = 1;
  return g;
});

function wrapLine(text: string, most: number): string[] {
  const rows = [''];
  for (const w of text.split(' ')) {
    if (rows.at(-1)!.length + w.length + 1 > most) rows.push('');
    rows[rows.length - 1] += (rows.at(-1) ? ' ' : '') + w;
  }
  return rows;
}

function runes(p: Painter, text: string, heard: number, y: number, now: number): void {
  let n = 0;
  wrapLine(text, 28).forEach((row, r) => {
    const x0 = Math.round((p.vw - row.length * (RW + 2)) / 2);
    [...row].forEach((ch, i) => {
      const at = n++;
      if (at >= heard || ch === ' ') return;
      const x = x0 + i * (RW + 2), Y = y + r * (RH + 7), fresh = heard - at;
      if (ch === '.' || ch === ',') { p.rect(x + 2, Y + (ch === '.' ? 3 : 7), 3, ch === '.' ? 3 : 2, C.phos[4]); return; }
      // The newest signs are still settling.
      const g = RUNES[(fresh < 3 && heard < text.length ? Math.floor(hash(at, Math.floor(now * 24), 431) * 26) : ch.charCodeAt(0) - 65) % 26];
      for (let k = 0; k < g.length; k++) if (g[k]) p.dot(x + (k % RW), Y + Math.floor(k / RW), fresh < 3 ? C.phos[6] : C.phos[5]);
    });
    n++;
  });
}

// --- The call ----------------------------------------------------------------------------------

export const departButton = (vw: number, vh: number): Rect => ({ x: (vw >> 1) - 52, y: (vh >> 1) + 72, w: 104, h: 21 });

function button(p: Painter, r: Rect, label: string, hover: boolean, bright: number, dark: number, lit: number): void {
  p.rect(r.x, r.y, r.w, r.h, bright);
  p.rect(r.x + 1, r.y + 1, r.w - 2, r.h - 2, hover ? lit : dark);
  const x = r.x + ((r.w - textWidth(label)) >> 1), y = r.y + ((r.h - 7) >> 1);
  p.text(label, x, y, bright);
}

function portrait(p: Painter, f: Portrait | null, x0: number, y0: number, voice: number, active: boolean, bob: number, now: number, seed: number): void {
  p.rect(x0 - 3, y0 - 3, PW + 6, PH + 6, C.phos[active ? 4 : 2]);
  p.rect(x0 - 2, y0 - 2, PW + 4, PH + 4, C.phos[0]);
  // Interference: now and then a band slips sideways.
  const beat = Math.floor(now * 9), slipping = hash(beat, seed, 432) < 0.16, band = Math.floor(hash(beat, seed, 433) * PH), slip = Math.round((hash(beat, seed, 434) - 0.5) * 12);
  const roll = Math.floor((now * 26 + seed * 40) % (PH + 50));
  for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
    const sx = slipping && Math.abs(y - band) < 5 ? x + slip : x, sy = y - bob;
    const k = sy * PW + sx, on = f && sx >= 0 && sx < PW && sy >= 0 && sy < PH && f.light[k] >= 0;
    let v: number;
    if (on) v = 0.12 + f.light[k] * 0.86 + f.glow[k] * voice;
    else v = 0.1 + noise(x / 26 + seed * 9, y / 26, 435) * 0.13 * (1 - Math.abs(x / PW - 0.5)) + (hash(x, y + beat * 131, 436) > 0.988 ? 0.2 : 0);
    if (Math.abs(y - roll) < 3) v += 0.07;
    if (!active) v *= 0.82;
    const l = Math.floor(v * 6.4 - (y & 1) * 0.55 + (bayer(x, y) - 0.5) * 0.9);
    p.dot(x0 + x, y0 + y, C.phos[Math.max(0, Math.min(6, l))]);
  }
}

/** The telecom screen, `open` of the way open. */
export function drawCall(p: Painter, story: Story, faces: Faces | null, now: number, open: number, hover: boolean): void {
  const { vw, vh, out } = p, cx = vw >> 1, cy = vh >> 1;
  const behind = open < 1 ? out.slice() : null;
  for (let y = 0; y < vh; y++) out.fill(PALETTE[C.phos[y % 4 === 0 ? 1 : 0]], y * vw, (y + 1) * vw);

  const { who, text } = CALL[story.line], speaking = story.speaking;
  const voice = speaking ? 0.45 + 0.55 * noise(now * 13, 3, 437) : 0;
  const reach = Math.min(196, cx - 6), top = Math.max(5, cy - 104), left = cx - reach, right = cx + reach - PW;
  const bob = Math.round(Math.sin(now * 1.3) * 3.4 - 1);
  portrait(p, faces?.capsule ?? null, left, top, 0.3 + (who === 'capsule' ? voice : 0) + 0.12 * Math.sin(now * 3), who === 'capsule', bob, now, 1);
  const talk = who === 'man' && speaking && Math.floor(now * 9) % 2 === 0;
  const face = faces && (talk ? faces.man.talk : now % 4.3 < 0.14 ? faces.man.blink : faces.man.idle[Math.sin(now * 1.6) > 0 ? 1 : 0]);
  portrait(p, face, right, top, 0, who === 'man', 0, now, 2);

  // Between them: the band, the signal, and which way it runs.
  const mid = left + PW + 12, wide = right - 12 - mid;
  p.text('SIGNAL', cx - (textWidth('SIGNAL') >> 1), top + 2, C.phos[3]);
  p.rect(mid, top + 14, wide, 1, C.phos[2]);
  const bars = Math.floor(wide / 4);
  for (let i = 0; i < bars; i++) {
    const u = Math.abs(i / (bars - 1) - 0.5) * 2, still = 1 + noise(i * 0.7, now * 2, 438) * 3;
    const h = Math.round(still + voice * 26 * (1 - u * u) * noise(i * 0.9 + 7, now * (who === 'man' ? 7 : 15), 439));
    p.rect(mid + i * 4, top + 45 - h, 2, h * 2, C.phos[voice > 0 ? 5 : 3]);
  }
  p.rect(mid, top + 76, wide, 1, C.phos[2]);
  // Tuning scale, drifting: this station does not keep still.
  const drift = now * 1.7 + Math.sin(now * 0.7) * 5;
  for (let i = 0; i < wide; i++) {
    const n = Math.floor(i + drift);
    if (n % 6 === 0) p.rect(mid + i, top + 82, 1, n % 30 === 0 ? 7 : 3, C.phos[3]);
  }
  p.rect(cx, top + 80, 1, 12, C.phos[6]);
  const station = `${47 + Math.floor(drift / 60) % 3}.${String(Math.floor(drift * 1.6) % 100).padStart(2, '0')}`;
  p.text(station, cx - (textWidth(station) >> 1), top + 97, C.phos[5]);
  const dir = who === 'capsule' ? -1 : 1;
  for (let i = 0; i < 3; i++) {
    const on = speaking && Math.floor(now * 6) % 3 === i;
    for (let q = 0; q < 4; q++) p.rect(cx + dir * (10 + i * 9 + (3 - q)), top + 114 - q, 1, q * 2 + 1, C.phos[on ? 6 : 2]);
  }

  // What is said.
  const y = cy + 36;
  p.rect(left - 3, y - 8, right + PW - left + 6, 1, C.phos[2]);
  if (story.t > TUNING.story.open || story.scene !== 'call') {
    if (who === 'capsule') runes(p, text, story.heard, y + 4, now);
    else {
      const x = (vw - textWidth(text)) >> 1;
      p.text(text.slice(0, story.heard), x, y + 8, C.phos[6]);
    }
    if (story.scene === 'call' && story.line < CALL.length - 1 && story.heard >= text.length && now % 0.9 < 0.6) {
      p.text('E', cx - 5, y + 50, C.phos[5]);
      for (let q = 0; q < 4; q++) p.rect(cx + 5 + q, y + 52 + q, 7 - q * 2, 1, C.phos[5]);
    }
  }
  if (story.scene === 'prompt') {
    const r = departButton(vw, vh), pulse = now % 1 < 0.6;
    button(p, r, 'DEPART', hover, C.phos[pulse || hover ? 6 : 4], C.phos[1], C.phos[3]);
  }

  if (!behind) return;
  // Opens from a bright line across the middle, through static.
  const half = Math.round(ease(open) * (vh / 2 + 1));
  for (let j = 0; j < vh; j++) {
    if (Math.abs(j - cy) > half) { out.set(behind.subarray(j * vw, (j + 1) * vw), j * vw); continue; }
    for (let x = 0; x < vw; x++) if (hash(x, j + Math.floor(now * 30) * 977, 440) > 0.35 + open * 0.65) out[j * vw + x] = PALETTE[C.phos[2 + Math.floor(hash(x, j, Math.floor(now * 30)) * 4)]];
    if (Math.abs(j - cy) >= half - 1) out.fill(PALETTE[C.phos[6]], j * vw, (j + 1) * vw);
  }
}

// --- The safehouse menu --------------------------------------------------------------------------

export const menuButton = (vw: number, vh: number, i: number): Rect => ({ x: vw - 142, y: (vh >> 1) - 6 + i * 27, w: 116, h: 21 });

export function drawMenu(p: Painter, t: number, pointer: { x: number; y: number }): void {
  // Slides in and settles.
  const k = ease(t / 0.5), off = Math.round((1 - k) * 160);
  const x = p.vw - 142 + off, y = (p.vh >> 1) - 38;
  p.text('SAFEHOUSE', x, y, C.bright);
  p.rect(x, y + 13, 116, 1, C.amber);
  MENU.forEach((m, i) => {
    const r = menuButton(p.vw, p.vh, i);
    const over = inside(r, pointer.x, pointer.y);
    button(p, { ...r, x: r.x + off }, m.label, over, over ? C.bright : C.amber, C.outline, C.redDark);
  });
}
