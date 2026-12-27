/**
 * Proves the test room is fair. Searches space and time against the real patrols and the real
 * sight test for a way in and out that is never seen, on each route, unloaded and loaded.
 * Vision is widened and timing blurred, so what it finds has slack in it.
 *
 *   node scripts/check-level.ts [output.json] [short|long]
 */
import { writeFileSync } from 'node:fs';
import { TUNING } from '../src/config.ts';
import { LEVEL } from '../src/level.ts';
import { carriedWeight, createEnemy, Game, loadFactor, stepNight, stepPatrol, type Controls } from '../src/sim/game.ts';
import { angleDiff, clearLine, GROUND_VISION, hasLine, hiddenAt, SCOUT_VISION, sightFan, GHOST_VISION, type Vision } from '../src/sim/sight.ts';
import { buildSolids, isFree, levelDepth, sandHeight } from '../src/sim/world.ts';

const solids = buildSolids(LEVEL);
let failed = false;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failed = true;
};

// --- Patrol routes stay clear of anything solid ---------------------------------------------
const clear = (x: number, y: number, r: number) => isFree(x, y, r, solids, LEVEL);
LEVEL.patrols.forEach((p, i) => {
  if (p.scout) {
    const at = p.route[0];
    check(p.route.length === 1 && LEVEL.props.some((q) => q.kind === 'tower' && q.x === at.x && q.y === at.y), `scout ${i} stands on a tower`);
    return;
  }
  let ok = true;
  p.route.forEach((a, k) => {
    const b = p.route[(k + 1) % p.route.length];
    for (let t = 0; t <= 1; t += 0.02) {
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
      if (!clear(x, y, 0.3) && ok) { ok = false; console.log('  blocked at', x.toFixed(1), y.toFixed(1)); }
    }
  });
  check(ok, `patrol ${i} is walkable`);
});

// --- The drawn view cone agrees with the sight test ------------------------------------------
{
  let wrong = 0, total = 0;
  for (const def of LEVEL.patrols) {
    for (const stop of [...def.route, ...(def.ghostRoute ?? [])]) {
      for (let f = 0; f < 6; f++) {
        const v = { x: stop.x, y: stop.y, facing: f * 1.05, vision: def.scout ? SCOUT_VISION : def.ghostRoute?.includes(stop) ? GHOST_VISION : GROUND_VISION };
        const fan = sightFan(v, solids);
        for (let i = 0; i < fan.standing.length; i += 3) {
          for (let d = 0.6; d < v.vision.range; d += 0.37) {
            const a = fan.start + i * fan.step, x = v.x + Math.cos(a) * d, y = v.y + Math.sin(a) * d;
            if (!clear(x, y, 0.05)) continue;
            total += 2;
            if (!hiddenAt(fan.standing[i], d) !== hasLine(v, x, y, TUNING.player.standHeight, solids)) wrong++;
            if (!hiddenAt(fan.crouched[i], d) !== hasLine(v, x, y, TUNING.player.crouchHeight, solids)) wrong++;
          }
        }
      }
    }
  }
  check(wrong / total < 0.002, `drawn cone matches sight test (${wrong} of ${total} samples differ)`);
}

// --- Space-time search -----------------------------------------------------------------------
const CELL = 0.5, TICK = 0.05, HORIZON = 120;
const W = Math.floor(LEVEL.width / CELL) + 1, H = Math.floor(LEVEL.height / CELL) + 1;
const SLACK = { range: 0.35, angle: 0.1, time: 0.3 };

// Where every enemy is, for the whole horizon.
type Track = { x: number; y: number; facing: number; vision: Vision | null }[];
/** `lift` is when the crate is picked up, which brings the night and the ghosts. */
function follow(lift: number): { out: Track; scout: boolean }[] {
  const enemies = LEVEL.patrols.map(createEnemy), dt = 1 / TUNING.tickRate;
  const all = enemies.map((e) => ({ out: [] as Track, scout: !!e.def.scout }));
  const n = Math.round(TICK * TUNING.tickRate);
  let night = 0;
  for (let i = 0; i <= HORIZON / TICK + 20; i++) {
    enemies.forEach((e, k) => all[k].out.push({ x: e.x, y: e.y, facing: e.facing, vision: e.form === 'changing' ? null : e.vision }));
    for (let k = 0; k < n; k++) {
      if (i * TICK >= lift && night < 1) night = stepNight(night, enemies, dt);
      for (const e of enemies) if (e.form !== 'changing') stepPatrol(e, dt);
    }
  }
  return all;
}
let tracks = follow(Infinity);

