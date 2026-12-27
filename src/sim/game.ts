import { TUNING } from '../config.ts';
import type { LevelDef, PatrolDef, PatrolPoint } from '../level.ts';
import { angleDiff, GHOST_VISION, GROUND_VISION, hasLine, inCone, SCOUT_VISION, type Vision } from './sight.ts';
import { buildSolids, isFree, resolveCircle, sandHeight, type Solid } from './world.ts';

const DEG = Math.PI / 180;

/** Buttons as the simulation sees them. Directions are screen-relative. */
export interface Controls {
  up: boolean; down: boolean; left: boolean; right: boolean;
  crouch: boolean;
  /** Shifting a load toward his own left or right. */
  leanLeft: boolean; leanRight: boolean;
  /** True only on the step the button went down. */
  use: boolean;
}

export interface Item {
  type: keyof typeof TUNING.items;
  weight: number;
  x: number;
  y: number;
  carried: boolean;
  /** Drops left before it breaks. */
  health: number;
  /** Seconds left in the air after being dropped, and where it was let go. */
  air: number;
  fromX: number;
  fromY: number;
}

export type Cover = 'hidden' | 'exposed' | 'seen';

export interface Player {
  x: number; y: number;
  vx: number; vy: number;
  facing: number;
  crouched: boolean;
  /** Distance walked, which drives the walk cycle so the feet never slide. */
  walked: number;
  /** Speed actually achieved after collisions. */
  speed: number;
  /** Seconds left of the lift, or 0. */
  lifting: number;
  /** How far the load is tipping: -1 over to his left, 0 steady, 1 over to his right. */
  tip: number;
  /** How deep the sand is underfoot, 0 on firm ground to 1. */
  sand: number;
  /** Seconds left on one knee after losing his balance, or 0. */
  stumbling: number;
  cover: Cover;
}

export interface Enemy {
  def: PatrolDef;
  /** The route he is on now. */
  route: PatrolPoint[];
  /** Man, then fading between the two and seeing nothing, then ghost. */
  form: 'man' | 'changing' | 'ghost';
  vision: Vision;
  /** Height he stands at: 0, or the top of his tower. */
  z: number;
  x: number; y: number;
  facing: number;
  walked: number;
  speed: number;
  /** Route stop he is walking to, or paused at. */
  target: number;
  lookIndex: number;
  lookLeft: number;
  suspicion: number;
  sees: boolean;
  /** Where he heard something, and how much longer he will look that way. */
  heard: { x: number; y: number; left: number } | null;
}

/** Down low, by choice or not. This is both how he is drawn and how tall he is to an enemy. */
export const isLow = (p: Player): boolean => p.crouched || p.lifting > 0 || p.stumbling > 0;

export type Phase = 'playing' | 'caught' | 'broken' | 'finished';

export interface GameState {
  phase: Phase;
  time: number;
  /** Seconds since the phase last changed. */
  phaseTime: number;
  player: Player;
  enemies: Enemy[];
  items: Item[];
  /** True from the moment the crate is first lifted. */
  nightfall: boolean;
  /** 0 in the last sunlight, 1 in full dark. */
  night: number;
  /** Seconds since the title came up over the road, or -1 before that. */
  title: number;
  /** How many times something has hit the ground, and where and how long ago the last one was. */
  drops: number;
  noise: { x: number; y: number; age: number } | null;
  /** Index of the enemy who caught him, or -1. */
  caughtBy: number;
}

export function carriedWeight(items: Item[]): number {
  let kg = 0;
  for (const i of items) if (i.carried) kg += i.weight;
  return kg;
}

/** Movement multiplier for a total load in kilograms. */
export function loadFactor(kg: number): number {
  return Math.max(TUNING.weight.minFactor, 1 / (1 + kg / TUNING.weight.halfSpeedLoad));
}

function turnToward(from: number, to: number, max: number): number {
  const d = angleDiff(from, to);
  return Math.abs(d) <= max ? to : from + Math.sign(d) * max;
}

export function createEnemy(def: PatrolDef): Enemy {
  const first = def.route[0], next = def.route[1 % def.route.length];
  return {
    def, route: def.route, form: 'man', x: first.x, y: first.y,
    vision: def.scout ? SCOUT_VISION : GROUND_VISION,
    z: def.scout ? TUNING.scout.towerHeight : 0,
    facing: first.look ? first.look[0].angle * DEG : Math.atan2(next.y - first.y, next.x - first.x),
    walked: 0, speed: 0, target: 0,
    lookIndex: 0, lookLeft: first.look ? first.look[0].hold : 0,
    suspicion: 0, sees: false, heard: null,
  };
}

