/** Collision, wall sliding, load and camera, checked against the real simulation. Optional argument: random seed. */
import { CALL, HOME, homeAt, Story } from '../src/sim/story.ts';
import { isFree, levelDepth, sandHeight } from '../src/sim/world.ts';
import { TUNING } from '../src/config.ts';
import { LEVEL } from '../src/level.ts';
import { Camera } from '../src/camera.ts';
import { Game, loadFactor, type Controls } from '../src/sim/game.ts';

const DT = 1 / TUNING.tickRate, R = TUNING.player.radius;
let failed = false;
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed = true; };
const none: Controls = { up: false, down: false, left: false, right: false, crouch: false, leanLeft: false, leanRight: false, use: false };
const dirs: Partial<Controls>[] = [
  { up: true }, { up: true, right: true }, { right: true }, { down: true, right: true },
  { down: true }, { down: true, left: true }, { left: true }, { up: true, left: true },
];
/** The level with nobody in it, so walking can be tested on its own. */
const empty = () => new Game({ ...LEVEL, patrols: [] });
const g = empty();
const overlap = () => Math.max(0, ...g.solids.filter((s) => s.z0 < 0.5).map((s) => {
  const p = g.state.player;
  return R - Math.hypot(p.x - Math.max(s.x0, Math.min(p.x, s.x1)), p.y - Math.max(s.y0, Math.min(p.y, s.y1)));
}));

// Walk at everything from every direction, then make sure he can walk away again.
let worst = 0, stuck = 0, tries = 0;
for (const s of g.solids.filter((q) => q.z0 < 0.5)) {
  for (let side = 0; side < 4; side++) for (let k = 0; k < 8; k++) {
    g.reset();
    const p = g.state.player;
    p.x = side === 0 ? s.x0 - 0.6 : side === 1 ? s.x1 + 0.6 : (s.x0 + s.x1) / 2;
    p.y = side === 2 ? s.y0 - 0.6 : side === 3 ? s.y1 + 0.6 : (s.y0 + s.y1) / 2;
    // Only start from places he could really be standing.
    if (!isFree(p.x, p.y, R, g.solids, LEVEL)) continue;
    for (let i = 0; i < 40; i++) g.step({ ...none, ...dirs[k] }, DT);
    if (overlap() > 0.01) console.log('  wedged at', p.x.toFixed(2), p.y.toFixed(2));
    worst = Math.max(worst, overlap());
    tries++;
    const at = { ...p };
    let far = 0;
    for (const d of dirs) {
      Object.assign(p, at);
      for (let i = 0; i < 40; i++) g.step({ ...none, ...d }, DT);
      far = Math.max(far, Math.hypot(p.x - at.x, p.y - at.y));
    }
    if (far < 0.5) { stuck++; console.log('  stuck near', at.x.toFixed(2), at.y.toFixed(2)); }
  }
}
check(worst < 0.01, `never inside anything (${tries} approaches, deepest ${worst.toFixed(4)})`);
check(stuck === 0, `never stuck (${stuck})`);

// Long random walk.
let seed = Number(process.argv[2] ?? 7);
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
g.reset();
worst = 0;
let c: Controls = none;
for (let i = 0; i < 200000; i++) {
  // Now and then from somewhere new, so the road gets its share.
  if (i % 1000 === 0) {
    const p = g.state.player;
    do { p.x = 1 + rnd() * (LEVEL.width - 2); p.y = 1 + rnd() * (levelDepth(LEVEL) - 2); } while (!isFree(p.x, p.y, R, g.solids, LEVEL));
  }
  if (i % 25 === 0) c = { ...none, ...dirs[Math.floor(rnd() * 8)], crouch: rnd() < 0.3 };
  g.step(c, DT);
  worst = Math.max(worst, overlap());
}
check(worst < 0.01, `never inside anything on a long random walk (deepest ${worst.toFixed(4)})`);