const cache = new Map<number, boolean>();
function seenAt(cx: number, cy: number, tick: number, crouch: boolean): boolean {
  const key = ((tick * H + cy) * W + cx) * 2 + Number(crouch);
  let v = cache.get(key);
  if (v !== undefined) return v;
  v = false;
  const x = cx * CELL, y = cy * CELL;
  const h = crouch ? TUNING.player.crouchHeight : TUNING.player.standHeight;
  for (const { out: tr, scout } of tracks) {
    const e = tr[Math.max(0, Math.min(tr.length - 1, tick))], { vision } = e;
    if (!vision) continue;
    const dx = x - e.x, dy = y - e.y, d = Math.hypot(dx, dy);
    if (d > vision.range + SLACK.range) continue;
    const half = (vision.angle * Math.PI) / 360 + SLACK.angle;
    if ((scout || d > 0.8) && Math.abs(angleDiff(e.facing, Math.atan2(dy, dx))) > half) continue;
    if (!clearLine(e.x, e.y, vision.eye, x, y, h, solids)) continue;
    v = true;
    break;
  }
  cache.set(key, v);
  return v;
}
const B = Math.round(SLACK.time / TICK);
const safe = (cx: number, cy: number, tick: number, crouch: boolean) =>
  !seenAt(cx, cy, tick - B, crouch) && !seenAt(cx, cy, tick, crouch) && !seenAt(cx, cy, tick + B, crouch);

export interface Step { x: number; y: number; t: number; crouch: boolean }

function search(
  from: [number, number], startTick: number, goal: (x: number, y: number) => boolean,
  kg: number, allowed: (x: number, y: number) => boolean,
): Step[] | null {
  const f = loadFactor(kg);
  const speeds = [TUNING.player.walkSpeed * f, TUNING.player.crouchSpeed * f].map((s) => s * 0.93);
  const open = new Uint8Array(W * H);
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    open[cy * W + cx] = Number(clear(cx * CELL, cy * CELL, TUNING.player.radius + 0.07) && allowed(cx * CELL, cy * CELL));
  }
  const max = Math.round(HORIZON / TICK);
  const prev = new Map<number, number>();
  const pose = new Map<number, boolean>();
  const buckets: number[][] = Array.from({ length: max + 60 }, () => []);
  const id = (cell: number, tick: number) => tick * W * H + cell;
  buckets[startTick].push(from[1] * W + from[0]);
  prev.set(id(from[1] * W + from[0], startTick), -1);
  for (let t = startTick; t < max; t++) {
    for (const cell of buckets[t]) {
      const cx = cell % W, cy = (cell / W) | 0;
      if (goal(cx * CELL, cy * CELL)) {
        const path: Step[] = [];
        for (let k = id(cell, t); k !== -1; k = prev.get(k)!) {
          const c = k % (W * H);
          path.push({ x: (c % W) * CELL, y: ((c / W) | 0) * CELL, t: Math.floor(k / (W * H)) * TICK, crouch: pose.get(k) ?? false });
        }
        return path.reverse();
      }
      const push = (ncell: number, nt: number, crouch: boolean) => {
        const k = id(ncell, nt);
        if (prev.has(k)) return;
        prev.set(k, id(cell, t));
        pose.set(k, crouch);
        buckets[nt].push(ncell);
      };
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || !open[ny * W + nx]) continue;
        if (dx && dy && (!open[cy * W + nx] || !open[ny * W + cx])) continue;
        for (let c = 0; c < 2; c++) {
          const nt = t + Math.ceil((Math.hypot(dx, dy) * CELL) / speeds[c] / TICK);
          if (safe(cx, cy, nt, !!c) && safe(nx, ny, t, !!c) && safe(nx, ny, nt, !!c)) push(ny * W + nx, nt, !!c);
        }
      }
      if (safe(cx, cy, t + 2, true)) push(cell, t + 2, true);
    }
  }
  return null;
}

const routes: Record<string, (x: number, y: number) => boolean> = {
  // Straight through the hall: keep off the street and the east side.
  short: (x, y) => x < 34 && (y < 18 || x < 8) && !(x > 27.5 && y > 11.5),
  // Round by the street and the east breach: never enter the hall or the shops.
  long: (x, y) => !(x > 7.8 && x < 27.2 && y < 23.2) && !(x < 34 && y > 11 && y < 23.2 && x > 7.8),
};
/** Where the ruin ends and the road begins. Nobody watches beyond it. */
const MOUTH = LEVEL.height - 1;