/** Walks the route: go to the stop, look each way in turn, move on. */
export function stepPatrol(e: Enemy, dt: number): void {
  const { turnRate } = TUNING.enemy;
  const walkSpeed = e.form === 'ghost' ? TUNING.ghost.speed : TUNING.enemy.walkSpeed;
  const { lookTurnRate } = e.def.scout ? TUNING.scout : TUNING.enemy;
  const stop = e.route[e.target];
  const dx = stop.x - e.x, dy = stop.y - e.y;
  const dist = Math.hypot(dx, dy);
  e.speed = 0;
  if (dist > 1e-6) {
    const want = Math.atan2(dy, dx);
    e.facing = turnToward(e.facing, want, turnRate * DEG * dt);
    // Turn on the spot first, then set off.
    if (Math.abs(angleDiff(e.facing, want)) > 25 * DEG) return;
    const move = Math.min(dist, walkSpeed * dt);
    e.x += (dx / dist) * move;
    e.y += (dy / dist) * move;
    e.walked += move;
    e.speed = move / dt;
    if (move === dist) {
      e.x = stop.x;
      e.y = stop.y;
      e.lookIndex = 0;
      e.lookLeft = stop.look ? stop.look[0].hold : 0;
    }
    return;
  }
  const look = stop.look?.[e.lookIndex];
  if (look) {
    e.facing = turnToward(e.facing, look.angle * DEG, lookTurnRate * DEG * dt);
    if (Math.abs(angleDiff(e.facing, look.angle * DEG)) < 1e-6) e.lookLeft -= dt;
    if (e.lookLeft > 0) return;
    e.lookIndex++;
    const next = stop.look?.[e.lookIndex];
    if (next) {
      e.lookLeft = next.hold;
      return;
    }
  }
  e.target = (e.target + 1) % e.route.length;
}

/** Advances dusk by one step and changes whoever is due to change. Returns the new darkness. */
export function stepNight(night: number, enemies: Enemy[], dt: number): number {
  const next = Math.min(1, night + dt / TUNING.night.duskTime);
  for (const e of enemies) {
    if (!e.def.ghostRoute || e.form === 'ghost') continue;
    e.form = 'changing';
    e.speed = 0;
    e.suspicion = 0;
    e.sees = false;
    e.heard = null;
    if (next < 1) continue;
    e.form = 'ghost';
    e.vision = GHOST_VISION;
    e.route = e.def.ghostRoute;
    e.target = e.lookIndex = 0;
  }
  return next;
}

export class Game {
  readonly level: LevelDef;
  readonly solids: Solid[];
  state: GameState;

  constructor(level: LevelDef) {
    this.level = level;
    this.solids = buildSolids(level);
    this.state = this.fresh();
  }

  private fresh(): GameState {
    const { start } = this.level;
    return {
      phase: 'playing', time: 0, phaseTime: 0, caughtBy: -1, nightfall: false, night: 0, title: -1, drops: 0, noise: null,
      player: {
        x: start.x, y: start.y, vx: 0, vy: 0, facing: start.facing * DEG,
        crouched: false, walked: 0, speed: 0, lifting: 0, tip: 0, sand: 0, stumbling: 0, cover: 'hidden',
      },
      enemies: this.level.patrols.map(createEnemy),
      items: this.level.items.map((i) => ({
        type: i.type, x: i.x, y: i.y, carried: false, air: 0, fromX: i.x, fromY: i.y, weight: TUNING.items[i.type].weight, health: TUNING.items[i.type].health,
      })),
    };
  }

  reset(): void {
    this.state = this.fresh();
  }

  /** The item he could pick up right now, if any. */
  itemInReach(): Item | null {
    const { player, items } = this.state;
    if (player.lifting > 0 || player.stumbling > 0) return null;
    for (const i of items) {
      if (!i.carried && i.air <= 0 && Math.hypot(i.x - player.x, i.y - player.y) <= TUNING.player.reach) return i;
    }
    return null;
  }

