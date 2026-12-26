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

export interface Viewer { x: number; y: number; facing: number }

export function inCone(v: Viewer, x: number, y: number): boolean {
  const dx = x - v.x, dy = y - v.y;
  const d = Math.hypot(dx, dy);
  if (d > TUNING.enemy.viewDistance) return false;
  if (d < 1e-6) return true;
  return Math.abs(angleDiff(v.facing, Math.atan2(dy, dx))) <= (TUNING.enemy.viewAngle * DEG) / 2;
}

/** Can this viewer's eyes reach a point at the given height above (x, y)? Ignores facing. */
export function hasLine(v: Viewer, x: number, y: number, height: number, solids: Solid[]): boolean {
  return clearLine(v.x, v.y, TUNING.enemy.eyeHeight, x, y, height, solids);
}

/**
 * The same sight test, laid out as a fan of rays so it can be drawn on the ground.
 * For every ray: how far he sees a standing man, and the stretches where a crouched one is hidden.
 */
export interface SightFan {
  start: number;
  step: number;
  reach: Float32Array;
  /** Pairs [from, to] of distances hidden for a crouched man. */
  hidden: number[][];
}

export const FAN_RAYS = 160;

export function sightFan(v: Viewer, solids: Solid[]): SightFan {
  const { viewAngle, viewDistance, eyeHeight } = TUNING.enemy;
  const { standHeight, crouchHeight } = TUNING.player;
  const step = (viewAngle * DEG) / (FAN_RAYS - 1);
  const start = v.facing - (viewAngle * DEG) / 2;
  const reach = new Float32Array(FAN_RAYS);
  const hidden: number[][] = [];
  const near = solids.filter((s) =>
    s.z0 < crouchHeight &&
    s.x1 > v.x - viewDistance && s.x0 < v.x + viewDistance &&
    s.y1 > v.y - viewDistance && s.y0 < v.y + viewDistance);
  for (let i = 0; i < FAN_RAYS; i++) {
    const a = start + i * step;
    const dx = Math.cos(a), dy = Math.sin(a);
    let max: number = viewDistance;
    const h: number[] = [];
    for (const s of near) {
      const t = span(v.x, v.y, dx, dy, s);
      if (!t || t[1] <= 0) continue;
      const t0 = Math.max(0, t[0]);
      if (t0 >= viewDistance) continue;
      // A sight line dropping from the eye to a target at distance D passes the far edge of the
      // solid at eye - (eye - target) * t1 / D. It is blocked while that is below the top.
      const until = (target: number) =>
        s.z1 >= eyeHeight ? Infinity : (t[1] * (eyeHeight - target)) / (eyeHeight - s.z1);
      if (until(standHeight) > viewDistance) max = Math.min(max, t0);
      h.push(t0, Math.max(t[1], until(crouchHeight)));
    }
    reach[i] = max;
    hidden.push(h);
  }
  return { start, step, reach, hidden };
}