/** The quickest way down the road from the end of `back`, which knows to go round sand when it pays. */
function downTheRoad(from: Step): Step[] | null {
  const DH = Math.floor(levelDepth(LEVEL) / CELL) + 1, D = TUNING.dunes, cols = Math.floor(LEVEL.road.x1 / CELL) + 1;
  const cost = new Float64Array(cols * DH).fill(Infinity), prev = new Int32Array(cols * DH).fill(-1);
  const first = Math.round(from.y / CELL) * cols + Math.round(from.x / CELL);
  cost[first] = from.t;
  // Costs only grow along y on this strip, so a few sweeps settle it.
  const speed = TUNING.player.walkSpeed * loadFactor(kg) * 0.9;
  const ok = Uint8Array.from(cost, (_, k) => Number(clear((k % cols) * CELL, Math.floor(k / cols) * CELL, TUNING.player.radius + 0.07)));
  for (let changed = true; changed;) {
    changed = false;
    for (let k = first - cols; k < cols * DH; k++) {
      if (cost[k] === Infinity) continue;
      const cx = k % cols, cy = Math.floor(k / cols);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy, q = ny * cols + nx;
        if ((!dx && !dy) || nx < 0 || nx >= cols || ny * CELL < MOUTH - 1 || ny >= DH || !ok[q]) continue;
        if (dx && dy && (!ok[cy * cols + nx] || !ok[ny * cols + cx])) continue;
        const z0 = sandHeight(LEVEL, cx * CELL, cy * CELL), z1 = sandHeight(LEVEL, nx * CELL, ny * CELL), len = Math.hypot(dx, dy) * CELL;
        const slow = (1 - D.drag * Math.min(1, Math.max(z0, z1) / D.deep)) * (1 - D.climb * Math.max(0, (z1 - z0) / len) * 1.2);
        const t = cost[k] + len / (speed * slow);
        if (t < cost[q] - 1e-9) { cost[q] = t; prev[q] = k; changed = true; }
      }
    }
  }
  const goal = Math.round((exit.y0 + 1.5) / CELL) * cols + Math.round((exit.x0 + exit.x1) / 2 / CELL);
  if (cost[goal] === Infinity) return null;
  const path: Step[] = [];
  for (let k = goal; k !== first; k = prev[k]) path.push({ x: (k % cols) * CELL, y: Math.floor(k / cols) * CELL, t: cost[k], crouch: false });
  return path.reverse();
}

const REACTION = 0.25;
/** Walks a found path with the same buttons a player has. */
function play(out: Step[], back: Step[], balance = true): { phase: string; peak: number; falls: number; time: number } {
  const g = new Game(LEVEL), dt = 1 / TUNING.tickRate, path = [...out, ...back];
  let peak = 0, falls = 0, wasDown = false;
  // What he sees on the bar is a quarter of a second old by the time he acts on it.
  const seen: number[] = Array(Math.round(REACTION * TUNING.tickRate)).fill(0);
  for (let i = 0; i < 240 * TUNING.tickRate && g.state.phase === 'playing'; i++) {
    const { player: p, time, items } = g.state;
    const next = path.findIndex((s) => s.t >= time + 0.12), b = path.at(next)!, a = path[Math.max(0, next - 1)];
    const f = next < 0 ? 1 : Math.max(0, Math.min(1, (time + 0.12 - a.t) / (b.t - a.t || 1)));
    const dx = a.x + (b.x - a.x) * f - p.x, dy = a.y + (b.y - a.y) * f - p.y;
    const c: Controls = { up: false, down: false, left: false, right: false, crouch: b.crouch, use: false, leanLeft: false, leanRight: false };
    if (Math.hypot(dx, dy) > 0.12) {
      const o = Math.round(Math.atan2(dx + dy, dx - dy) / (Math.PI / 4));
      c.right = Math.abs(o) <= 1; c.left = Math.abs(o) >= 3; c.down = o >= 1 && o <= 3; c.up = o <= -1 && o >= -3;
    }
    c.use = !items[0].carried && time > out.at(-1)!.t + 0.1 && !!g.itemInReach();
    seen.push(p.tip);
    const tip = seen.shift()!;
    if (balance) { c.leanLeft = tip > 0.2; c.leanRight = tip < -0.2; }
    g.step(c, dt);
    peak = Math.max(peak, ...g.state.enemies.map((e) => e.suspicion));
    if (p.stumbling > 0 && !wasDown) falls++;
    wasDown = p.stumbling > 0;
  }
  return { phase: g.state.phase, peak, falls, time: g.state.time };
}