  step(c: Controls, dt: number): void {
    const s = this.state;
    s.phaseTime += dt;
    if (s.noise) s.noise.age += dt;
    if (s.phase !== 'playing') {
      s.player.speed = 0;
      s.player.lifting = Math.max(0, s.player.lifting - dt);
      for (const e of s.enemies) e.speed = 0;
      return;
    }
    s.time += dt;
    if (s.nightfall && s.night < 1) s.night = stepNight(s.night, s.enemies, dt);
    this.stepPlayer(c, dt);
    if (s.title >= 0) s.title += dt;
    else if (s.player.y > this.level.road.titleAt && carriedWeight(s.items) > 0) s.title = 0;
    this.stepItems(dt);
    if (s.phase !== 'playing') return;
    this.stepEnemies(dt);
    if (s.phase !== 'playing') return;
    const { exit } = this.level, p = s.player;
    if (s.items.every((i) => i.carried) && p.lifting <= 0 &&
      p.x > exit.x0 && p.x < exit.x1 && p.y > exit.y0 && p.y < exit.y1) {
      s.phase = 'finished';
      s.phaseTime = 0;
      // He stoops and sets it down on the shelter's side.
      p.lifting = TUNING.player.liftTime;
      p.facing = Math.PI;
      p.vx = p.vy = p.tip = 0;
      for (const i of s.items) Object.assign(i, { carried: false, x: Math.max(exit.x0 - 0.35, p.x - 0.8), y: p.y });
    }
  }

  private stepPlayer(c: Controls, dt: number): void {
    const T = TUNING.player;
    const p = this.state.player;
    const kg = carriedWeight(this.state.items);
    const D = TUNING.dunes;
    const z = sandHeight(this.level, p.x, p.y);
    p.sand = Math.min(1, z / D.deep);
    let factor = loadFactor(kg);
    const faced = p.facing;

    const item = c.use ? this.itemInReach() : null;
    if (item) {
      item.carried = true;
      this.state.nightfall = true;
      p.lifting = T.liftTime;
      p.facing = Math.atan2(item.y - p.y, item.x - p.x);
    }
    p.lifting = Math.max(0, p.lifting - dt);
    p.stumbling = Math.max(0, p.stumbling - dt);
    p.crouched = c.crouch;

    // Screen axes in world space: right is (+x, -y), down is (+x, +y).
    const sx = Number(c.right) - Number(c.left), sy = Number(c.down) - Number(c.up);
    let wx = sx + sy, wy = sy - sx;
    const len = Math.hypot(wx, wy);
    const moving = len > 0 && p.lifting <= 0 && p.stumbling <= 0;
    if (moving && p.sand > 0) {
      const slope = (sandHeight(this.level, p.x + (wx / len) * 0.3, p.y + (wy / len) * 0.3) - z) / 0.3;
      factor *= (1 - D.drag * p.sand) * (1 - D.climb * Math.max(0, slope));
    }
    const top = (p.crouched ? T.crouchSpeed : T.walkSpeed) * factor;
    if (moving) {
      wx = (wx / len) * top;
      wy = (wy / len) * top;
      p.facing = turnToward(p.facing, Math.atan2(wy, wx), 900 * DEG * dt);
    } else {
      wx = wy = 0;
    }
    // Velocity closes on the target at a fixed rate. A load makes starting and stopping slower too.
    const rate = ((T.walkSpeed * factor) / (moving ? T.accelTime : T.stopTime)) * factor;
    const dvx = wx - p.vx, dvy = wy - p.vy, dv = Math.hypot(dvx, dvy);
    const k = dv > 0 ? Math.min(1, (rate * dt) / dv) : 0;
    p.vx += dvx * k;
    p.vy += dvy * k;

    const ox = p.x, oy = p.y;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    resolveCircle(p, T.radius, this.solids, this.level);
    const mx = p.x - ox, my = p.y - oy;
    const moved = Math.hypot(mx, my);
    p.speed = moved / dt;
    p.walked += moved;
    // Lose whatever speed went into the wall, keep what slid along it.
    p.vx = mx / dt;
    p.vy = my / dt;

    if (kg > 0 && p.lifting <= 0 && p.stumbling <= 0) {
      this.balance(c, kg, angleDiff(faced, p.facing), p.speed / (T.walkSpeed * factor), dt);
    }
  }

  /** The load as an upside-down pendulum on his back. `turned` is positive to his right. */
  private balance(c: Controls, kg: number, turned: number, pace: number, dt: number): void {
    const B = TUNING.balance, p = this.state.player;
    const load = kg / B.referenceLoad;
    // Turning left throws the weight to the right, and the other way round.
    p.tip -= (turned / (Math.PI / 2)) * B.tipPerQuarterTurn * load * pace * (p.crouched ? B.crouchFactor : 1);
    p.tip += (Number(c.leanRight) - Number(c.leanLeft)) * B.leanRate * dt;
    // Sand gives way under one foot, then the other.
    p.tip += Math.sin(p.walked * 2.3) * Math.cos(p.walked * 0.7) * TUNING.dunes.sway * p.sand * load * Math.min(1, pace) * dt;
    const size = Math.abs(p.tip);
    const settle = pace < 0.05 ? B.settleRate : B.settleRate * (1 - TUNING.dunes.unsteady * p.sand);
    if (size <= B.steadyZone || pace < 0.05) p.tip -= Math.sign(p.tip) * Math.min(size, settle * dt);
    else p.tip += p.tip * B.growth * load * Math.min(1, pace) * dt;
    if (Math.abs(p.tip) >= 1) {
      this.dropLoad(Math.sign(p.tip));
      p.tip = 0;
      p.stumbling = B.stumbleTime;
      p.vx = p.vy = 0;
    }
  }

