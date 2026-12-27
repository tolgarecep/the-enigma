import { TUNING } from '../config.ts';
import type { LevelDef } from '../level.ts';
import { edgeDistance, levelDepth, rainAt, sandHeight, type Solid } from '../sim/world.ts';
import { bayer, hash, isoX, noise, rng, SUN, TX, TY } from './iso.ts';
import { MAT, RAMP_TABLE } from './palette.ts';
import { GLYPHS } from './font.ts';
import { buildMeshes, furnish, TAG_PLAIN, TAG_CLIFF, TAG_GROUND, TAG_PAINT, TAG_SHOP, TAG_WALL, weeds } from './props.ts';
import { GBuffer, Mesh, SunMap } from './raster.ts';

/** The whole room drawn once, with everything the renderer needs to put people into it. */
export interface WorldLayer {
  /** Palette index as lit, 255 where the sky shows through. */
  color: Uint8Array;
  /** The same pixel with the sun blocked, for shadows of moving things. */
  shaded: Uint8Array;
  depth: Float32Array;
  z: Float32Array;
  /** 1 where the pixel is walkable ground, which view cones may paint. */
  floor: Uint8Array;
}

export interface WorldArt {
  ox: number; oy: number; w: number; h: number;
  full: WorldLayer;
  /** The room with tall things cut down, shown through a window around the man. */
  cut: WorldLayer;
  sun: SunMap;
}

/** Height that tall things are cut to in the second layer. */
const CUT = 0.5;
const CLIFF = 5.2;

/** Is there ground here? The rim of the block is eaten away. */
function groundAt(level: LevelDef, x: number, y: number): boolean {
  const e = edgeDistance(level, x, y);
  if (e > 0.85) return true;
  const n = noise(x * 0.9, y * 0.9, 11) * 0.6 + noise(x * 3, y * 3, 12) * 0.4;
  return e > n * 1.05 - 0.2;
}

/** A plain floor with a boarded edge. */
function flooring(level: LevelDef, m: Mesh): void {
  const { width: W, height: H } = level;
  m.mat = MAT.wood;
  m.tag = TAG_GROUND;
  m.quad([0, 0, 0], [W, 0, 0], [W, H, 0], [0, H, 0]);
  m.tag = TAG_PLAIN;
  m.box(-0.2, -0.2, -0.3, W + 0.06, H + 0.06, -0.02);
}

/** Boards, a worn rug, and lamplight from the desk. */
function indoorSurface(x: number, y: number): void {
  const px = Math.floor(x * 16), py = Math.floor(y * 16), fine = noise(x * 2.4, y * 2.4, 63) - 0.5;
  const plank = Math.floor(y * 2.9), along = x + hash(plank, 1, 121) * 4;
  out.mat = MAT.wood;
  out.add = 0.1 + (hash(plank, Math.floor(along / 2.6), 122) - 0.5) * 0.8 + (noise(x * 2, y * 14, 123) - 0.5) * 0.7 - ((y * 2.9) % 1 < 0.13 || along % 2.6 < 0.06 ? 0.9 : 0);
  const u = (x - 4.6) / 1.9, v = (y - 4.5) / 1.35, fray = (hash(Math.floor(y * 16), 3, 124) - 0.5) * 0.05;
  if (Math.abs(u) < 1 + fray && Math.abs(v) < 1) {
    const rim = Math.max(Math.abs(u), Math.abs(v)), diamond = (Math.abs(((x * 1.6 + 9) % 1) - 0.5) + Math.abs(((y * 1.6 + 9) % 1) - 0.5)) < 0.3;
    out.mat = rim > 0.93 ? MAT.white : rim > 0.8 ? MAT.coat : diamond ? MAT.pack : MAT.sign;
    out.add = -0.3 + fine * 0.9 + ((px + py) & 1 ? 0.15 : 0) - (noise(x * 1.7, y * 1.7, 125) > 0.66 ? 0.6 : 0);
    return;
  }
  const d = Math.hypot(x - 2.4, y - 1.0);
  if (1.1 - d / 1.9 > bayer(px, py)) { out.mat = MAT.lamplit; out.add = 1.9 - d * 0.9 + fine * 0.6 - ((y * 2.9) % 1 < 0.13 ? 0.7 : 0); }
}

