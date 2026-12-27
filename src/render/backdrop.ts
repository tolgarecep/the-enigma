import { bayer, hash, noise, rng } from './iso.ts';
import { C } from './palette.ts';

const EMPTY = 255;

interface Layer {
  w: number; h: number;
  px: Uint8Array;
  /** Fraction of the camera's movement this layer follows. */
  fx: number; fy: number;
  dx: number; dy: number;
}

/** The dead city at sunset: sky, clouds, and three depths of skyline, each sliding a little more. */
export class Backdrop {
  private readonly layers: Layer[] = [];
  /** Row of the horizon within every layer. */
  private readonly horizon: number;
  private readonly pad = 90;
  private sunX: number;
  /** The same sky after dark. */
  private nightSky!: Uint8Array;
  private night = 0;
  private readonly home: number;

  /** `home` is how far along its travel the camera sits over the block, where the view is composed. */
  constructor(vw: number, vh: number, travel: number, home: number) {
    this.home = home;
    this.horizon = Math.round(vh * 0.47) + this.pad;
    this.sunX = Math.round(vw * 0.24);
    const make = (fx: number, fy: number): Layer => {
      const w = Math.ceil(vw + travel * fx) + 4, h = vh + this.pad * 2;
      const l = { w, h, px: new Uint8Array(w * h).fill(EMPTY), fx, fy, dx: 0, dy: 0 };
      this.layers.push(l);
      return l;
    };
    // Nearest first, the order they are looked up in.
    this.near(make(0.24, 0.15));
    this.mid(make(0.13, 0.11));
    this.far(make(0.07, 0.08));
    this.clouds(make(0.035, 0.05));
    this.sunX += Math.round(home * 0.02);
    this.sky(make(0.02, 0.05), this.sunX);
  }

  /** Camera position relative to its leftmost point, and to the level's middle row. */
  aim(camX: number, camY: number, night: number): void {
    this.night = night;
    for (const l of this.layers) {
      l.dx = Math.max(0, Math.round(camX * l.fx));
      l.dy = this.pad + Math.round(camY * l.fy);
    }
  }

  sample(x: number, y: number): number {
    const { layers } = this, last = layers.length - 1;
    for (let i = 0; i <= last; i++) {
      const l = layers[i];
      const yy = Math.max(0, Math.min(l.h - 1, y + l.dy)), xx = Math.min(l.w - 1, x + l.dx);
      if (i === last) return this.skyAt(l, xx, yy);
      const c = l.px[yy * l.w + xx];
      if (c !== EMPTY) return c;
    }
    return C.ink;
  }

  /** The sun, which sinks behind the city as night comes, over a sky that turns grain by grain. */
  private skyAt(l: Layer, x: number, y: number): number {
    const { night, horizon: H } = this;
    if (night < 1 && y < H + 6) {
      const sunY = H - 38 + Math.round(night * 84), dx = x - this.sunX, dy = y - sunY;
      if (dx * dx + dy * dy < 22.5 * 22.5) return dy > 5 && dy % 5 === 0 ? C.sky[C.sky.length - 2] : C.sun;
    }
    return (night > 0 && bayer(x, y) < night ? this.nightSky : l.px)[y * l.w + x];
  }

  private sky(l: Layer, sunX: number): void {
    const H = this.horizon, sunY = H - 38, n = C.sky.length - 1;
    for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) {
      const d = Math.hypot(x - sunX, (y - sunY) * 1.25);
      let t = Math.pow(Math.max(0, Math.min(1, y / H)), 1.7) * 0.82;
      t += Math.max(0, 1 - d / 190) * 0.3 + Math.max(0, 1 - d / 46) * 0.12;
      if (y > H) t = 0.8 - (y - H) * 0.012;
      const v = Math.max(0, Math.min(1, t)) * n;
      l.px[y * l.w + x] = C.sky[Math.min(n, Math.floor(v + bayer(x, y)))];
    }

