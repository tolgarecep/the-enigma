import { TUNING } from '../config.ts';
import type { LevelDef, PropDef } from '../level.ts';
import { PROP_SHAPES, WALL_HEIGHT, WALL_THICKNESS } from '../sim/world.ts';
import { hash, noise, rng } from './iso.ts';
import { MAT, type Material } from './palette.ts';
import type { Mesh } from './raster.ts';

/** Marks geometry that the ground texture should paint. */
export const TAG_GROUND = 1;
export const TAG_CLIFF = 2;
export const TAG_PLAIN = 3;
export const TAG_WALL = 4;
export const TAG_SHOP = 5;
/** Paintwork that rusts through. */
export const TAG_PAINT = 6;

/** Builds in prop space: origin at the centre of the footprint, long side along x. */
class Builder {
  private readonly m: Mesh;
  private readonly x: number;
  private readonly y: number;
  private readonly turn: boolean;
  constructor(m: Mesh, x = 0, y = 0, turn = false) {
    this.m = m; this.x = x; this.y = y; this.turn = turn;
  }
  use(mat: Material, tag = TAG_PLAIN): this {
    this.m.mat = MAT[mat];
    this.m.tag = tag;
    this.m.back = -1;
    return this;
  }
  p(x: number, y: number, z: number): number[] {
    return this.turn ? [this.x + y, this.y + x, z] : [this.x + x, this.y + y, z];
  }
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): this {
    return this.hexa([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z0, z1);
  }
  /** Four footprint corners at the bottom, and optionally different ones at the top. */
  hexa(b: number[][], z0: number, z1: number, t: number[][] = b): this {
    this.m.hexa([...b.map(([x, y, z]) => this.p(x, y, z ?? z0)), ...t.map(([x, y, z]) => this.p(x, y, z ?? z1))]);
    return this;
  }
  line(a: number[], b: number[]): this {
    this.m.line(this.p(a[0], a[1], a[2]), this.p(b[0], b[1], b[2]));
    return this;
  }
  tri(a: number[], b: number[], c: number[]): this {
    const [p, q, r] = [a, b, c].map((v) => this.p(v[0], v[1], v[2]));
    this.m.tri(p[0], p[1], p[2], q[0], q[1], q[2], r[0], r[1], r[2]);
    return this;
  }
  /** Round body around an axis: 'z' stands up, 'y' is a wheel. */
  drum(x: number, y: number, z: number, r: number, len: number, axis: 'y' | 'z' | 'x', n = 12): this {
    const at = (i: number, k: number) => {
      const a = (i / n) * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r;
      return axis === 'z' ? this.p(x + c, y + s, z + k * len)
        : axis === 'y' ? this.p(x + c, y + k * len, z + s) : this.p(x + k * len, y + c, z + s);
    };
    const mid = (k: number) => axis === 'z' ? this.p(x, y, z + k * len) : axis === 'y' ? this.p(x, y + k * len, z) : this.p(x + k * len, y, z);
    for (let i = 0; i < n; i++) {
      this.m.quad(at(i, 0), at(i + 1, 0), at(i + 1, 1), at(i, 1));
      for (const k of [0, 1]) {
        const a = at(i, k), b = at(i + 1, k), c = mid(k);
        this.m.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      }
    }
    return this;
  }
  /** A tumbled block of masonry. */
  chunk(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number, tilt: number): this {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const at = (u: number, v: number, w: number) => [x + u * sx * c - v * sy * s, y + u * sx * s + v * sy * c, z + w * sz + u * sx * tilt];
    this.m.hexa([[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]
      .map(([u, v, w]) => { const q = at(u, v, w); return this.p(q[0], q[1], q[2]); }));
    return this;
  }
}

/** Stalks of dry grass. */
export function weeds(m: Mesh, x: number, y: number, r: () => number, size: number): void {
  const b = new Builder(m, x, y).use('grass');
  const n = 3 + Math.floor(r() * 5 * size);
  for (let i = 0; i < n; i++) {
    const dx = (r() - 0.5) * 0.5 * size, dy = (r() - 0.5) * 0.5 * size, h = (0.18 + r() * 0.34) * size;
    b.line([dx, dy, 0], [dx + (r() - 0.35) * 0.16, dy + (r() - 0.6) * 0.16, h]);
  }
}

function rebar(b: Builder, x: number, y: number, z: number, r: () => number, n: number, spread: number): void {
  b.use('rust');
  for (let i = 0; i < n; i++) {
    const dx = (r() - 0.5) * spread, dy = (r() - 0.5) * spread, h = 0.25 + r() * 0.4;
    const kx = (r() - 0.5) * 0.3, ky = (r() - 0.5) * 0.3;
    b.line([x + dx, y + dy, z - 0.1], [x + dx + kx * 0.3, y + dy + ky * 0.3, z + h * 0.6]);
    b.line([x + dx + kx * 0.3, y + dy + ky * 0.3, z + h * 0.6], [x + dx + kx * 1.6, y + dy + ky * 1.6, z + h]);
  }
}

function rubble(b: Builder, r: () => number, a: number, c: number, top: number, count: number, mats: Material[]): void {
  // Solid heap first, so no gaps show through, then loose blocks over it.
  b.use('soil');
  const N = 14;
  const ring = (i: number, k: number) => {
    const t = (i / N) * Math.PI * 2, j = 0.85 + 0.2 * hash(i % N, Math.round(k * 10), 7);
    return [Math.cos(t) * a * k * j, Math.sin(t) * c * k * j, k > 0.9 ? 0 : k > 0.5 ? top * 0.45 : top * 0.72];
  };
  for (let i = 0; i < N; i++) {
    for (const [k0, k1] of [[1, 0.7], [0.7, 0.3]]) {
      b.tri(ring(i, k0), ring(i + 1, k0), ring(i + 1, k1)).tri(ring(i, k0), ring(i + 1, k1), ring(i, k1));
    }
    b.tri(ring(i, 0.3), ring(i + 1, 0.3), [0, 0, top * 0.75]);
  }
  for (let i = 0; i < count; i++) {
    const t = r() * Math.PI * 2, d = Math.sqrt(r());
    const s = 0.1 + r() * r() * 0.3;
    b.use(mats[Math.floor(r() * mats.length)]);
    const h = top * 0.8 * (1 - d * d);
    b.chunk(Math.cos(t) * d * (a - s * 0.6), Math.sin(t) * d * (c - s * 0.6), Math.max(0, h - 0.08), s, s * (0.5 + r() * 0.5), 0.1 + r() * 0.2, r() * 3, (r() - 0.5) * 0.8);
  }
  rebar(b, 0, 0, top * 0.8, r, 4, a);
}

type Paint = 'paintTeal' | 'paintCream' | 'paintRed';
const PAINTS: Paint[] = ['paintCream', 'paintTeal', 'paintRed'];

function car(b: Builder, v: number, r: () => number): void {
  const paint = PAINTS[v % 3];
  const w = 0.82;
  b.use('metal').box(-1.95, -0.7, 0.14, 1.95, 0.7, 0.35);
  b.use(paint, TAG_PAINT);
  b.box(-2.08, -w, 0.26, 2.08, w, 0.66);
  // Bonnet and boot, sloping to the ends.
  b.hexa([[0.95, -w, 0.66], [2.06, -w, 0.66], [2.06, w, 0.66], [0.95, w, 0.66]], 0, 0,
    [[0.95, -w + 0.06, 0.98], [2.0, -w + 0.1, 0.84], [2.0, w - 0.1, 0.84], [0.95, w - 0.06, 0.98]]);
  b.hexa([[-2.06, -w, 0.66], [-1.0, -w, 0.66], [-1.0, w, 0.66], [-2.06, w, 0.66]], 0, 0,
    [[-2.0, -w + 0.1, 0.9], [-1.0, -w + 0.06, 0.98], [-1.0, w - 0.06, 0.98], [-2.0, w - 0.1, 0.9]]);
  b.box(-1.0, -w, 0.66, 0.95, w, 0.94);
  // Cabin: dark glass between painted pillars and roof.
  const lo = [[-1.15, -0.76], [1.1, -0.76], [1.1, 0.76], [-1.15, 0.76]], hi = [[-0.78, -0.62], [0.5, -0.62], [0.5, 0.62], [-0.78, 0.62]];
  b.use('glass').hexa(lo, 0.94, 1.36, hi);
  b.use(paint, TAG_PAINT);
  b.box(-0.84, -0.66, 1.34, 0.56, 0.66, 1.44);
  const pillar = (i: number, k: number) => {
    const [x0, y0] = lo[i], [x1, y1] = hi[i], s = Math.sign(y0), d = 0.09 * k;
    b.hexa([[x0, y0], [x0 + d, y0], [x0 + d, y0 + s * 0.03], [x0, y0 + s * 0.03]], 0.92, 1.38,
      [[x1, y1], [x1 + d, y1], [x1 + d, y1 + s * 0.03], [x1, y1 + s * 0.03]]);
  };
  pillar(0, 1); pillar(3, 1); pillar(1, -1); pillar(2, -1);
  for (const s of [-1, 1]) b.hexa([[-0.12, s * 0.77], [0.0, s * 0.77], [0.0, s * 0.8], [-0.12, s * 0.8]], 0.92, 1.38, [[-0.12, s * 0.63], [0.0, s * 0.63], [0.0, s * 0.66], [-0.12, s * 0.66]]);
  // Door seams, lamps, bumpers.
  b.use('none');
  for (const s of [-1, 1]) for (const x of [-0.95, -0.06, 0.9]) b.line([x, s * (w + 0.01), 0.34], [x, s * (w + 0.01), 0.92]);
  b.use('white').box(2.07, -0.7, 0.5, 2.1, -0.42, 0.64);
  if (v !== 1) b.box(2.07, 0.42, 0.5, 2.1, 0.7, 0.64);
  b.use('sign').box(-2.1, 0.45, 0.52, -2.07, 0.74, 0.66).box(-2.1, -0.74, 0.52, -2.07, -0.45, 0.66);
  b.use('metal').box(2.06, -0.8, 0.26, 2.13, 0.8, 0.4).box(-2.13, -0.8, 0.26, -2.06, 0.8, 0.4);
  // Flat tyres in dark arches, one wheel gone.
  for (const x of [-1.3, 1.3]) for (const s of [-1, 1]) {
    b.use('none').drum(x, s > 0 ? w - 0.05 : -w - 0.03, 0.3, 0.36, 0.08, 'y');
    if (x > 0 && s > 0 && v === 0) continue;
    b.use('metal').drum(x, s > 0 ? w : -w - 0.08, 0.25, 0.26, 0.08, 'y');
    b.use('rust').drum(x, s > 0 ? w + 0.07 : -w - 0.09, 0.25, 0.12, 0.03, 'y');
  }
  void r;
}

function bus(b: Builder, r: () => number): void {
  const L = 3.25, w = 0.96;
  b.use('metal').box(-L + 0.1, -w + 0.1, 0.12, L - 0.1, w - 0.1, 0.4);
  b.use('paintCream', TAG_PAINT).box(-L, -w, 0.3, L, w, 1.3);
  b.box(-L, -w, 1.92, L, w, 2.28);
  b.box(-L + 0.1, -w + 0.12, 2.28, L - 0.1, w - 0.12, 2.35);
  b.use('paintTeal', TAG_PAINT).box(-L - 0.015, -w - 0.015, 0.72, L + 0.015, w + 0.015, 1.02);
  b.use('glass').box(-L + 0.05, -w + 0.05, 1.3, L - 0.05, w - 0.05, 1.92);
  b.use('paintCream', TAG_PAINT);
  for (let i = 0; i <= 7; i++) {
    const x = -L + (i / 7) * (2 * L - 0.12);
    b.box(x, -w, 1.3, x + 0.12, w, 1.92);
  }
  b.box(-L, -w, 1.3, -L + 0.08, -w + 0.12, 1.92).box(L - 0.08, -0.06, 1.3, L, 0.06, 1.92);
  // Some panes boarded over.
  b.use('wood').box(-1.35, w - 0.02, 1.32, -0.55, w + 0.02, 1.88).box(1.4, w - 0.02, 1.32, 2.2, w + 0.02, 1.7);
  // Folding door facing the street.
  b.use('none').box(2.3, w, 0.38, 2.92, w + 0.02, 1.88);
  b.use('metal').box(2.58, w, 0.38, 2.64, w + 0.04, 1.88);
  b.use('white').box(L, -0.8, 0.45, L + 0.03, -0.55, 0.62).box(L, 0.55, 0.45, L + 0.03, 0.8, 0.62);
  b.use('metal').box(-1.6, -0.4, 2.35, -0.6, 0.4, 2.44).box(1.0, -0.4, 2.35, 1.6, 0.3, 2.42);
  for (const x of [-2.1, 1.75]) for (const s of [-1, 1]) {
    b.use('none').drum(x, s > 0 ? w - 0.05 : -w - 0.02, 0.36, 0.44, 0.07, 'y');
    b.use('metal').drum(x, s > 0 ? w : -w - 0.06, 0.3, 0.32, 0.06, 'y');
    b.use('rust').drum(x, s > 0 ? w + 0.05 : -w - 0.08, 0.3, 0.14, 0.03, 'y');
  }
  void r;
}

function tree(b: Builder, r: () => number): void {
  const grow = (x: number, y: number, z: number, dx: number, dy: number, dz: number, len: number, w: number, depth: number) => {
    const ex = x + dx * len, ey = y + dy * len, ez = z + dz * len;
    b.use('bark');
    if (w > 0.035) {
      b.hexa([[x - w, y - w, z], [x + w, y - w, z], [x + w, y + w, z], [x - w, y + w, z]], 0, 0,
        [[ex - w * 0.7, ey - w * 0.7, ez], [ex + w * 0.7, ey - w * 0.7, ez], [ex + w * 0.7, ey + w * 0.7, ez], [ex - w * 0.7, ey + w * 0.7, ez]]);
    } else b.line([x, y, z], [ex, ey, ez]);
    if (depth === 0) {
      if (r() < 0.75) {
        b.use(r() < 0.5 ? 'scarf' : 'grass');
        for (let i = 0; i < 3; i++) {
          const q = [ex + (r() - 0.5) * 0.3, ey + (r() - 0.5) * 0.3, ez + (r() - 0.5) * 0.3];
          b.line(q, [q[0] + 0.04, q[1] - 0.04, q[2]]);
        }
      }
      return;
    }
    const n = depth > 2 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, k = 0.35 + r() * 0.4;
      const nx = dx + Math.cos(a) * k, ny = dy + Math.sin(a) * k, nz = dz * 0.95, l = Math.hypot(nx, ny, nz);
      grow(ex, ey, ez, nx / l, ny / l, nz / l, len * (0.62 + r() * 0.2), w * 0.55, depth - 1);
    }
  };
  grow(0, 0, 0, 0.06, -0.05, 1, 1.1, 0.1, 4);
}