function ground(level: LevelDef, m: Mesh): void {
  const S = 0.25;
  const nx = level.width / S, ny = levelDepth(level) / S;
  const has = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < ny && groundAt(level, (i + 0.5) * S, (j + 0.5) * S);
  const drop = (a: number, s: number) => -CLIFF + noise(a * 0.7, s, 31) * 1.6 + noise(a * 3, s, 32) * 0.5;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!has(i, j)) continue;
    const x = i * S, y = j * S;
    m.mat = MAT.asphalt;
    m.tag = TAG_GROUND;
    const z = (a: number, b: number) => sandHeight(level, a, b);
    m.quad([x, y, z(x, y)], [x + S, y, z(x + S, y)], [x + S, y + S, z(x + S, y + S)], [x, y + S, z(x, y + S)]);
    m.mat = MAT.soil;
    m.tag = TAG_CLIFF;
    if (!has(i + 1, j)) { const d = drop(y, 1); m.quad([x + S, y, d], [x + S, y + S, d], [x + S, y + S, z(x + S, y + S)], [x + S, y, z(x + S, y)]); }
    if (!has(i, j + 1)) { const d = drop(x, 2); m.quad([x, y + S, d], [x + S, y + S, d], [x + S, y + S, 0], [x, y + S, 0]); }
  }
  // Ends of drains along the road's broken side.
  const q = rng(405);
  for (let k = 0; k < 40; k++) {
    const y = level.height + 1 + q() * (level.road.y1 - level.height - 2), z = -0.5 - q() * 2.6, e = level.road.x1 - 1;
    const len = 0.2 + q() * 0.7, w = q() < 0.3 ? 0.13 : 0.03;
    m.tag = 3;
    m.mat = w > 0.1 ? MAT.concrete : MAT.rust;
    m.box(e, y, z, e + 0.7 + len, y + w * 2, z + w * 2);
  }
  // Pipes, beams and rebar torn off at the edge.
  const r = rng(404);
  for (let k = 0; k < 46; k++) {
    const z = -0.5 - r() * 2.6, onY = k % 2 === 0;
    const a = 1 + r() * ((onY ? level.width : level.height) - 2);
    const len = 0.2 + r() * 0.7, w = r() < 0.3 ? 0.13 : 0.03;
    m.tag = 3;
    m.mat = w > 0.1 ? MAT.concrete : MAT.rust;
    const e = (onY ? level.height : level.width) - 1;
    if (onY) m.box(a, e, z, a + w * 2, e + 0.7 + len, z + w * 2);
    else m.box(e, a, z, e + 0.7 + len, a + w * 2, z + w * 2);
  }
}

function litter(level: LevelDef, solids: Solid[], m: Mesh): void {
  const r = rng(909);
  const free = (x: number, y: number) => groundAt(level, x, y) &&
    solids.every((s) => x < s.x0 - 0.05 || x > s.x1 + 0.05 || y < s.y0 - 0.05 || y > s.y1 + 0.05);
  for (let k = 0; k < 1100; k++) {
    const x = 0.3 + r() * (level.width - 0.6), y = 0.3 + r() * (level.height - 0.6);
    const inside = x > 8 && x < 34 && y > 3 && y < 23;
    // Growth gathers in patches and at the foot of walls.
    const wall = solids.some((s) => x > s.x0 - 0.4 && x < s.x1 + 0.4 && y > s.y0 - 0.4 && y < s.y1 + 0.4);
    const patch = noise(x * 0.35, y * 0.35, 51);
    if (!free(x, y)) continue;
    if (r() < (inside ? 0.03 : 0.07) + (wall ? 0.38 : 0) + (patch > 0.62 ? 0.6 : 0)) {
      weeds(m, x, y, r, (inside ? 0.7 : 1) * (0.7 + patch * 0.6));
    } else if (r() < 0.3) {
      m.tag = 3;
      m.mat = [MAT.concrete, MAT.brick, MAT.wood, MAT.white][Math.floor(r() * 4)];
      const s = 0.04 + r() * 0.07;
      m.box(x, y, 0, x + s * 1.6, y + s, s * (m.mat === MAT.white ? 0.2 : 1));
    }
  }
}