const crate = LEVEL.items[0], { start, exit } = LEVEL;
const kg = carriedWeight([{ type: crate.type, carried: true, weight: TUNING.items[crate.type].weight }]);
const length = (p: Step[]) => p.reduce((s, q, i) => s + (i ? Math.hypot(q.x - p[i - 1].x, q.y - p[i - 1].y) : 0), 0);
const report: Record<string, { out: Step[]; back: Step[] }> = {};
console.log(`load ${kg} kg, speed x${loadFactor(kg).toFixed(2)}`);
for (const [name, allowed] of Object.entries(routes)) {
  if (process.argv[3] && process.argv[3] !== name) continue;
  const out = search([start.x / CELL, start.y / CELL], 0,
    (x, y) => Math.hypot(x - crate.x, y - crate.y) < TUNING.player.reach - 0.35, 0, allowed);
  check(!!out, `${name} route in, unloaded` + (out ? `: ${length(out).toFixed(0)} tiles, ${out.at(-1)!.t.toFixed(0)} s, ${Math.round(100 * out.filter((s) => s.crouch).length / out.length)}% crouched` : ''));
  if (!out) continue;
  const last = out.at(-1)!;
  tracks = follow(last.t + 0.12);
  cache.clear();
  const inside = search([last.x / CELL, last.y / CELL], Math.round((last.t + 1.2) / TICK),
    (x, y) => x > 3 && x < 8 && y >= MOUTH - 0.5, kg, allowed);
  check(!!inside, `${name} route out, carrying the crate` + (inside ? `: ${(inside.at(-1)!.t - last.t).toFixed(0)} s, ${Math.round(100 * inside.filter((s) => s.crouch).length / inside.length)}% crouched` : ''));
  tracks = follow(Infinity);
  cache.clear();
  if (!inside) continue;
  const road = downTheRoad(inside.at(-1)!);
  check(!!road, 'the road can be walked' + (road ? `: ${length(road).toFixed(0)} tiles, ${(road.at(-1)!.t - inside.at(-1)!.t).toFixed(0)} s, ${Math.round((100 * road.filter((s) => sandHeight(LEVEL, s.x, s.y) > 0.1).length) / road.length)}% on sand` : ''));
  if (!road) continue;
  const back = [...inside, ...road];
  report[name] = { out, back };
  const run = play(out, back);
  check(run.phase === 'finished' && run.peak === 0 && run.falls === 0,
    `${name} route played through, balancing the crate: ${run.phase}, ${run.time.toFixed(0)} s, ${run.falls} stumbles, suspicion ${run.peak.toFixed(2)}`);
  const careless = play(out, back, false);
  console.log(`     the same without balancing: ${careless.phase}, ${careless.falls} stumbles`);
}

// --- Low cover: crouching hides, standing does not -------------------------------------------
{
  const bar = LEVEL.props.find((q) => q.kind === 'barrier' && !q.turn)!;
  let stand = 0, crouch = 0, n = 0;
  for (let back = 1.2; back <= 5; back += 0.4, n++) {
    const v = { x: bar.x + 0.4, y: bar.y - back, facing: Math.PI / 2, vision: GROUND_VISION }, y = bar.y + 0.28 + TUNING.player.radius + 0.05;
    stand += Number(hasLine(v, bar.x, y, TUNING.player.standHeight, solids));
    crouch += Number(hasLine(v, bar.x, y, TUNING.player.crouchHeight, solids));
  }
  check(stand === n && crouch === 0, `behind a barrier: seen standing ${stand}/${n}, seen crouched ${crouch}/${n}`);
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(report));
// --- Scouts see over tall walls, except right behind them --------------------------------------
{
  const wall = { x0: 3, x1: 3.4, y0: -9, y1: 9, z0: 0, z1: 2.35 }, h = TUNING.player.standHeight;
  const eyes = (vision: typeof SCOUT_VISION, x: number) => hasLine({ x: 0, y: 0, facing: 0, vision }, x, 0, h, [wall]);
  check(eyes(SCOUT_VISION, 6) && !eyes(SCOUT_VISION, 3.9) && !eyes(GROUND_VISION, 6), 'a scout sees over a tall wall, but not close behind it');
}
process.exit(failed ? 1 : 0);