function prop(base: Mesh, tall: Mesh, d: PropDef, i: number): void {
  const r = rng(i * 97 + 13);
  // A tower keeps its full height even when it hides the man, or its scout would hang in the air.
  const isTall = d.kind !== 'tower' && PROP_SHAPES[d.kind].some((s) => s[4] > 1.7);
  const b = new Builder(isTall ? tall : base, d.x, d.y, d.turn ?? false);
  const v = d.v ?? 0;
  switch (d.kind) {
    case 'car': car(b, v, r); break;
    case 'bus': bus(b, r); break;
    case 'rubble':
      rubble(b, r, 1.15, 0.95, 1.08, 34, v % 2 ? ['concrete', 'brick', 'plaster'] : ['brick', 'concrete', 'concrete', 'wood']);
      break;
    case 'barrier':
      b.use('concrete');
      for (const [x0, x1] of [[-1.2, -0.02], [0.02, 1.2]]) {
        b.hexa([[x0, -0.3], [x1, -0.3], [x1, 0.3], [x0, 0.3]], 0, 0.3, [[x0, -0.26], [x1, -0.26], [x1, 0.26], [x0, 0.26]]);
        b.hexa([[x0, -0.26], [x1, -0.26], [x1, 0.26], [x0, 0.26]], 0.3, 1.07, [[x0, -0.12], [x1, -0.12], [x1, 0.12], [x0, 0.12]]);
      }
      // Faded hazard bands.
      b.use('sign', TAG_PAINT);
      for (const x of [-0.95, -0.35, 0.25, 0.85]) {
        b.hexa([[x - 0.1, -0.2], [x + 0.14, -0.2], [x + 0.14, 0.205], [x - 0.1, 0.205]], 0.66, 0.9, [[x - 0.02, -0.16], [x + 0.22, -0.16], [x + 0.22, 0.175], [x - 0.02, 0.175]]);
      }
      break;
    case 'column':
    case 'stump': {
      const h = d.kind === 'stump' ? 0.95 : 2.45, s = 0.4;
      b.use('concrete').box(-s - 0.04, -s - 0.04, 0, s + 0.04, s + 0.04, 0.16);
      b.use('plaster', TAG_WALL);
      for (const [x0, y0] of [[-s, -s], [0, -s], [-s, 0], [0, 0]]) b.box(x0, y0, 0, x0 + s, y0 + s, h + r() * 0.3);
      rebar(b, 0, 0, h + 0.1, r, 5, 0.6);
      if (d.kind === 'stump') {
        b.use('concrete');
        for (let k = 0; k < 6; k++) b.chunk((r() - 0.5) * 1.3, (r() - 0.5) * 1.3, 0, 0.09, 0.07, 0.1, r() * 3, 0.2);
      }
      break;
    }
    case 'dumpster': {
      const p: Material = v ? 'paintRed' : 'paintTeal';
      b.use(p, TAG_PAINT).hexa([[-0.92, -0.5], [0.92, -0.5], [0.92, 0.5], [-0.92, 0.5]], 0.12, 1.02, [[-1.0, -0.6], [1.0, -0.6], [1.0, 0.6], [-1.0, 0.6]]);
      for (const x of [-0.62, 0, 0.62]) b.box(x - 0.05, -0.6, 0.2, x + 0.05, 0.6, 1.0);
      b.use('metal').box(-1.03, -0.62, 1.02, 0.02, 0.62, 1.12);
      b.use('none').box(0.06, -0.54, 1.02, 0.96, 0.54, 1.04);
      b.use('metal').hexa([[0.04, -0.62], [1.03, -0.62], [1.03, -0.56], [0.04, -0.56]], 1.02, 1.6, [[0.04, -0.82], [1.03, -0.82], [1.03, -0.76], [0.04, -0.76]]);
      b.use('wood').chunk(0.4, 0.1, 1.0, 0.3, 0.08, 0.08, 0.6, 0.3);
      b.use('paintCream').chunk(0.6, -0.1, 0.98, 0.16, 0.14, 0.16, 1.1, 0.1);
      b.use('none').box(-0.85, -0.45, 0, -0.7, 0.45, 0.13).box(0.7, -0.45, 0, 0.85, 0.45, 0.13);
      break;
    }
    case 'shelf': {
      b.use('metal').box(-1.1, -0.3, 0, 1.1, -0.24, 2.0);
      for (const x of [-1.1, -0.03, 1.04]) b.box(x, -0.3, 0, x + 0.06, 0.3, 2.0);
      for (let k = 0; k < 4; k++) {
        const z = 0.12 + k * 0.6;
        b.use('metal').box(-1.1, -0.3, z, 1.1, 0.3, z + 0.06);
        if (k === 3) continue;
        for (let q = 0; q < 7; q++) {
          if (r() < 0.4) continue;
          const x = -0.95 + q * 0.29, mats: Material[] = ['wood', 'paintCream', 'paintTeal', 'rust', 'white'];
          b.use(mats[Math.floor(r() * 5)]).box(x, -0.15, z + 0.06, x + 0.14 + r() * 0.1, 0.12 + r() * 0.12, z + 0.2 + r() * 0.26);
        }
      }
      break;
    }
    case 'counter':
      b.use('wood').box(-1.24, -0.34, 0, 1.24, 0.34, 0.94);
      b.use('paintTeal', TAG_PAINT);
      for (let k = 0; k < 4; k++) b.box(-1.16 + k * 0.6, -0.37, 0.14, -0.64 + k * 0.6, 0.37, 0.8);
      b.use('concrete').box(-1.32, -0.42, 0.94, 1.32, 0.42, 1.05);
      b.use('metal').box(0.5, -0.2, 1.05, 0.95, 0.16, 1.32);
      b.use('white').box(-0.7, -0.1, 1.05, -0.56, 0.04, 1.17);
      b.use('wood').chunk(-0.2, 0.05, 1.05, 0.16, 0.12, 0.05, 0.5, 0);
      break;
    case 'barrels': {
      const spots: [number, number, Material][] = [[-0.3, -0.3, 'paintTeal'], [0.32, -0.28, 'rust'], [-0.28, 0.32, 'rust'], [0.33, 0.33, 'paintRed']];
      for (const [x, y, m] of spots) {
        const h = 0.98 + r() * 0.05;
        b.use(m, TAG_PAINT).drum(x, y, 0, 0.29, h, 'z', 14);
        b.use('metal').drum(x, y, 0.33, 0.305, 0.05, 'z', 14).drum(x, y, 0.66, 0.305, 0.05, 'z', 14).drum(x, y, h - 0.03, 0.3, 0.05, 'z', 14);
      }
      break;
    }
    case 'lamp': {
      const k = i % 2 ? 0.35 : -0.25;
      b.use('concrete').box(-0.15, -0.15, 0, 0.15, 0.15, 0.26);
      b.use('metal').hexa([[-0.06, -0.06], [0.06, -0.06], [0.06, 0.06], [-0.06, 0.06]], 0.2, 4.0, [[k - 0.04, -0.04], [k + 0.04, -0.04], [k + 0.04, 0.04], [k - 0.04, 0.04]]);
      b.hexa([[k - 0.04, -0.04], [k + 0.04, -0.04], [k + 0.04, 0.9], [k - 0.04, 0.9]], 3.95, 4.02, [[k - 0.03, 0, 4.0], [k + 0.03, 0, 4.0], [k + 0.03, 0.95, 4.2], [k - 0.03, 0.95, 4.2]]);
      b.use('white').box(k - 0.1, 0.8, 4.08, k + 0.1, 1.25, 4.2);
      b.use('none').line([k, 1.0, 4.08], [k + 0.05, 1.05, 3.6]);
      break;
    }
    case 'slab': {
      // A floor slab that came down in one piece, propped on its own rubble.
      rubble(b, r, 1.35, 0.5, 0.8, 22, ['concrete', 'brick']);
      b.use('concrete').hexa([[-1.5, -0.45, 0.72], [1.4, -0.48, 0.86], [1.45, 0.42, 0.82], [-1.42, 0.48, 0.7]], 0, 0,
        [[-1.5, -0.45, 0.94], [1.4, -0.48, 1.08], [1.45, 0.42, 1.04], [-1.42, 0.48, 0.92]]);
      b.use('rust');
      for (let k = 0; k < 6; k++) { const y = -0.4 + k * 0.15; b.line([1.4, y, 0.95], [1.65 + r() * 0.25, y + (r() - 0.5) * 0.15, 0.7 + r() * 0.4]); }
      break;
    }
    case 'tower': {
      // Boarded-in timber tower, with a deck to stand on, a rail, and a ladder up the lit side.
      const H = TUNING.scout.towerHeight, s = 0.64;
      b.use('wood').box(-s, -s, 0, s, s, H - 0.12);
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(x * 0.66 - 0.06, y * 0.66 - 0.06, 0, x * 0.66 + 0.06, y * 0.66 + 0.06, H);
      b.use('rust').box(-s - 0.02, -s - 0.02, 1.25, s + 0.02, s + 0.02, 1.95);
      b.use('paintTeal', TAG_PAINT).box(-0.3, -s - 0.03, 0.5, s + 0.03, s + 0.03, 1.15);
      b.use('wood').box(-0.8, -0.8, H - 0.12, 0.8, 0.8, H);
      for (let k = 0; k < 8; k++) b.box(-0.2, 0.7, 0.18 + k * 0.3, 0.24, 0.76, 0.24 + k * 0.3);
      b.box(-0.26, 0.69, 0, -0.2, 0.78, H + 0.25).box(0.24, 0.69, 0, 0.3, 0.78, H + 0.25);
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(x * 0.75 - 0.03, y * 0.75 - 0.03, H, x * 0.75 + 0.03, y * 0.75 + 0.03, H + 0.62);
      b.box(-0.75, -0.77, H + 0.54, 0.75, -0.73, H + 0.62).box(-0.77, -0.75, H + 0.54, -0.73, 0.75, H + 0.62);
      b.use('metal').line([0.75, -0.75, H + 0.55], [0.75, 0.75, H + 0.55]);
      break;
    }
    case 'shelter': {
      // Half a concrete box, open toward the road, with a lamp burning inside.
      b.use('concrete').box(-1.2, -2.2, 0, 1.2, 2.2, 0.08);
      b.use('plaster', TAG_WALL).box(-1.2, -2.2, 0, -1.0, 2.2, 2.2).box(-1.2, -2.2, 0, 1.15, -2.0, 2.2).box(-1.2, 2.0, 0, 1.15, 2.2, 2.2);
      b.use('concrete').box(-1.35, -2.35, 2.2, 1.45, 2.35, 2.42);
      b.use('glow').box(-1.0, -2.0, 0.08, -0.96, 2.0, 2.2).box(-0.96, -2.0, 0.08, 1.1, 2.0, 0.1).box(-0.96, -2.0, 0.1, 1.0, -1.96, 2.2);
      b.use('wood').box(-0.95, -1.9, 0.1, -0.5, -0.3, 0.5).box(-0.95, 0.9, 1.1, -0.6, 1.9, 1.16).box(-0.95, 0.9, 1.6, -0.6, 1.9, 1.66);
      b.use('crate').box(-0.9, -1.7, 0.5, -0.45, -1.1, 0.9).box(-0.85, -0.95, 0.5, -0.45, -0.45, 0.82);
      for (let k = 0; k < 4; k++) b.use((['paintTeal', 'rust', 'paintCream', 'paintRed'] as const)[k]).box(-0.88, 1.0 + k * 0.22, k % 2 ? 1.16 : 1.66, -0.7, 1.14 + k * 0.22, k % 2 ? 1.42 : 1.9);
      b.use('metal').line([0.2, 0.2, 2.2], [0.2, 0.2, 1.85]);
      b.use('glow').box(0.1, 0.1, 1.6, 0.3, 0.3, 1.85);
      // A mast to find it by.
      b.use('metal').box(-0.9, 1.7, 2.42, -0.84, 1.76, 4.6);
      b.use('roll').tri([-0.84, 1.73, 4.5], [-0.84, 1.73, 4.05], [-0.1, 1.6, 4.2]);
      b.use('glow').box(-0.95, 1.65, 4.6, -0.79, 1.81, 4.76);
      break;
    }
    case 'tree':
      tree(b, r);
      break;
  }
}

