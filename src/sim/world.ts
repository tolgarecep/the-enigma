import { TUNING } from '../config.ts';
import type { LevelDef, PropKind } from '../level.ts';

/** Axis-aligned solid. Blocks movement and, up to z1, sight. */
export interface Solid {
  x0: number; y0: number; x1: number; y1: number;
  z0: number; z1: number;
}

export const WALL_THICKNESS = 0.42;
export const WALL_HEIGHT = { '#': 2.35, T: 3.7, '-': 1.05, sill: 0.95, lintel: 1.95 } as const;

/**
 * Collision and sight shapes for each prop, centred on its origin and given for the unturned
 * orientation: [x0, y0, x1, y1, height]. The art is modelled to fill the same shapes.
 */
export const PROP_SHAPES: Record<PropKind, [number, number, number, number, number][]> = {
  car: [[-2.1, -0.85, 2.1, 0.85, 1.0], [-1.0, -0.8, 1.15, 0.8, 1.42]],
  bus: [[-3.3, -1.0, 3.3, 1.0, 2.35]],
  rubble: [[-1.1, -0.65, 1.1, 0.65, 1.05], [-0.7, -0.95, 0.7, 0.95, 1.05]],
  barrier: [[-1.2, -0.28, 1.2, 0.28, 1.05]],
  column: [[-0.42, -0.42, 0.42, 0.42, 2.7]],
  stump: [[-0.42, -0.42, 0.42, 0.42, 1.1]],
  dumpster: [[-1.0, -0.6, 1.0, 0.6, 1.2]],
  shelf: [[-1.1, -0.3, 1.1, 0.3, 2.0]],
  counter: [[-1.3, -0.4, 1.3, 0.4, 1.05]],
  barrels: [[-0.62, -0.62, 0.62, 0.62, 1.05]],
  lamp: [[-0.14, -0.14, 0.14, 0.14, 0.3]],
  slab: [[-1.5, -0.5, 1.5, 0.5, 1.08]],
  tower: [[-0.7, -0.7, 0.7, 0.7, TUNING.scout.towerHeight]],
  tree: [[-0.2, -0.2, 0.2, 0.2, 0.3]],
  shelter: [[-1.2, -2.2, 1.2, 2.2, 2.4]],
};

export interface WallRun { x0: number; y0: number; x1: number; y1: number; kind: string }

/** Joins equal neighbouring characters of a wall plan into runs. */
export function wallRuns(w: LevelDef['walls'][number]): WallRun[] {
  const t = WALL_THICKNESS / 2;
  const runs: WallRun[] = [];
  for (let i = 0; i < w.plan.length;) {
    const kind = w.plan[i];
    let j = i + 1;
    while (j < w.plan.length && w.plan[j] === kind) j++;
    if (kind !== '.') {
      // Ends reach half a thickness further so corners close.
      const a = i === 0 ? -t : i;
      const b = j === w.plan.length ? j + t : j;
      runs.push(w.dir === 'x'
        ? { x0: w.x + a, x1: w.x + b, y0: w.y - t, y1: w.y + t, kind }
        : { y0: w.y + a, y1: w.y + b, x0: w.x - t, x1: w.x + t, kind });
    }
    i = j;
  }
  return runs;
}

export function buildSolids(level: LevelDef): Solid[] {
  const solids: Solid[] = [];
  for (const w of level.walls) {
    for (const { kind, ...r } of wallRuns(w)) {
      if (kind === 'w') {
        solids.push({ ...r, z0: 0, z1: WALL_HEIGHT.sill });
        solids.push({ ...r, z0: WALL_HEIGHT.lintel, z1: WALL_HEIGHT['#'] });
      } else {
        solids.push({ ...r, z0: 0, z1: WALL_HEIGHT[kind as '#' | 'T' | '-'] });
      }
    }
  }
  for (const p of level.props) {
    for (const [x0, y0, x1, y1, h] of PROP_SHAPES[p.kind]) {
      solids.push(p.turn
        ? { x0: p.x + y0, x1: p.x + y1, y0: p.y + x0, y1: p.y + x1, z0: 0, z1: h }
        : { x0: p.x + x0, x1: p.x + x1, y0: p.y + y0, y1: p.y + y1, z0: 0, z1: h });
    }
  }
  return solids;
}

