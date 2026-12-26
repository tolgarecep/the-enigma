/**
 * 2:1 isometric projection. The simulation never uses this: only drawing does.
 *   sx = (x - y) * 16      sy = (x + y) * 8 - z * 20
 * Along any one screen pixel's view ray, x + y grows toward the camera, so x + y is the depth.
 */
export const TX = 16;
export const TY = 8;
export const TZ = 20;

/** Unit vector pointing at the sun: low, on the left of the screen and slightly behind the scene. */
export const SUN = (() => {
  const x = -0.8, y = 0.52, z = 0.47;
  const l = Math.hypot(x, y, z);
  return { x: x / l, y: y / l, z: z / l };
})();

export const isoX = (x: number, y: number) => (x - y) * TX;
export const isoY = (x: number, y: number, z = 0) => (x + y) * TY - z * TZ;

/** Rounds with a nudge, so a coordinate resting on a half pixel cannot flicker between two. */
export const snap = (v: number) => Math.floor(v + 0.5 + 1 / 64);

/** Cheap repeatable hash noise in [0, 1). */
export function hash(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2147483647 ^ 0x5bd1e995);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1). */
export function noise(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  let u = x - xi, v = y - yi;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  const a = hash(xi, yi, seed), b = hash(xi + 1, yi, seed), c = hash(xi, yi + 1, seed), d = hash(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** 4x4 ordered dither threshold in [0, 1). */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const bayer = (x: number, y: number) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

/** Small seeded generator for placing details. */
export function rng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