function walls(level: LevelDef, base: Mesh, tall: Mesh): void {
  const t = WALL_THICKNESS / 2, S = 0.25;
  level.walls.forEach((w, wi) => {
    const r = rng(wi * 131 + 5);
    const skin: Material = w.skin === 'brick' ? 'brick' : 'plaster';
    const tag = w.skin === 'shop' ? TAG_SHOP : TAG_WALL;
    const put = (m: Mesh, a: number, b: number, z0: number, z1: number, mat: Material = skin, tg = tag, k = t) => {
      const q = new Builder(m, w.x, w.y, w.dir === 'y');
      q.use(mat, tg).box(a, -k, z0, b, k, z1);
      return q;
    };
    for (let i = 0; i < w.plan.length; i++) {
      const kind = w.plan[i];
      if (kind === '.') continue;
      const prev = w.plan[i - 1] ?? kind, next = w.plan[i + 1] ?? kind;
      const lowSide = (c: string) => c === '-' || c === '.';
      for (let s = 0; s < 4; s++) {
        let a = i + s * S, b = a + S;
        if (i === 0 && s === 0) a -= t;
        if (i === w.plan.length - 1 && s === 3) b += t;
        const j = noise(a * 1.3 + wi * 9, wi * 3.1, 3) * 0.6 + hash(Math.round(a * 4), wi, 4) * 0.4;
        // Broken edges step down toward openings and low stretches.
        const edge = (lowSide(prev) ? Math.max(0, 1 - s * 0.45) : 0) + (lowSide(next) ? Math.max(0, 1 - (3 - s) * 0.45) : 0);
        if (kind === '#' || kind === 'T') {
          const top = level.indoor ? WALL_HEIGHT['#'] : (kind === 'T' ? WALL_HEIGHT.T + 0.2 - j * 1.1 : WALL_HEIGHT['#'] + 0.12 - j * 0.38) - edge * (kind === 'T' ? 0.9 : 0.42);
          const q = put(tall, a, b, 0, top);
          if (r() < 0.16 && !level.indoor) rebar(q, a, 0, top, r, 2, 0.3);
        } else if (kind === '-') {
          put(base, a, b, 0, 0.98 + (j - 0.5) * 0.3);
          if (r() < 0.12) rebar(new Builder(base, w.x, w.y, w.dir === 'y'), a, 0, 1.0, r, 1, 0.1);
        } else {
          put(tall, a, b, 0, WALL_HEIGHT.sill);
          put(tall, a, b, WALL_HEIGHT.lintel, WALL_HEIGHT['#'] + (level.indoor ? 0 : 0.12 - j * 0.3));
        }
      }
      if (kind === 'w') {
        // Ledge, frame and what is left of the panes.
        put(tall, i, i + 1, WALL_HEIGHT.sill, WALL_HEIGHT.sill + 0.05, 'concrete', TAG_PLAIN, t + 0.05);
        const wood: Material = w.skin === 'shop' ? 'paintTeal' : 'wood';
        if (prev !== 'w') put(tall, i, i + 0.07, WALL_HEIGHT.sill, WALL_HEIGHT.lintel, wood, TAG_PLAIN, 0.1);
        put(tall, i + 0.95, i + 1.02, WALL_HEIGHT.sill, WALL_HEIGHT.lintel, wood, TAG_PLAIN, next === 'w' ? 0.06 : 0.1);
        if (level.indoor) continue;
        const g = new Builder(tall, w.x, w.y, w.dir === 'y').use('glass');
        const z0 = WALL_HEIGHT.sill + 0.05, z1 = WALL_HEIGHT.lintel;
        g.tri([i + 0.07, 0, z0], [i + 0.3 + r() * 0.4, 0, z0], [i + 0.07, 0, z0 + 0.2 + r() * 0.5]);
        if (r() < 0.7) g.tri([i + 0.95, 0, z1], [i + 0.95 - r() * 0.5, 0, z1], [i + 0.95, 0, z1 - 0.2 - r() * 0.4]);
      }
    }
    if (level.indoor) return;
    // Fallen masonry along the foot of broken stretches.
    const f = new Builder(base, w.x, w.y, w.dir === 'y');
    for (let i = 0; i < w.plan.length; i++) {
      const c = w.plan[i];
      const n = c === '-' ? 6 : c === '.' ? 3 : 1;
      for (let k = 0; k < n; k++) {
        const s = 0.05 + r() * 0.1, side = r() < 0.5 ? -1 : 1;
        f.use(r() < 0.6 ? 'brick' : 'concrete');
        f.chunk(i + r(), side * (t + 0.1 + r() * r() * 0.7), 0, s * 1.4, s, s, r() * 3, 0.2);
      }
    }
    // Torn awnings over the shop fronts.
    if (w.skin === 'shop') {
      for (const [a, n, m] of [[1.9, 2.2, 'sign'], [7.8, 2.3, 'paintTeal'], [18.9, 2.2, 'sign']] as [number, number, Material][]) {
        const q = new Builder(tall, w.x, w.y);
        for (let k = 0; k < n * 5; k++) {
          if (hash(k, wi, 21) < 0.14) continue;
          const x0 = a + k * 0.2, sag = noise(k * 0.5, a, 9) * 0.16;
          q.use(k % 2 ? 'white' : m);
          q.tri([x0, t, 2.12], [x0 + 0.2, t, 2.12], [x0 + 0.2, t + 0.72, 1.8 - sag]);
          q.tri([x0, t, 2.12], [x0 + 0.2, t + 0.72, 1.8 - sag], [x0, t + 0.72, 1.8 - sag]);
        }
        q.use('metal').line([a, t, 2.12], [a, t + 0.75, 1.78]).line([a + n, t, 2.12], [a + n, t + 0.75, 1.78]);
      }
    }
  });
}