/** Stones and dead growth along the road, thickest on the verges and thin on the sand. */
function roadside(level: LevelDef, solids: Solid[], m: Mesh): void {
  const r = rng(910), { road } = level;
  for (let k = 0; k < 1500; k++) {
    const x = road.x0 + 0.3 + r() * (road.x1 - road.x0 - 0.6), y = level.height + r() * (road.y1 - level.height - 0.4);
    const verge = Math.abs(x - 5.6) > 3.2, z = sandHeight(level, x, y);
    if (!groundAt(level, x, y) || z > 0.05 || solids.some((s) => x > s.x0 - 0.05 && x < s.x1 + 0.05 && y > s.y0 - 0.05 && y < s.y1 + 0.05)) continue;
    const patch = noise(x * 0.35, y * 0.35, 51);
    if (r() < (verge ? 0.3 : 0.03) + (patch > 0.66 ? 0.3 : 0)) weeds(m, x, y, r, 0.7 + patch * 0.6);
    else if (r() < 0.3) {
      m.tag = 3;
      m.mat = [MAT.concrete, MAT.soil, MAT.wood][Math.floor(r() * 3)];
      const s = 0.04 + r() * 0.08;
      m.box(x, y, 0, x + s * 1.6, y + s, s);
    }
  }
}

function signs(level: LevelDef, m: Mesh): void {
  for (const s of level.signs) {
    const px = 1 / TX, pz = 1 / 20;
    const len = s.text.length * 6 + 3, y = s.y + 0.21;
    m.tag = 3;
    m.mat = MAT.paintTeal;
    m.box(s.x, y, s.z + 0.32, s.x + len * px, y + 0.07, s.z + 0.32 + 11 * pz);
    m.mat = MAT.crateMark;
    [...s.text].forEach((ch, i) => {
      // One letter hangs loose.
      const slip = i === s.text.length - 1 ? 1 : 0;
      GLYPHS[ch].forEach((row, j) => [...row].forEach((c, k) => {
        if (c !== '#') return;
        const x = s.x + (2 + i * 6 + k) * px, z = s.z + 0.32 + (8 - j - slip) * pz;
        m.box(x, y + 0.07, z, x + px, y + 0.09, z + pz);
      }));
    });
  }
}

/** Thin wandering cracks. */
const crack = (x: number, y: number, s: number, w: number) => Math.abs(noise(x, y, s) * 0.7 + noise(x * 2.7, y * 2.7, s + 1) * 0.3 - 0.5) < w;

/** Surface detail: may change the material, returns an offset in ramp steps. */
const out = { mat: 0, add: 0 };