  /** Throws everything he carries off to one side (1 is his right), to somewhere he can walk to. */
  private dropLoad(side: number): void {
    const { throwDistance, throwTime } = TUNING.balance, { player: p, items } = this.state;
    let best = { x: p.x, y: p.y, d: -1 };
    // Slightly ahead on the side he falls to. If something is in the way there, the next best way.
    for (const turn of [70, 100, 40, 130, 10, 160, -30, -70, -110, -150]) {
      const a = p.facing + side * turn * DEG;
      let d = 0;
      // Room for the man himself all the way, so it can never land out of his reach.
      while (d < throwDistance && isFree(p.x + Math.cos(a) * (d + 0.05), p.y + Math.sin(a) * (d + 0.05), TUNING.player.radius, this.solids, this.level)) d += 0.05;
      if (d > best.d + 0.01) best = { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, d };
      if (d >= throwDistance * 0.7) break;
    }
    for (const i of items) {
      if (!i.carried) continue;
      Object.assign(i, { carried: false, air: throwTime, fromX: p.x, fromY: p.y, x: best.x, y: best.y });
    }
  }

  /** Brings thrown things down. Landing costs them health and is heard all around. */
  private stepItems(dt: number): void {
    const s = this.state;
    for (const i of s.items) {
      if (i.air <= 0) continue;
      i.air = Math.max(0, i.air - dt);
      if (i.air > 0) continue;
      i.health--;
      s.drops++;
      s.noise = { x: i.x, y: i.y, age: 0 };
      for (const e of s.enemies) {
        if (e.form === 'changing' || Math.hypot(e.x - i.x, e.y - i.y) > TUNING.noise.radius) continue;
        e.heard = { x: i.x, y: i.y, left: TUNING.noise.listenTime };
      }
      if (i.health <= 0) {
        s.phase = 'broken';
        s.phaseTime = 0;
      }
    }
  }

  private stepEnemies(dt: number): void {
    const s = this.state, p = s.player;
    const { trackTurnRate } = TUNING.enemy;
    const S = TUNING.suspicion;
    const height = isLow(p) ? TUNING.player.crouchHeight : TUNING.player.standHeight;
    let exposed = false, seen = false;
    s.enemies.forEach((e, index) => {
      if (e.form === 'changing') return;
      const dist = Math.hypot(p.x - e.x, p.y - e.y);
      const { range } = e.vision;
      const line = dist <= range && hasLine(e, p.x, p.y, height, this.solids);
      e.sees = line && inCone(e, p.x, p.y);
      exposed ||= line;
      seen ||= e.sees;
      if (e.sees) {
        const far = Math.min(1, dist / range);
        e.suspicion += dt / (S.fillTimeNear + (S.fillTimeFar - S.fillTimeNear) * far);
      } else {
        e.suspicion = Math.max(0, e.suspicion - dt / S.drainTime);
      }
      if (e.suspicion >= S.noticeAt) {
        e.speed = 0;
        if (e.sees) e.facing = turnToward(e.facing, Math.atan2(p.y - e.y, p.x - e.x), trackTurnRate * DEG * dt);
      } else if (e.heard) {
        e.speed = 0;
        const want = Math.atan2(e.heard.y - e.y, e.heard.x - e.x);
        e.facing = turnToward(e.facing, want, TUNING.noise.turnRate * DEG * dt);
        if (Math.abs(angleDiff(e.facing, want)) < 0.01) e.heard.left -= dt;
        if (e.heard.left <= 0) e.heard = null;
      } else {
        stepPatrol(e, dt);
      }
      if (e.suspicion >= 1 && s.phase === 'playing') {
        e.suspicion = 1;
        s.phase = 'caught';
        s.phaseTime = 0;
        s.caughtBy = index;
        p.vx = p.vy = 0;
      }
    });
    p.cover = seen ? 'seen' : exposed ? 'exposed' : 'hidden';
  }
}
