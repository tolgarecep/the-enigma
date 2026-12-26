import { TUNING } from '../config.ts';
import type { Solid } from './world.ts';

const DEG = Math.PI / 180;

/** Smallest signed difference b - a in radians. */
export function angleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Entry and exit of the 2D line a + t*d through a solid's footprint, or null if it misses. */
function span(ax: number, ay: number, dx: number, dy: number, s: Solid): [number, number] | null {
  let t0 = -Infinity, t1 = Infinity;
  if (Math.abs(dx) < 1e-9) {
    if (ax < s.x0 || ax > s.x1) return null;
  } else {
    const a = (s.x0 - ax) / dx, b = (s.x1 - ax) / dx;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (Math.abs(dy) < 1e-9) {
    if (ay < s.y0 || ay > s.y1) return null;
  } else {
    const a = (s.y0 - ay) / dy, b = (s.y1 - ay) / dy;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  return t0 < t1 ? [t0, t1] : null;
}

/** True 3D line of sight: is there anything solid on the straight line from a to b? */
export function clearLine(
  ax: number, ay: number, az: number, bx: number, by: number, bz: number, solids: Solid[],
): boolean {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  for (const s of solids) {
    const t = span(ax, ay, dx, dy, s);
    if (!t) continue;
    const t0 = Math.max(0, t[0]), t1 = Math.min(1, t[1]);
    if (t0 >= t1) continue;
    const za = az + dz * t0, zb = az + dz * t1;
    if (Math.min(za, zb) < s.z1 && Math.max(za, zb) > s.z0) return false;
  }
  return true;
}

export interface Vision {
  /** Height of the eyes above the ground. */
  eye: number;
  range: number;
  /** Full width of the cone, in degrees. */
  angle: number;
}

export interface Viewer { x: number; y: number; facing: number; vision: Vision }

/** Eyes of a man on the ground, and of a scout on his tower. */
export const GROUND_VISION: Vision = {
  eye: TUNING.enemy.eyeHeight, range: TUNING.enemy.viewDistance, angle: TUNING.enemy.viewAngle,
};
export const GHOST_VISION: Vision = {
  eye: TUNING.enemy.eyeHeight, range: TUNING.ghost.viewDistance, angle: TUNING.ghost.viewAngle,
};
export const SCOUT_VISION: Vision = {
  eye: TUNING.scout.towerHeight + TUNING.enemy.eyeHeight, range: TUNING.scout.viewDistance, angle: TUNING.scout.viewAngle,
};

export function inCone(v: Viewer, x: number, y: number): boolean {
  const dx = x - v.x, dy = y - v.y;
  const d = Math.hypot(dx, dy);
  if (d > v.vision.range) return false;
  if (d < 1e-6) return true;
  return Math.abs(angleDiff(v.facing, Math.atan2(dy, dx))) <= (v.vision.angle * DEG) / 2;
}

/** Can this viewer's eyes reach a point at the given height above (x, y)? Ignores facing. */
export function hasLine(v: Viewer, x: number, y: number, height: number, solids: Solid[]): boolean {
  return clearLine(v.x, v.y, v.vision.eye, x, y, height, solids);
}

/**
 * The same sight test, laid out as a fan of rays so it can be drawn on the ground. Each ray lists
 * the stretches [from, to, from, to, ...] where a standing man, and a crouched one, is hidden.
 */
export interface SightFan {
  start: number;
  step: number;
  standing: number[][];
  crouched: number[][];
}

export const FAN_RAYS = 160;

export const hiddenAt = (spans: number[], d: number): boolean => {
  for (let i = 0; i < spans.length; i += 2) if (d > spans[i] && d < spans[i + 1]) return true;
  return false;
};

export function sightFan(v: Viewer, solids: Solid[]): SightFan {
  const { eye, range, angle } = v.vision;
  const { standHeight, crouchHeight } = TUNING.player;
  const step = (angle * DEG) / (FAN_RAYS - 1);
  const start = v.facing - (angle * DEG) / 2;
  const standing: number[][] = [], crouched: number[][] = [];
  const near = solids.filter((s) =>
    s.z0 < eye &&
    s.x1 > v.x - range && s.x0 < v.x + range &&
    s.y1 > v.y - range && s.y0 < v.y + range);
  for (let i = 0; i < FAN_RAYS; i++) {
    const a = start + i * step;
    const dx = Math.cos(a), dy = Math.sin(a);
    const up: number[] = [], low: number[] = [];
    for (const s of near) {
      const t = span(v.x, v.y, dx, dy, s);
      if (!t || t[1] <= 0) continue;
      const t0 = Math.max(0, t[0]);
      if (t0 >= range) continue;
      // A sight line dropping from the eye to a target at distance D is eye - (eye - target) * t / D
      // high at t. It hits the solid if it leaves below the top, having entered above the underside.
      const add = (list: number[], target: number) => {
        const drop = eye - target;
        const from = Math.max(t0, (t0 * drop) / (eye - s.z0));
        const to = s.z1 >= eye ? Infinity : (t[1] * drop) / (eye - s.z1);
        if (to > from) list.push(from, to);
      };
      add(up, standHeight);
      add(low, crouchHeight);
    }
    standing.push(up);
    crouched.push(low);
  }
  return { start, step, standing, crouched };
}