/** The road: broken asphalt between dirt verges, standing water, and sand blown over all of it. */
function roadSurface(level: LevelDef, x: number, y: number, z: number): void {
  const px = Math.floor(x * 16), py = Math.floor(y * 16);
  const speck = hash(px, py, 61), blot = noise(x * 0.55, y * 0.55, 62) - 0.5, fine = noise(x * 2.4, y * 2.4, 63) - 0.5;
  const shelter = level.props.find((p) => p.kind === 'shelter');
  if (shelter) {
    // Lamplight spilling out of the open side.
    const dx = x - shelter.x - 0.9, dy = (y - shelter.y) * 0.9, d = Math.hypot(dx, dy);
    if (dx > 0 && Math.min(1.15 - d / 6, 1.4 + dx * 0.55 - Math.abs(dy) * 0.6) > bayer(px, py)) { out.mat = MAT.lamplit; out.add = 2.6 - d * 0.55 + fine; return; }
  }
  // Drifts reach past the dunes themselves and thin out into streaks.
  let near = -1;
  for (const d of level.road.dunes) near = Math.max(near, 1 - Math.hypot((x - d.x) / (d.rx + 1.6), (y - d.y) / (d.ry + 2)));
  if (z > 0.06 || (near > 0 && noise(x * 1.1, y * 3.2, 101) * 0.75 + near * 1.1 > 0.6)) {
    out.mat = MAT.sand;
    const ripple = Math.sin((y + x * 0.35 + noise(x * 0.8, y * 0.8, 102) * 1.6) * 11);
    out.add = (z > 0.06 ? 0.3 : -0.5) + ripple * 0.42 + fine * 0.4 + (speck > 0.97 ? 0.5 : 0);
    return;
  }
  const side = Math.abs(x - 5.6) + (noise(y * 0.8, x > 5.6 ? 1 : 2, 103) - 0.5) * 1.1 + (noise(y * 3, x, 104) - 0.5) * 0.4;
  const wet = rainAt(level, y), pool = noise(x * 0.75, y * 0.5, 105) * 0.75 + noise(x * 2.2, y * 1.8, 106) * 0.25;
  if (wet > 0.2 && pool > 0.79 - wet * 0.14) {
    // A pale rim, and the sky lying in the middle.
    out.mat = MAT.puddle;
    out.add = pool < 0.665 ? -0.8 : 0.3 + (noise(x * 1.2, y * 5, 107) > 0.62 ? 1 : 0);
    return;
  }
  if (side > 3.5) {
    out.mat = MAT.soil;
    out.add = 0.4 + blot + fine * 0.8 + (speck > 0.96 ? 1 : 0);
    if (noise(x * 0.5, y * 0.5, 108) > 0.52 && fine > -0.15) { out.mat = MAT.grass; out.add = -0.5 + fine; }
    return;
  }
  out.mat = MAT.asphalt;
  out.add = blot * 1.5 + fine * 0.7 + (speck > 0.97 ? 0.9 : speck < 0.03 ? -0.8 : 0) + (side > 3.3 ? -0.8 : 0);
  const worn = noise(x * 2, y * 2, 64) + hash(px, py, 65) * 0.3;
  const centre = Math.abs(x - 5.6) < 0.09 && y % 2.8 < 1.5, border = Math.abs(Math.abs(x - 5.6) - 2.9) < 0.06;
  if ((centre && worn < 0.85) || (border && worn < 0.6)) { out.mat = MAT.pavement; out.add = 1.2; }
  if (crack(x * 0.8, y * 0.8, 66, 0.014)) out.add -= 1.3;
}