/**
 * Turns the level data into geometry. `tall` holds whatever can cover the man, so the renderer
 * can also draw the room with it cut down.
 */
export function buildMeshes(level: LevelDef, base: Mesh, tall: Mesh): void {
  walls(level, base, tall);
  level.props.forEach((p, i) => prop(base, tall, p, i));

  if (level.indoor) return;

  // The way in: planks over the gap, and a pole with a pale rag on each side.
  const b = new Builder(base, 0, level.start.y);
  b.use('wood');
  const r = rng(77);
  for (let k = 0; k < 5; k++) b.box(-1.9 + r() * 0.5, -1.0 + k * 0.4, 0.0, 1.5 + r() * 0.5, -0.66 + k * 0.4, 0.07);
  for (const s of [-1, 1]) {
    const y = s * 1.45;
    b.use('wood').box(0.96, y - 0.045, 0, 1.05, y + 0.045, 1.9);
    b.use('roll');
    b.tri([1.0, y, 1.85], [1.0, y, 1.45], [1.75, y - 0.1, 1.55]).tri([1.0, y, 1.45], [1.55, y - 0.05, 1.3], [1.75, y - 0.1, 1.55]);
  }
}

/** Everything in the safehouse. `shine` is for light itself: panes and flames. */
export function furnish(m: Mesh, shine: Mesh): void {
  const b = new Builder(m), l = new Builder(shine), r = rng(51);
  // Morning behind the windows, with bars across them.
  l.use('glow').box(-0.5, 1.9, 0.9, -0.42, 6.2, 2.05);
  b.use('wood');
  for (const y of [2.5, 3.0, 3.5, 5.5]) b.box(-0.05, y - 0.025, 0.98, 0.03, y + 0.025, 1.95);
  for (const [y0, y1] of [[2, 4], [5, 6]]) b.box(-0.05, y0, 1.42, 0.03, y1, 1.47);
  // The door, left standing open into the room, and a mat.
  b.use('paintTeal', TAG_PAINT).hexa([[4.95, 0.2], [5.03, 0.2], [4.72, 1.05], [4.64, 1.05]], 0.02, 2.02);
  b.use('metal').box(4.72, 0.95, 1.0, 4.82, 1.0, 1.06);
  b.use('packDark').box(5.1, 0.3, 0, 5.9, 0.8, 0.03);
  l.use('none').box(4.98, -0.3, 0, 6.02, -0.24, 2.2);

  // Cot under the windows: frame, mattress, a blanket thrown half off, a pillow.
  b.use('metal');
  for (const [x, y] of [[0.36, 2.75], [1.36, 2.75], [0.36, 5.15], [1.36, 5.15]]) b.box(x - 0.04, y - 0.04, 0, x + 0.04, y + 0.04, 0.62);
  b.box(0.32, 2.75, 0.28, 1.4, 5.15, 0.34);
  b.use('white').box(0.34, 2.8, 0.34, 1.38, 5.1, 0.5);
  b.use('coat').box(0.33, 3.6, 0.36, 1.42, 5.12, 0.55).box(1.36, 4.35, 0.08, 1.44, 5.1, 0.5);
  b.use('roll').hexa([[0.42, 2.86], [1.28, 2.86], [1.28, 3.26], [0.42, 3.26]], 0.5, 0.64, [[0.5, 2.92], [1.2, 2.92], [1.2, 3.2], [0.5, 3.2]]);

  // Desk along the back wall: radio, lamp, mug, papers.
  b.use('wood').box(1.5, 0.28, 0.78, 3.5, 1.05, 0.86).box(1.56, 0.34, 0, 1.66, 1.0, 0.78).box(2.85, 0.34, 0.1, 3.42, 1.0, 0.78);
  b.use('metal').box(3.05, 1.0, 0.36, 3.22, 1.03, 0.4).box(3.05, 1.0, 0.62, 3.22, 1.03, 0.66);
  b.use('coat').box(2.8, 0.36, 0.86, 3.35, 0.68, 1.22);
  b.use('steel').box(2.86, 0.68, 0.94, 3.05, 0.7, 1.14).line([3.28, 0.45, 1.22], [3.44, 0.4, 1.85]);
  l.use('glow').box(3.12, 0.68, 1.06, 3.3, 0.7, 1.12);
  b.use('steel').box(2.3, 0.45, 0.86, 2.46, 0.61, 0.9).box(2.36, 0.51, 0.9, 2.4, 0.55, 1.2);
  b.use('sign').hexa([[2.2, 0.36], [2.56, 0.36], [2.56, 0.72], [2.2, 0.72]], 1.16, 1.34, [[2.3, 0.46], [2.46, 0.46], [2.46, 0.62], [2.3, 0.62]]);
  l.use('glow').box(2.24, 0.4, 1.12, 2.52, 0.73, 1.17);
  b.use('white').chunk(1.95, 0.68, 0.86, 0.17, 0.12, 0.012, 0.3, 0).chunk(1.8, 0.55, 0.875, 0.15, 0.11, 0.012, -0.2, 0);
  b.use('paintTeal').box(2.62, 0.82, 0.86, 2.71, 0.91, 0.97);
  // Stool.
  b.use('wood').drum(2.3, 1.55, 0.42, 0.2, 0.06, 'z');
  for (const [x, y] of [[-0.12, -0.12], [0.12, -0.12], [0.12, 0.12], [-0.12, 0.12]]) b.box(2.3 + x - 0.02, 1.55 + y - 0.02, 0, 2.3 + x + 0.02, 1.55 + y + 0.02, 0.42);
  // Maps pinned over the desk, with a thread between two places.
  b.use('white').box(1.6, 0.21, 1.42, 2.5, 0.23, 2.08);
  b.use('roll').box(2.6, 0.21, 1.5, 3.1, 0.23, 1.98);
  b.use('grass').box(1.7, 0.23, 1.5, 2.0, 0.235, 1.8).box(2.12, 0.23, 1.72, 2.36, 0.235, 1.98);
  b.use('sign').box(1.78, 0.235, 1.84, 1.84, 0.25, 1.9).box(2.28, 0.235, 1.54, 2.34, 0.25, 1.6).line([1.81, 0.25, 1.87], [2.31, 0.25, 1.57]);

  // Shelves by the door, and what he has brought back.
  b.use('metal').box(6.4, 0.24, 0, 6.46, 0.7, 2.0).box(8.2, 0.24, 0, 8.26, 0.7, 2.0);
  const goods: Material[] = ['crate', 'paintCream', 'paintTeal', 'rust', 'wood', 'white'];
  for (let k = 0; k < 4; k++) {
    const z = 0.12 + k * 0.6;
    b.use('wood').box(6.4, 0.24, z, 8.26, 0.7, z + 0.05);
    if (k === 3) continue;
    for (let q = 0; q < 6; q++) {
      if (r() < 0.25) continue;
      const x = 6.52 + q * 0.28;
      b.use(goods[Math.floor(r() * goods.length)]).box(x, 0.32, z + 0.05, x + 0.16 + r() * 0.08, 0.56 + r() * 0.1, z + 0.2 + r() * 0.24);
    }
  }
  b.use('crate').box(8.0, 1.3, 0, 8.7, 1.95, 0.52);
  b.use('crateBand').box(8.12, 1.28, 0, 8.2, 1.97, 0.54).box(8.5, 1.28, 0, 8.58, 1.97, 0.54);
  b.use('crate').chunk(8.35, 1.62, 0.54, 0.26, 0.24, 0.36, 0.35, 0);
  // A small stove, its flue going up and out.
  b.use('rust', TAG_PAINT).drum(8.2, 3.6, 0.16, 0.34, 0.6, 'z', 12);
  b.use('metal').drum(8.2, 3.6, 0.76, 0.37, 0.05, 'z', 12).drum(8.2, 3.6, 0.8, 0.075, 1.5, 'z', 8);
  for (const [x, y] of [[-0.2, -0.2], [0.2, -0.2], [0.2, 0.2], [-0.2, 0.2]]) b.box(8.2 + x - 0.03, 3.6 + y - 0.03, 0, 8.2 + x + 0.03, 3.6 + y + 0.03, 0.18);
  l.use('glow').box(8.08, 3.93, 0.32, 8.32, 3.96, 0.5);
  b.use('paintCream').drum(8.12, 3.62, 0.82, 0.13, 0.16, 'z', 10);
  // A plant that is doing its best.
  b.use('sign').drum(0.75, 6.2, 0, 0.18, 0.3, 'z', 10);
  for (let k = 0; k < 3; k++) weeds(m, 0.72 + k * 0.03, 6.2, r, 1.7);
}