// The camera must not tremble: turning back twice within a sixth of a second counts as a tremor.
{
  const cam = new Camera(LEVEL);
  let tremors = 0, gap = 0, x = 0, y = 0;
  const last = [{ dir: 0, turned: -99 }, { dir: 0, turned: -99 }];
  g.reset();
  for (let i = 0; i < 60000; i++) {
    if (i % 45 === 0) c = { ...none, ...(rnd() < 0.15 ? {} : dirs[Math.floor(rnd() * 8)]), crouch: rnd() < 0.3 };
    g.step(c, DT);
    const q = g.state.player;
    cam.step(q.vx, q.vy, DT);
    cam.place(q.x, q.y, 427, 240);
    [cam.x - x, cam.y - y].forEach((d, a) => {
      const l = last[a], dir = Math.sign(d);
      if (i < 2 || !dir) return;
      if (l.dir && dir !== l.dir) {
        if (i - l.turned < 10) tremors++;
        l.turned = i;
      }
      l.dir = dir;
      gap = Math.max(gap, Math.abs(d));
    });
    x = cam.x;
    y = cam.y;
  }
  check(tremors === 0 && gap <= 4, `camera never trembles over 1000 s of erratic walking (${tremors} tremors, largest step ${gap} px)`);
}

// Pushing diagonally at a long wall slides along it.
g.reset();
const bus = g.solids.find((s) => s.z1 === 2.35 && s.x1 - s.x0 > 6.5 && s.y0 > 25)!;
Object.assign(g.state.player, { x: bus.x0 + 1, y: bus.y1 + R });
for (let i = 0; i < 60; i++) g.step({ ...none, right: true }, DT);
check(g.state.player.speed > 1.9 && Math.abs(g.state.player.y - bus.y1 - R) < 0.01,
  `slides along walls (${g.state.player.speed.toFixed(2)} of ${TUNING.player.walkSpeed} tiles/s at 45 degrees)`);