function surface(level: LevelDef, mat: number, tag: number, x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
  out.mat = mat;
  out.add = 0;
  const seed = tag;
  if (tag === TAG_GROUND && level.indoor) return indoorSurface(x, y);
  if (tag === TAG_GROUND && y > level.height) return roadSurface(level, x, y, z);
  if (tag === TAG_GROUND) {
    let kind = 'asphalt', fl = null;
    for (const f of level.floors) if (x >= f.x0 && x < f.x1 && y >= f.y0 && y < f.y1) { kind = f.mat; fl = f; }
    const px = Math.floor(x * 16), py = Math.floor(y * 16);
    const speck = hash(px, py, 61);
    const blot = noise(x * 0.55, y * 0.55, 62) - 0.5, fine = noise(x * 2.4, y * 2.4, 63) - 0.5;
    if (kind === 'asphalt') {
      out.mat = MAT.asphalt;
      out.add = blot * 1.5 + fine * 0.7 + (speck > 0.97 ? 0.9 : speck < 0.03 ? -0.8 : 0);
      // Worn centre lines on both streets.
      const worn = noise(x * 2, y * 2, 64) + hash(px, py, 65) * 0.3;
      const dashX = y > 25.92 && y < 26.08 && x > 5 && x % 2.4 < 1.3, dashY = x > 2.45 && x < 2.61 && y < 22 && y % 2.4 < 1.3;
      const stop = x > 5.1 && x < 5.4 && y > 25.2 && y < 28.9;
      if ((dashX || dashY || stop) && worn < 0.72) { out.mat = MAT.pavement; out.add = 1.2; }
      if (crack(x * 0.8, y * 0.8, 66, 0.012)) out.add -= 1.3;
      const patch = noise(x * 0.4, y * 0.4, 51);
      if (patch > 0.7 && noise(x * 3, y * 3, 67) > 0.55) { out.mat = MAT.grass; out.add = -0.6 + fine; }
    } else if (kind === 'pavement') {
      out.mat = MAT.pavement;
      const gx = px & 15, gy = py & 15;
      const slab = hash(px >> 4, py >> 4, 68);
      out.add = (slab - 0.5) * 0.7 + fine * 0.5 + blot * 0.5 - (gx === 0 || gy === 0 ? 0.9 : 0);
      const e = Math.min(x - fl!.x0, y - fl!.y0, fl!.x1 - x, fl!.y1 - y);
      if (e < 0.14) out.add += 0.9;
      else if (slab > 0.9 && noise(x * 4, y * 4, 69) > 0.4) { out.mat = MAT.soil; out.add = fine; }
      if (crack(x * 0.9, y * 0.9, 70, 0.01)) out.add -= 1;
    } else if (kind === 'concrete') {
      out.mat = MAT.concrete;
      out.add = -0.55 + blot * 1.1 + fine * 0.6 + (speck > 0.985 ? 0.8 : speck < 0.02 ? -0.7 : 0);
      if (px % 64 === 0 || py % 64 === 0) out.add -= 0.7;
      if (crack(x * 0.6, y * 0.6, 71, 0.011)) out.add -= 1.2;
      // Rags of the old floor covering still hold on in places.
      const rag = noise(x * 0.5, y * 0.5, 72);
      if (rag > 0.66) {
        const chk = ((px >> 3) + (py >> 3)) & 1;
        if (hash(px >> 3, py >> 3, 73) < (rag - 0.6) * 5) { out.mat = chk ? MAT.tile : MAT.tileDark; out.add = fine * 0.5; }
      }
    } else {
      const cx = px >> 3, cy = py >> 3, lost = hash(cx, cy, 74) < 0.1 + Math.max(0, blot) * 0.9;
      if (lost) { out.mat = MAT.concrete; out.add = -0.9 + fine; } else {
        out.mat = (cx + cy) & 1 ? MAT.tile : MAT.tileDark;
        out.add = (hash(cx, cy, 75) - 0.5) * 0.7 - ((px & 7) === 0 || (py & 7) === 0 ? 0.4 : 0);
      }
    }
    return;
  }
  const alongX = Math.abs(ny) > Math.abs(nx);
  const a = Math.floor((alongX ? x : y) * 16 + 1e-3), b = Math.floor(z * 20 + 1e-3);
  if (tag === TAG_CLIFF) {
    // Road crust, then hardcore, then packed earth with old foundations in it.
    const u = alongX ? x : y + 50;
    const fine = noise(u * 3, z * 4, 81) - 0.5;
    if (z > -0.22) { out.mat = MAT.asphalt; out.add = fine; } else if (z > -0.5) { out.mat = MAT.pavement; out.add = fine * 2 - 0.4; } else {
      out.add = fine * 2 + (noise(u * 0.8, z * 1.4, 82) - 0.5) * 1.2;
      if (noise(u * 0.5, 4, 83) > 0.55 && z > -2.6 - noise(u, 1, 84)) {
        out.mat = MAT.brick;
        out.add = brick(a, b, 85) - 0.6;
      }
    }
    // Sinks into the dusk below.
    out.add -= Math.max(0, -z - 1) * 0.55;
    return;
  }
  if (tag === Mesh.LINE) {
    // Stalks, twigs and wire: pale only at the tips.
    out.add = mat === MAT.grass ? -1.7 + Math.min(1.2, z * 2.4) : -1.3;
    return;
  }
  const dirt = z < 0.12 ? -0.7 : z < 0.3 ? -0.3 : 0;
  if (nz > 0.7) {
    out.add = (hash(Math.floor(x * 16), Math.floor(y * 16), 86) - 0.5) * (mat === MAT.wood ? 0.3 : 0.6);
    if (tag === TAG_WALL || tag === TAG_SHOP) out.mat = hash(Math.floor(x * 6), Math.floor(y * 6), 87) < 0.4 ? MAT.brick : MAT.concrete;
    if (tag !== TAG_PAINT) return;
  }
  if (tag === TAG_WALL || tag === TAG_SHOP) {
    const u = alongX ? x : y + 70;
    if (mat === MAT.brick) { out.add = brick(a, b, seed) + dirt; return; }
    const n = noise(u * 1.1, z * 1.3, 88) * 0.65 + noise(u * 4, z * 4, 89) * 0.35;
    const bare = 0.56 - (z > 1.8 ? 0.06 : 0) - (z < 0.35 ? 0.05 : 0);
    if (n > bare) {
      out.mat = MAT.brick;
      out.add = brick(a, b, seed) + dirt - (n < bare + 0.025 ? 1.2 : 0);
      return;
    }
    out.add = (noise(u * 2, z * 0.6, 90) - 0.5) * 1.1 + dirt;
    // Rain streaks.
    if (hash(a, 3, 91) < 0.1 && z > 0.8 + hash(a, 5, 92) * 1.4) out.add -= 0.7;
    if (crack(u * 0.9, z * 0.9, 93, 0.012)) out.add -= 1.1;
    if (tag === TAG_SHOP) {
      if (z < 0.86) { out.mat = MAT.paintTeal; out.add += (a % 12 === 0 ? -0.8 : 0) + 0.2; }
    } else if (z < 0.62 && z > 0.55) out.add -= 0.8;
    else if (z <= 0.55) out.add -= 0.35;
    return;
  }
  const h = hash(a, b, 94);
  if (tag === TAG_PAINT) {
    const n = noise(x * 1.7 + z, y * 1.7 + z * 2, 95) * 0.6 + noise(x * 6 + z * 3, y * 6 + z * 5, 96) * 0.4;
    if (n > 0.56) { out.mat = MAT.rust; out.add = (h - 0.5) * 1.1; } else out.add = (h > 0.95 ? 0.6 : 0) + (n > 0.52 ? -0.6 : 0);
    out.add += dirt;
    return;
  }
  if (mat === MAT.wood) out.add = (a % 5 === 0 ? -0.8 : 0) + (h - 0.5) * 0.5;
  else if (mat === MAT.concrete || mat === MAT.soil) out.add = (h - 0.5) * 0.8 + (noise(a / 9, b / 9, 97) - 0.5) + dirt;
  else if (mat === MAT.glass) out.add = ((a + b * 2) % 23 < 3 ? 1 : 0) - 0.6;
}