    const m = C.night.length - 1;
    this.nightSky = new Uint8Array(l.w * l.h);
    for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) {
      // A last ember stays low where the sun went.
      const glow = Math.max(0, 1 - Math.hypot((x - sunX) / 2.4, y - H) / 80) * 0.45;
      const t = y > H ? 0.55 : Math.pow(Math.max(0, y / H), 3) * 0.6 + glow;
      let c = C.night[Math.min(m, Math.floor(Math.min(1, t) * m + bayer(x, y)))];
      const h = hash(x, y, 221);
      if (y < H - 24 && h < 0.0042) c = h < 0.0013 ? C.star : C.starDim;
      // The moon, a few days past full, standing where the sun went down.
      const mx = x - sunX - 14, my = y - (H - 84);
      if (mx * mx + my * my < 10.5 * 10.5) {
        const dark = (mx + 13) ** 2 + (my + 3) ** 2 > 21.5 * 21.5;
        const sea = noise(x / 4, y / 4, 222) > 0.62;
        c = dark ? C.starDim : sea ? C.moonSea : C.star;
      }
      this.nightSky[y * l.w + x] = c;
    }
  }

  private clouds(l: Layer): void {
    const H = this.horizon;
    const f = (x: number, y: number) => {
      const band = noise(x / 95, y / 9, 201) * 0.6 + noise(x / 28, y / 4, 202) * 0.28 + noise(x / 9, y / 2, 203) * 0.12;
      return band - 0.61 - Math.abs(y - (H - 85)) / 420;
    };
    for (let y = 8; y < H - 20; y++) for (let x = 0; x < l.w; x++) {
      if (f(x, y) <= 0) continue;
      const under = f(x, y + 2) <= 0, high = y < H - 90;
      l.px[y * l.w + x] = under ? (high ? C.sky[6] : C.cloudLit) : high ? C.sky[3] : C.sky[5];
    }
    // Birds, far off.
    for (const [x, y] of [[150, 88], [158, 84], [167, 90], [176, 86], [330, 70], [338, 73]]) {
      const k = (y + H - 160) * l.w + x;
      for (const o of [-2 - l.w, -1, 0, 1, 2 - l.w]) if (x + 2 < l.w) l.px[k + o] = C.sky[1];
    }
  }

  /** One wrecked building. `cols` = [body, darker detail, sunlit edge]. */
  private tower(l: Layer, x0: number, w: number, top: number, cols: number[], seed: number, o: { cell: number; lean?: number; shell?: number }): void {
    const H = this.horizon, r = rng(seed), h = H - top;
    const slant = (r() - 0.5) * 1.6, cut = 3 + r() * Math.min(18, h * 0.3);
    const shell = o.shell ?? (r() < 0.5 ? 0.3 + r() * 0.35 : 0);
    const cw = o.cell, ch = o.cell + 1;
    for (let i = 0; i < w; i++) {
      const u = i / w - 0.5;
      const edge = Math.floor(top + Math.max(0, slant * u * cut * 2) + (noise(i / 3, seed, 211) > 0.55 ? cut * 0.35 * hash(i >> 1, seed, 212) : 0) + hash(i, seed, 213) * 1.6);
      for (let y = edge; y < l.h; y++) {
        const x = Math.round(x0 + i + (o.lean ?? 0) * (H - y));
        if (x < 0 || x >= l.w) continue;
        const k = y * l.w + x;
        const gx = i % cw, gy = (y - top) % ch;
        const pane = gx > 0 && gx < cw && gy > 0 && gy < ch - 1 && i > 1 && i < w - 1 && (cw < 4 || gx !== 1);
        const id = hash((i / cw) | 0, ((y - top) / ch) | 0, seed);
        let c = cols[0];
        if (pane && y < H) {
          const gone = shell * (1.25 - (y - top) / (h * 0.8));
          if (id < gone) c = EMPTY;
          else if (id < 0.75) c = cols[1];
        }
        if (i === 0 || (i === 1 && w > 14)) c = cols[2];
        if (y === edge && c !== EMPTY) c = cols[2];
        if (c === EMPTY) { if (y > edge + 1) l.px[k] = EMPTY; } else l.px[k] = c;
      }
      // Reinforcement standing out of the break.
      if (r() < 0.16) {
        const x = Math.round(x0 + i + (o.lean ?? 0) * (H - edge));
        for (let q = 1; q < 2 + r() * 5; q++) if (x >= 0 && x < l.w && edge - q >= 0) l.px[(edge - q) * l.w + x] = cols[0];
      }
    }
  }

  /** Keeps the view of the sun open: 0 right in front of it, 1 well to the side. */
  private clearOfSun(x: number, l: Layer): number {
    return Math.min(1, Math.max(0, (Math.abs(x - this.sunX - this.home * l.fx) - 16) / 34));
  }

  /** Mist gathering at the foot of a layer. */
  private haze(l: Layer, from: number, depth: number, colors: number[]): void {
    for (let y = from; y < l.h; y++) for (let x = 0; x < l.w; x++) {
      const k = y * l.w + x;
      const v = ((y - from) / depth) * colors.length;
      const i = Math.floor(v + bayer(x, y) - 1);
      if (i >= 0 && (l.px[k] !== EMPTY || y > this.horizon)) l.px[k] = colors[Math.min(colors.length - 1, i)];
    }
  }

  private far(l: Layer): void {
    const H = this.horizon, r = rng(31);
    for (let x = -10; x < l.w;) {
      const w = 7 + Math.floor(r() * 13), centre = Math.sin(x / 60) * 14;
      this.tower(l, x, w, Math.round(H - 14 - (r() * 38 + centre) * (0.35 + 0.65 * this.clearOfSun(x + w / 2, l))), C.far, 500 + x, { cell: 3, shell: r() < 0.3 ? 0.35 : 0 });
      x += w + Math.floor(r() * 7) - 1;
    }
    this.haze(l, H - 16, 30, [C.far[2], C.sky[7]]);
  }

  private mid(l: Layer): void {
    const H = this.horizon, r = rng(77);
    for (let x = -14; x < l.w;) {
      const w = 13 + Math.floor(r() * 20);
      const tall = r() < 0.36;
      const y = Math.round(H - 14 - (r() * 26 + (tall ? 38 : 0)) * this.clearOfSun(x + w / 2, l));
      this.tower(l, x, w, y, C.mid, 900 + x, { cell: 4, lean: r() < 0.16 ? (r() - 0.5) * 0.36 : 0 });
      x += w + Math.floor(r() * 24);
    }
    // A tower crane, frozen mid-swing.
    const cx = Math.min(l.w - 60, 258 + Math.round(this.home * l.fx)), top = H - 92;
    const dot = (x: number, y: number, c = C.mid[0]) => { if (x >= 0 && x < l.w && y >= 0) l.px[Math.round(y) * l.w + Math.round(x)] = c; };
    for (let y = top; y < H; y++) { dot(cx, y, C.mid[2]); dot(cx + 3, y); dot(cx + 1 + ((y >> 1) & 1), y); }
    for (let i = -16; i < 52; i++) { dot(cx + i, top + 3); if (i > 0) { dot(cx + i, top + 0 + Math.floor(i / 26)); if (i % 3 === 0) { dot(cx + i, top + 1); dot(cx + i + 1, top + 2); } } }
    for (let y = 0; y < 6; y++) for (let x = -16; x < -10; x++) dot(cx + x, top + 3 + y);
    for (let i = 0; i < 9; i++) { dot(cx + 1, top - i); dot(cx + 1 + i * 3, top - 8 + i); dot(cx + 1 - i * 1.6, top - 8 + i * 1.2); }
    for (let y = 0; y < 26; y++) dot(cx + 38, top + 4 + y);
    this.haze(l, H + 2, 34, [C.mid[2], C.far[1], C.mid[2]]);
  }

  private near(l: Layer): void {
    const H = this.horizon, r = rng(118), base = H + 34;
    for (let x = -20; x < l.w;) {
      const w = 26 + Math.floor(r() * 30);
      this.tower(l, x, w, Math.round(base - 26 - r() * 34), C.near, 1300 + x, { cell: 6 });
      x += w + 8 + Math.floor(r() * 50);
    }
    // A flyover with a span missing.
    const deck = H + 16;
    for (let x = 0; x < l.w; x++) {
      const m = x % 210;
      const broken = m > 118 && m < 168;
      const sag = m > 104 && m <= 118 ? Math.floor((m - 104) * 0.7) : 0;
      if (!broken) for (let y = 0; y < 5; y++) l.px[(deck + sag + y) * l.w + x] = y === 0 ? C.near[2] : y === 4 ? C.near[1] : C.near[0];
      if (!broken && sag === 0 && m % 7 === 0) l.px[(deck - 1) * l.w + x] = l.px[(deck - 2) * l.w + x] = C.near[0];
      if ((m % 42) < 5 && !(m > 122 && m < 165)) for (let y = deck + 5; y < base + 40; y++) l.px[y * l.w + x] = m % 42 === 0 ? C.near[2] : C.near[0];
    }
    // Low roofs receding into the dark below.
    for (let row = 0; row < 5; row++) {
      let x = -8 - row * 7;
      while (x < l.w) {
        const w = 18 + Math.floor(r() * 34), y0 = base + row * 24 + Math.floor(r() * 14);
        for (let i = 0; i < w; i++) for (let y = y0; y < l.h; y++) {
          const xx = x + i;
          if (xx < 0 || xx >= l.w) continue;
          l.px[y * l.w + xx] = y === y0 && row < 3 ? C.near[2] : (y - y0 > 5 && y - y0 < 9 && (i >> 1) % 4 === 1) ? C.ink : row > 1 ? C.near[1] : C.near[0];
        }
        x += w + Math.floor(r() * 5);
      }
    }
    this.haze(l, base + 34, 90, [C.near[1], C.shadow, C.ink]);
  }
}
