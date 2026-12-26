import { isoX, isoY, SUN, TX, TY, TZ } from './iso.ts';

/** A bag of triangles and one-pixel lines in world space. Vertices are flat [x, y, z] runs. */
export class Mesh {
  tris: number[] = [];
  /** Per triangle: material, tag, and the facing-away material (or -1 for the same). */
  triInfo: number[] = [];
  lines: number[] = [];
  lineInfo: number[] = [];
  /** Applied to everything added while set. */
  mat = 0;
  tag = 0;
  back = -1;
  /** Tag given to lines, so shading can tell thin things apart. */
  static readonly LINE = 7;

  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): void {
    this.tris.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    this.triInfo.push(this.mat, this.tag, this.back);
  }
  quad(a: number[], b: number[], c: number[], d: number[]): void {
    this.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.tri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
  }
  line(a: number[], b: number[]): void {
    this.lines.push(a[0], a[1], a[2], b[0], b[1], b[2]);
    this.lineInfo.push(this.mat, Mesh.LINE);
  }
  /** Eight corners, bottom ring then top ring, each going round in order. */
  hexa(p: number[][]): void {
    this.quad(p[4], p[5], p[6], p[7]);
    this.quad(p[0], p[1], p[5], p[4]);
    this.quad(p[1], p[2], p[6], p[5]);
    this.quad(p[2], p[3], p[7], p[6]);
    this.quad(p[3], p[0], p[4], p[7]);
    this.quad(p[3], p[2], p[1], p[0]);
  }
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    this.hexa([
      [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    ]);
  }
}

/** Per-pixel depth, height, material and normal of whatever is nearest the camera. */
export class GBuffer {
  readonly w: number;
  readonly h: number;
  /** World-pixel coordinate of the top-left corner. */
  readonly ox: number;
  readonly oy: number;
  depth: Float32Array;
  z: Float32Array;
  mat: Uint8Array;
  tag: Uint8Array;
  normal: Int8Array;

  constructor(ox: number, oy: number, w: number, h: number) {
    this.ox = ox; this.oy = oy; this.w = w; this.h = h;
    const n = w * h;
    this.depth = new Float32Array(n).fill(-1e9);
    this.z = new Float32Array(n);
    this.mat = new Uint8Array(n);
    this.tag = new Uint8Array(n);
    this.normal = new Int8Array(n * 3);
  }

  /** `scale` renders finer than one pixel, for supersampling sprites. */
  draw(m: Mesh, scale = 1): void {
    const { w, h } = this;
    const T = m.tris;
    for (let t = 0, i = 0; t < T.length; t += 9, i += 3) {
      const ax = isoX(T[t], T[t + 1]) * scale - this.ox, ay = isoY(T[t], T[t + 1], T[t + 2]) * scale - this.oy;
      const bx = isoX(T[t + 3], T[t + 4]) * scale - this.ox, by = isoY(T[t + 3], T[t + 4], T[t + 5]) * scale - this.oy;
      const cx = isoX(T[t + 6], T[t + 7]) * scale - this.ox, cy = isoY(T[t + 6], T[t + 7], T[t + 8]) * scale - this.oy;
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-6) continue;
      // Front faces wind the way hexa() lays them out.
      let nx = (T[t + 4] - T[t + 1]) * (T[t + 8] - T[t + 2]) - (T[t + 5] - T[t + 2]) * (T[t + 7] - T[t + 1]);
      let ny = (T[t + 5] - T[t + 2]) * (T[t + 6] - T[t]) - (T[t + 3] - T[t]) * (T[t + 8] - T[t + 2]);
      let nz = (T[t + 3] - T[t]) * (T[t + 7] - T[t + 1]) - (T[t + 4] - T[t + 1]) * (T[t + 6] - T[t]);
      const nl = Math.hypot(nx, ny, nz) || 1;
      let mat = m.triInfo[i];
      if (nx + ny + nz * 0.8 < 0) {
        nx = -nx; ny = -ny; nz = -nz;
        if (m.triInfo[i + 2] >= 0) mat = m.triInfo[i + 2];
      }
      const n0 = Math.round((nx / nl) * 127), n1 = Math.round((ny / nl) * 127), n2 = Math.round((nz / nl) * 127);
      const tag = m.triInfo[i + 1];
      const da = T[t] + T[t + 1], db = T[t + 3] + T[t + 4], dc = T[t + 6] + T[t + 7];
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), x1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
      const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), y1 = Math.min(h - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
      const inv = 1 / area;
      for (let y = y0; y <= y1; y++) {
        const py = y + 0.5;
        for (let x = x0; x <= x1; x++) {
          const px = x + 0.5;
          const u = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * inv;
          if (u < -1e-6) continue;
          const v = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * inv;
          if (v < -1e-6) continue;
          const q = 1 - u - v;
          if (q < -1e-6) continue;
          const d = u * da + v * db + q * dc;
          const k = y * w + x;
          if (d <= this.depth[k]) continue;
          this.depth[k] = d;
          this.z[k] = u * T[t + 2] + v * T[t + 5] + q * T[t + 8];
          this.mat[k] = mat;
          this.tag[k] = tag;
          this.normal[k * 3] = n0;
          this.normal[k * 3 + 1] = n1;
          this.normal[k * 3 + 2] = n2;
        }
      }
    }
    const L = m.lines;
    for (let t = 0, i = 0; t < L.length; t += 6, i += 2) {
      const ax = isoX(L[t], L[t + 1]) * scale - this.ox, ay = isoY(L[t], L[t + 1], L[t + 2]) * scale - this.oy;
      const bx = isoX(L[t + 3], L[t + 4]) * scale - this.ox, by = isoY(L[t + 3], L[t + 4], L[t + 5]) * scale - this.oy;
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))));
      const da = L[t] + L[t + 1], db = L[t + 3] + L[t + 4];
      for (let s = 0; s <= n; s++) {
        const f = s / n;
        const x = Math.floor(ax + (bx - ax) * f), y = Math.floor(ay + (by - ay) * f);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const k = y * w + x, d = da + (db - da) * f + 0.04;
        if (d <= this.depth[k]) continue;
        this.depth[k] = d;
        this.z[k] = L[t + 2] + (L[t + 5] - L[t + 2]) * f;
        this.mat[k] = m.lineInfo[i];
        this.tag[k] = m.lineInfo[i + 1];
        this.normal[k * 3] = -40;
        this.normal[k * 3 + 1] = 70;
        this.normal[k * 3 + 2] = 90;
      }
    }
  }

  /** World x and y of a pixel, recovered from its depth. */
  worldX(k: number): number {
    return (this.depth[k] + ((k % this.w) + 0.5 + this.ox) / TX) / 2;
  }
  worldY(k: number): number {
    return (this.depth[k] - ((k % this.w) + 0.5 + this.ox) / TX) / 2;
  }
}