function brick(a: number, b: number, seed: number): number {
  const row = Math.floor(b / 4), col = Math.floor((a + (row & 1) * 4) / 8);
  const joint = (((b % 4) + 4) % 4 === 0) || ((((a + (row & 1) * 4) % 8) + 8) % 8 === 0);
  return joint ? -0.75 : (hash(col, row, seed) - 0.5) * 1.1 + 0.15;
}

export function* buildWorldArt(level: LevelDef, solids: Solid[]): Generator<void, WorldArt> {
  const base = new Mesh(), tall = new Mesh();
  /** Seen but not in the sun's way, and in its way but not seen. */
  const shine = new Mesh(), hidden = new Mesh();
  if (level.indoor) {
    const { width: W, height: H } = level;
    flooring(level, base);
    buildMeshes(level, base, tall);
    furnish(base, shine);
    hidden.box(-0.4, -0.4, 2.33, W + 0.4, H + 0.4, 2.5);
    hidden.box(-0.4, H, 0, W + 0.4, H + 0.2, 2.5);
  } else {
    ground(level, base);
    buildMeshes(level, base, tall);
    signs(level, tall);
    litter(level, solids, base);
    roadside(level, solids, base);
  }
  yield;

  const deep = levelDepth(level);
  const sun = new SunMap(level.width, deep, 5);
  sun.add(base);
  sun.add(tall);
  sun.add(hidden);
  yield;

  // Darkening where the floor meets walls and props.
  const AO = 8, aw = level.width * AO, ah = deep * AO, ao = new Float32Array(aw * ah);
  for (const s of solids) {
    if (s.z0 > 0) continue;
    const R = 0.4;
    for (let j = Math.max(0, Math.floor((s.y0 - R) * AO)); j < Math.min(ah, (s.y1 + R) * AO); j++) {
      for (let i = Math.max(0, Math.floor((s.x0 - R) * AO)); i < Math.min(aw, (s.x1 + R) * AO); i++) {
        const x = (i + 0.5) / AO, y = (j + 0.5) / AO;
        const d = Math.hypot(x - Math.max(s.x0, Math.min(x, s.x1)), y - Math.max(s.y0, Math.min(y, s.y1)));
        ao[j * aw + i] = Math.max(ao[j * aw + i], 1 - d / R);
      }
    }
  }

  const ox = isoX(0, deep) - 40, oy = -110;
  const w = (level.width + deep) * TX + 80, h = Math.max(level.width + level.height, level.road.x1 + deep) * TY + 110 + 120;

  /** `like` is a finished layer to copy wherever the two show the same thing. */
  const shade = (g: GBuffer, like?: { g: GBuffer; depth: Float32Array; L: WorldLayer }): WorldLayer => {
    const n = g.w * g.h;
    const L: WorldLayer = {
      color: new Uint8Array(n).fill(255), shaded: new Uint8Array(n).fill(255),
      depth: g.depth, z: g.z, floor: new Uint8Array(n),
    };
    for (let k = 0; k < n; k++) {
      if (g.depth[k] < -1e8) continue;
      if (like && g.depth[k] === like.depth[k] && g.z[k] === like.g.z[k] && g.tag[k] === like.g.tag[k] && g.mat[k] === like.g.mat[k]) {
        g.depth[k] = like.L.depth[k];
        L.color[k] = like.L.color[k];
        L.shaded[k] = like.L.shaded[k];
        L.floor[k] = like.L.floor[k];
        continue;
      }
      const px = k % g.w, py = (k / g.w) | 0;
      const z = g.z[k], tag = g.tag[k];
      const thr = bayer(px, py);
      if (z < -CLIFF * 0.42 && (-z - CLIFF * 0.42) / (CLIFF * 0.42) > thr) { g.depth[k] = -1e9; continue; }
      const x = g.worldX(k), y = g.worldY(k);
      const nx = g.normal[k * 3] / 127, ny = g.normal[k * 3 + 1] / 127, nz = g.normal[k * 3 + 2] / 127;
      surface(level, g.mat[k], tag, x, y, z, nx, ny, nz);
      let v = 1.4 + 0.75 * Math.max(0, nz) + 0.5 * Math.max(0, ny) + out.add;
      if (tag === TAG_GROUND) {
        v -= ao[Math.min(ah - 1, Math.max(0, (y * AO) | 0)) * aw + Math.min(aw - 1, Math.max(0, (x * AO) | 0))] * 0.8;
        L.floor[k] = 1;
      }
      const facing = nx * SUN.x + ny * SUN.y + nz * SUN.z;
      const on = out.mat !== MAT.lamplit && facing > 0.05 && sun.lit(x + nx * 0.05, y + ny * 0.05, z + nz * 0.05);
      const dith = (thr - 0.5) * 0.5;
      const dark = Math.max(0, Math.min(6, Math.floor(v + dith)));
      const lit = on ? Math.max(dark, Math.min(6, Math.floor(v + dith + 4.9 * facing))) : dark;
      L.color[k] = RAMP_TABLE[out.mat * 8 + lit];
      L.shaded[k] = RAMP_TABLE[out.mat * 8 + dark];
    }
    return L;
  };

  const g1 = new GBuffer(ox, oy, w, h);
  g1.draw(base);
  g1.draw(tall);
  g1.draw(shine);
  yield;
  const drawn = g1.depth.slice();
  const full = shade(g1);
  yield;
  const low = new Mesh();
  // Cut-down copy: everything above the cut collapses onto it.
  for (let t = 0; t < tall.tris.length; t += 9) {
    const T = tall.tris;
    if (Math.min(T[t + 2], T[t + 5], T[t + 8]) >= CUT) continue;
    for (let i = 0; i < 9; i++) low.tris.push(i % 3 === 2 ? Math.min(CUT, T[t + i]) : T[t + i]);
    low.triInfo.push(tall.triInfo[t / 3], tall.triInfo[t / 3 + 1], -1);
  }
  low.mat = MAT.asphalt;
  low.tag = 3;
  for (const s of solids) if (s.z0 === 0 && s.z1 > 1.7 && s.z1 !== TUNING.scout.towerHeight) low.box(s.x0, s.y0, CUT - 0.02, s.x1, s.y1, CUT + 0.02);
  // Nothing hides him indoors.
  if (level.indoor) return { ox, oy, w, h, full, cut: full, sun };
  const g2 = new GBuffer(ox, oy, w, h);
  g2.draw(base);
  g2.draw(low);
  yield;
  const cut = shade(g2, { g: g1, depth: drawn, L: full });
  return { ox, oy, w, h, full, cut, sun };
}