// Load.
const cruise = (load: boolean, crouch: boolean) => {
  g.reset();
  Object.assign(g.state.player, { x: 20, y: 25.2 });
  g.state.items[0].carried = load;
  for (let i = 0; i < 45; i++) g.step({ ...none, right: true, down: true, crouch }, DT);
  return g.state.player.speed;
};
const v = [cruise(false, false), cruise(true, false), cruise(false, true), cruise(true, true)];
check(v[1] < v[0] * 0.7 && v[3] < v[2] * 0.7, `the crate slows him: walk ${v[0].toFixed(2)} -> ${v[1].toFixed(2)}, crouch ${v[2].toFixed(2)} -> ${v[3].toFixed(2)}`);
check(loadFactor(34) > loadFactor(68), 'more weight, less speed');
// Balance: a turn with the crate tips him outward, and leaning into it holds him up.
{
  /** Walks along the street, turns, and walks on. Returns the first tip, and whether he fell. */
  const turn = (then: Partial<Controls>, lean: 'none' | 'into' | 'away', load = true) => {
    g.reset();
    const p = g.state.player;
    Object.assign(p, { x: 4, y: 12, facing: Math.PI / 2 });
    g.state.items[0].carried = load;
    for (let i = 0; i < 40; i++) g.step({ ...none, down: true, left: true }, DT);
    const straight = Math.abs(p.tip);
    let first = 0, fell = false;
    for (let i = 0; i < 100; i++) {
      const push = lean === 'none' || Math.abs(p.tip) < 0.1 ? 0 : -Math.sign(p.tip) * (lean === 'into' ? 1 : -1);
      g.step({ ...none, ...then, leanLeft: push < 0, leanRight: push > 0 }, DT);
      if (i === 6) first = p.tip;
      fell ||= p.stumbling > 0;
    }
    return { straight, first, fell };
  };
  // Heading +y (lower left), his left is the lower right of the screen and his right the upper left.
  const left: Partial<Controls> = { down: true, right: true }, right: Partial<Controls> = { up: true, left: true };
  const l = turn(left, 'none'), r = turn(right, 'none');
  check(l.straight === 0 && l.first > 0.1 && r.first < -0.1, `turning left tips him right and the reverse (${l.first.toFixed(2)}, ${r.first.toFixed(2)}); straight on is steady`);
  check(l.fell && r.fell && turn(left, 'away').fell, 'left alone, or leaning the wrong way, he stumbles');
  check(!turn(left, 'into').fell && !turn(right, 'into').fell, 'leaning into the turn holds him up');
  check(!turn(left, 'none', false).fell, 'without a load there is nothing to balance');
}
// Losing his balance throws the crate aside, always somewhere he can walk to and lift it again.
{
  let drops = 0, bad = 0, near = 9, far = 0, side = 0;
  for (let n = 0; n < 4000; n++) {
    g.reset();
    const p = g.state.player, crate = g.state.items[0];
    p.x = 1 + rnd() * (LEVEL.width - 2);
    p.y = 1 + rnd() * (levelDepth(LEVEL) - 2);
    const { exit } = LEVEL;
    // Carrying it into the exit ends the run, so there is nothing to drop there.
    if (p.x < exit.x1 + 0.5 && p.y > exit.y0 - 0.5 && p.y < exit.y1 + 0.5) continue;
    if (!isFree(p.x, p.y, R, g.solids, LEVEL)) continue;
    crate.carried = true;
    // Lean one way until he goes over.
    const right = rnd() < 0.5;
    p.facing = rnd() * 6.28;
    for (let i = 0; i < 200 && crate.carried; i++) g.step({ ...none, leanRight: right, leanLeft: !right }, DT);
    const d = Math.hypot(crate.x - p.x, crate.y - p.y);
    drops++;
    near = Math.min(near, d);
    far = Math.max(far, d);
    if ((-Math.sin(p.facing) * (crate.x - p.x) + Math.cos(p.facing) * (crate.y - p.y) > 0) === right) side++;
    g.step({ ...none, use: true }, DT);
    const early = crate.carried;
    // Get up, walk straight to it, lift it.
    for (let i = 0; i < 260 && !crate.carried; i++) {
      const dx = crate.x - p.x, dy = crate.y - p.y, o = Math.round(Math.atan2(dx + dy, dx - dy) / (Math.PI / 4));
      const go = Math.hypot(dx, dy) > 0.9;
      g.step({ ...none, right: go && Math.abs(o) <= 1, left: go && Math.abs(o) >= 3, down: go && o >= 1 && o <= 3, up: go && o <= -1 && o >= -3, use: !go }, DT);
    }
    if (crate.air > 0 || early || !crate.carried) bad++;
  }
  check(drops > 500 && bad === 0, `a dropped crate can always be fetched (${drops} drops, ${bad} lost; lands ${near.toFixed(1)} to ${far.toFixed(1)} tiles away, ${Math.round((100 * side) / drops)}% on the side he fell)`);
}
// Nightfall: lifting the crate turns some of them into ghosts, who cross walls and can catch him.
{
  const n = new Game(LEVEL), crate = LEVEL.items[0];
  const calm = () => { for (const e of n.state.enemies) e.suspicion = 0; };
  Object.assign(n.state.player, { x: crate.x - 0.9, y: crate.y + 0.3 });
  n.step(none, DT);
  const before = n.state.night;
  n.step({ ...none, use: true }, DT);
  // Out of everyone's way while the sun sets.
  const away = () => Object.assign(n.state.player, { x: 1.2, y: 1.2 });
  let blind = true, crossed = 0, menInWalls = 0;
  for (let i = 0; i < 90 * TUNING.tickRate; i++) {
    away();
    calm();
    n.step(none, DT);
    for (const e of n.state.enemies) {
      if (e.form === 'changing' && e.sees) blind = false;
      const inside = !e.def.scout && n.solids.some((q) => q.z0 === 0 && e.x > q.x0 && e.x < q.x1 && e.y > q.y0 && e.y < q.y1);
      if (inside && e.form === 'ghost') crossed++;
      if (inside && e.form === 'man') menInWalls++;
    }
  }
  const ghosts = n.state.enemies.filter((e) => e.form === 'ghost');
  check(before === 0 && n.state.night === 1 && ghosts.length > 0 && ghosts.length < n.state.enemies.length && blind,
    `the crate brings the night: ${ghosts.length} of ${n.state.enemies.length} become ghosts, seeing nothing while they change`);
  check(crossed > 0 && menInWalls === 0, 'ghosts pass through walls, men do not');
  const e = ghosts[0];
  for (let i = 0; i < 300 && n.state.phase === 'playing'; i++) {
    Object.assign(n.state.player, { x: e.x + Math.cos(e.facing) * 1.5, y: e.y + Math.sin(e.facing) * 1.5, vx: 0, vy: 0 });
    n.step(none, DT);
  }
  check((n.state.phase as string) === 'caught', 'a ghost can catch him');
  n.reset();
  check(n.state.night === 0 && !n.state.nightfall && n.state.enemies.every((q) => q.form === 'man'), 'a restart brings back the day and the men');
}
// Every drop is heard and costs the crate health. The third one breaks it and ends the run.
{
  const q = new Game(LEVEL);
  const drop = () => {
    const { player: p, items: [crate] } = q.state;
    crate.carried = true;
    for (let i = 0; i < 300 && crate.carried; i++) q.step({ ...none, leanRight: true }, DT);
    p.stumbling = 0;
    for (let i = 0; i < 300 && crate.air > 0; i++) q.step(none, DT);
  };
  // The first scavenger just behind a wall from him with his back turned, the rest too far off to hear.
  const [near, ...rest] = q.state.enemies;
  Object.assign(q.state.player, { x: 1.5, y: 8 });
  Object.assign(near, { x: 5.5, y: 8, facing: 0 });
  drop();
  const s = q.state, { x, y } = s.items[0];
  check(s.drops === 1 && s.items[0].health === 2 && s.phase === 'playing', 'a drop costs the crate one of its three lives');
  const heard = !!near.heard && rest.every((e) => !!e.heard === Math.hypot(e.x - x, e.y - y) <= TUNING.noise.radius) && rest.some((e) => !e.heard);
  let faced = false, stood = true;
  const at = near.x;
  for (let i = 0; i < 600 && near.heard; i++) {
    Object.assign(s.player, { x: 38, y: 1.2 });
    for (const e of s.enemies) e.suspicion = 0;
    q.step(none, DT);
    const off = near.facing - Math.atan2(y - near.y, x - near.x);
    faced ||= Math.cos(off) > 0.999;
    stood &&= near.x === at;
  }
  for (let i = 0; i < 240; i++) q.step(none, DT);
  check(heard && faced && stood && !near.heard && (near.x !== at || near.y !== 8), 'whoever is near enough hears it, stops, looks that way, then walks on');
  Object.assign(s.player, { x: 1.5, y: 8 });
  drop();
  const second = s.phase as string;
  Object.assign(s.player, { x: 1.5, y: 8 });
  drop();
  check(second === 'playing' && s.drops === 3 && (s.phase as string) === 'broken', `the third drop breaks it and ends the run (${s.phase})`);
  q.reset();
  check(q.state.phase === 'playing' && q.state.items[0].health === 3 && q.state.drops === 0 && !q.state.noise, 'a restart mends it');
}
// The road: sand slows him and rocks the load, and the title comes up once, on the way out.
{
  const w = empty();
  const { road } = LEVEL, dune = road.dunes.reduce((a, b) => (a.h > b.h ? a : b));
  /** Top speed reached in half a second from here, heading down the road, and the furthest the load tipped. */
  const walk = (y: number, x: number, steps: number) => {
    w.reset();
    const { player: p, items: [crate] } = w.state;
    Object.assign(p, { x, y, facing: Math.PI * 0.75 });
    crate.carried = true;
    let tip = 0;
    for (let i = 0; i < steps && crate.carried; i++) { w.step({ ...none, left: true }, DT); tip = Math.max(tip, Math.abs(p.tip)); }
    return { speed: p.speed, tip: crate.carried ? tip : 1 };
  };
  const firm = walk(52, 6, 60), up = walk(dune.y - dune.ry * 0.62, dune.x + 1.5, 60), top = walk(dune.y - 0.6, dune.x + 0.6, 40);
  check(up.speed < firm.speed * 0.6 && top.speed < firm.speed * 0.75, `sand is slow: firm ${firm.speed.toFixed(2)}, climbing a dune ${up.speed.toFixed(2)}, on top ${top.speed.toFixed(2)}`);
  const steady = walk(50, 8, 180), rocked = walk(dune.y - 2.5, dune.x + 2.5, 180);
  check(steady.tip < 0.05 && rocked.tip > 0.15, `sand rocks the load (${steady.tip.toFixed(2)} on the road, ${rocked.tip.toFixed(2)} on a dune, walking straight)`);
  let off = 0;
  for (let y = 0; y < LEVEL.height; y += 0.5) for (let x = 0; x < LEVEL.width; x += 0.5) off = Math.max(off, sandHeight(LEVEL, x, y));
  check(off === 0, 'no sand in the ruin');
  // Unloaded he can wander past without setting it off. Loaded, it runs once and a restart clears it.
  w.reset();
  w.state.player.x = 6;
  w.state.player.y = road.titleAt + 1;
  w.step(none, DT);
  const early = w.state.title;
  w.state.items[0].carried = true;
  for (let i = 0; i < 120; i++) w.step(none, DT);
  const running = w.state.title;
  w.reset();
  check(early === -1 && Math.abs(running - 2) < 0.05 && w.state.title === -1, 'the title waits for the crate, plays, and a restart clears it');
}
{
  // After the delivery: every line has to be heard, the prompt waits, and it ends at the menu.
  const s = new Story(), S = TUNING.story;
  const run = (seconds: number, press = false) => { for (let i = 0; i < seconds * 60; i++) { s.step(DT, press); s.events.length = 0; } };
  s.begin();
  run(S.arrive + S.open + 0.5);
  s.step(DT, true);
  const rushed = s.line;
  run(30);
  const waits = s.scene === 'call' && s.line === 0 && !s.speaking;
  // Hammering the key the whole way cannot beat the voices.
  let t = 0;
  while (s.scene === 'call' && t < 90) { s.step(DT, true); t += DT; }
  const least = CALL.slice(1).reduce((a, l) => a + l.text.length / (l.who === 'man' ? S.manRate : S.capsuleRate), 0);
  check(rushed === 0 && waits && s.scene === 'prompt' && t >= least, `the call cannot be skipped, and waits for him (${t.toFixed(1)} s with the key held)`);
  run(20);
  const held = s.scene === 'prompt';
  s.step(DT, true);
  run(S.gone + HOME.end + 0.2);
  const menu = s.scene === 'menu' && !s.chosen;
  s.step(DT, true);
  const chosen = s.chosen === 'again';
  s.reset();
  check(held && menu && chosen && s.scene === 'none' && !s.chosen, 'the prompt waits, then drone, safehouse and menu; a restart clears it');
  // Nobody teleports in the safehouse, and the pack ends on the floor.
  let jump = 0, last = homeAt(0);
  for (let i = 1; i < HOME.end * 60; i++) { const h = homeAt(i * DT); jump = Math.max(jump, Math.hypot(h.x - last.x, h.y - last.y)); last = h; }
  check(jump < 0.03 && last.pack?.z === 0 && last.look.pose === 'sit', `he walks in, drops the pack and sits down (largest step ${jump.toFixed(3)})`);
}
process.exit(failed ? 1 : 0);