/** Depth map as seen from the sun. Answers "does sunlight reach this point?" anywhere. */
export class SunMap {
  private static readonly RES = 26;
  // Axes across the light direction.
  private readonly ux: number;
  private readonly uy: number;
  private readonly vx: number;
  private readonly vy: number;
  private readonly vz: number;
  private readonly w: number;
  private readonly h: number;
  private readonly ou: number;
  private readonly ov: number;
  private readonly map: Float32Array;

  constructor(width: number, height: number, top: number) {
    const l = Math.hypot(SUN.x, SUN.y);
    this.ux = -SUN.y / l; this.uy = SUN.x / l;
    // v = sun x u
    this.vx = -SUN.z * this.uy; this.vy = SUN.z * this.ux; this.vz = SUN.x * this.uy - SUN.y * this.ux;
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const x of [0, width]) for (const y of [0, height]) for (const z of [-1, top]) {
      const u = x * this.ux + y * this.uy, v = x * this.vx + y * this.vy + z * this.vz;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    this.ou = u0; this.ov = v0;
    this.w = Math.ceil((u1 - u0) * SunMap.RES) + 1;
    this.h = Math.ceil((v1 - v0) * SunMap.RES) + 1;
    this.map = new Float32Array(this.w * this.h).fill(-1e9);
  }

  add(m: Mesh): void {
    const R = SunMap.RES, T = m.tris, { w, h, map } = this;
    const P = (x: number, y: number, z: number): [number, number, number] => [
      (x * this.ux + y * this.uy - this.ou) * R,
      (x * this.vx + y * this.vy + z * this.vz - this.ov) * R,
      x * SUN.x + y * SUN.y + z * SUN.z,
    ];
    for (let t = 0; t < T.length; t += 9) {
      const [ax, ay, ad] = P(T[t], T[t + 1], T[t + 2]);
      const [bx, by, bd] = P(T[t + 3], T[t + 4], T[t + 5]);
      const [cx, cy, cd] = P(T[t + 6], T[t + 7], T[t + 8]);
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-6) continue;
      const inv = 1 / area;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const u = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * inv;
        const v = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * inv;
        const q = 1 - u - v;
        if (u < -1e-6 || v < -1e-6 || q < -1e-6) continue;
        const d = u * ad + v * bd + q * cd, k = y * w + x;
        if (d > map[k]) map[k] = d;
      }
    }
  }

  lit(x: number, y: number, z: number, bias = 0.09): boolean {
    const u = Math.floor((x * this.ux + y * this.uy - this.ou) * SunMap.RES);
    const v = Math.floor((x * this.vx + y * this.vy + z * this.vz - this.ov) * SunMap.RES);
    if (u < 0 || v < 0 || u >= this.w || v >= this.h) return true;
    return this.map[v * this.w + u] <= x * SUN.x + y * SUN.y + z * SUN.z + bias;
  }
}

export { TX, TY, TZ };