/** How close to the broken edge of the block anyone can walk. */
export const EDGE_INSET = 0.95;

/** The level's full extent along y, road included. */
export const levelDepth = (l: LevelDef): number => Math.max(l.height, l.road.y1);

/** Distance from the outer edge of the ground: the block and the road leading off it. */
export const edgeDistance = (l: LevelDef, x: number, y: number): number => Math.max(
  Math.min(x, y, l.width - x, l.height - y),
  Math.min(x - l.road.x0, y, l.road.x1 - x, l.road.y1 - y),
);

/** Height of the sand here, 0 off the dunes. */
export function sandHeight(l: LevelDef, x: number, y: number): number {
  let z = 0;
  for (const d of l.road.dunes) {
    const b = 1 - ((x - d.x) / d.rx) ** 2 - ((y - d.y) / d.ry) ** 2;
    if (b > 0) z = Math.max(z, d.h * b * b * (3 - 2 * b));
  }
  return z;
}

/** How hard it rains here, 0 to 1. */
export const rainAt = (l: LevelDef, y: number): number =>
  Math.max(0, Math.min(1, (y - l.road.rain.from) / (l.road.rain.full - l.road.rain.from)));

/** Is there room for a circle here? */
export function isFree(x: number, y: number, r: number, solids: Solid[], level: LevelDef): boolean {
  return edgeDistance(level, x, y) >= EDGE_INSET &&
    solids.every((s) => s.z0 > 0.5 ||
      Math.hypot(x - Math.max(s.x0, Math.min(x, s.x1)), y - Math.max(s.y0, Math.min(y, s.y1))) >= r);
}

/** Pushes a circle out of everything solid. Pushing out along the contact normal gives wall sliding. */
export function resolveCircle(p: { x: number; y: number }, r: number, solids: Solid[], level: LevelDef): void {
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const s of solids) {
      if (s.z0 > 0.5) continue;
      const cx = Math.max(s.x0, Math.min(p.x, s.x1));
      const cy = Math.max(s.y0, Math.min(p.y, s.y1));
      const dx = p.x - cx, dy = p.y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r * r - 1e-9) continue;
      moved = true;
      if (d2 > 1e-12) {
        const d = Math.sqrt(d2);
        p.x = cx + (dx / d) * r;
        p.y = cy + (dy / d) * r;
      } else {
        // Centre is inside: leave by the nearest side.
        const l = p.x - s.x0, rr = s.x1 - p.x, u = p.y - s.y0, dn = s.y1 - p.y;
        const m = Math.min(l, rr, u, dn);
        if (m === l) p.x = s.x0 - r;
        else if (m === rr) p.x = s.x1 + r;
        else if (m === u) p.y = s.y0 - r;
        else p.y = s.y1 + r;
      }
    }
    if (!moved) break;
  }
  if (edgeDistance(level, p.x, p.y) >= EDGE_INSET) return;
  // Off the edge: back to the nearest point of the block or of the road.
  const { road } = level, { x, y } = p;
  let best = Infinity;
  for (const [x0, x1, y1] of [[0, level.width, level.height], [road.x0, road.x1, road.y1]]) {
    const cx = Math.max(x0 + EDGE_INSET, Math.min(x1 - EDGE_INSET, x)), cy = Math.max(EDGE_INSET, Math.min(y1 - EDGE_INSET, y));
    const d = Math.hypot(cx - x, cy - y);
    if (d < best) { best = d; p.x = cx; p.y = cy; }
  }
}
