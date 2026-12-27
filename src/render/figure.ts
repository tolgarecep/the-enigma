import { isoX, isoY, SUN } from './iso.ts';
import { MAT, RAMP_TABLE, C, type Material } from './palette.ts';
import { GBuffer, Mesh } from './raster.ts';

/**
 * People are posed as small 3D figures, then baked down to palette sprites: rendered at triple
 * size, reduced by majority vote per pixel, stepped onto the material ramps and outlined.
 * Every direction and frame therefore shares one design and one sun.
 *
 * Local axes: f forward, r to his right, u up.
 */

type V3 = [number, number, number];

export interface Look {
  kind: 'man' | 0 | 1 | 2 | 3;
  crouched: boolean;
  /** Something heavy is strapped to the pack. */
  loaded: boolean;
  /** How far the load leans, in steps from -2 (his left) to 2 (his right). */
  tilt?: number;
  /** Without his pack. */
  bare?: boolean;
  /** Head hanging, sitting down, or hanging from a bar by his hands. */
  pose?: 'tired' | 'sit' | 'hang';
}

/** Ground covered by one full walk cycle (two steps). Feet stay planted because of this. */
export function strideLength(l: Look): number {
  if (l.kind !== 'man') return 1.1;
  return l.crouched ? 0.95 : l.loaded ? 1.3 : 1.6;
}

export const WALK_FRAMES = 16;
export const IDLE_FRAMES = 4;

export interface Sprite {
  /** Offset of the top-left pixel from the figure's ground point. */
  x: number; y: number; w: number; h: number;
  /** Palette indices in sunlight and in shadow. 255 is empty. */
  lit: Uint8Array;
  shade: Uint8Array;
  /** Depth relative to the ground point, and height above the ground. */
  depth: Float32Array;
  z: Float32Array;
  /** Silhouette cast on flat ground by the sun, 1 = shadowed. */
  cast: { x: number; y: number; w: number; h: number; bits: Uint8Array };
}

class Rig {
  readonly mesh = new Mesh();
  private readonly cos: number;
  private readonly sin: number;
  /** Torso frame: hip position and forward lean. */
  hip: V3 = [0, 0, 0];
  private lc = 1;
  private ls = 0;
  /** Sideways lean, about the hips. */
  private rc = 1;
  private rs = 0;

  constructor(facing: number) {
    this.cos = Math.cos(facing);
    this.sin = Math.sin(facing);
  }
  setTorso(hip: V3, lean: number, roll: number): void {
    this.rc = Math.cos(roll);
    this.rs = Math.sin(roll);
    this.hip = hip;
    this.lc = Math.cos(lean);
    this.ls = Math.sin(lean);
  }
  /** Torso coordinates (measured from the hip) to body coordinates. */
  torso(f: number, r: number, u: number): V3 {
    [r, u] = [r * this.rc + u * this.rs, u * this.rc - r * this.rs];
    return [this.hip[0] + f * this.lc + u * this.ls, this.hip[1] + r, this.hip[2] + u * this.lc - f * this.ls];
  }
  world(p: V3): number[] {
    return [p[0] * this.cos - p[1] * this.sin, p[0] * this.sin + p[1] * this.cos, p[2]];
  }
  use(mat: Material, tag: number, back: Material | null = null): void {
    this.mesh.mat = MAT[mat];
    this.mesh.tag = tag;
    this.mesh.back = back ? MAT[back] : -1;
  }
  quad(a: V3, b: V3, c: V3, d: V3): void {
    this.mesh.quad(this.world(a), this.world(b), this.world(c), this.world(d));
  }
  /** Ellipsoid; `at` maps offsets so it can live in the torso frame. */
  ball(c: V3, rf: number, rr: number, ru: number): void {
    const N = 10, M = 6;
    const pt = (i: number, j: number): V3 => {
      const t = (i / N) * Math.PI * 2, p = (j / M - 0.5) * Math.PI;
      return [c[0] + Math.cos(t) * Math.cos(p) * rf, c[1] + Math.sin(t) * Math.cos(p) * rr, c[2] + Math.sin(p) * ru];
    };
    for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) this.quad(pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1));
  }
  /** Tapered limb with rounded ends. */
  limb(a: V3, ra: number, b: V3, rb: number): void {
    const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...d) || 1;
    const n: V3 = [d[0] / l, d[1] / l, d[2] / l];
    const h: V3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let e: V3 = [n[1] * h[2] - n[2] * h[1], n[2] * h[0] - n[0] * h[2], n[0] * h[1] - n[1] * h[0]];
    const el = Math.hypot(...e);
    e = [e[0] / el, e[1] / el, e[2] / el];
    const g: V3 = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
    const N = 8;
    const pt = (c: V3, r: number, i: number): V3 => {
      const t = (i / N) * Math.PI * 2, x = Math.cos(t) * r, y = Math.sin(t) * r;
      return [c[0] + e[0] * x + g[0] * y, c[1] + e[1] * x + g[1] * y, c[2] + e[2] * x + g[2] * y];
    };
    for (let i = 0; i < N; i++) this.quad(pt(a, ra, i), pt(a, ra, i + 1), pt(b, rb, i + 1), pt(b, rb, i));
    this.ball(a, ra, ra, ra);
    this.ball(b, rb, rb, rb);
  }
  /** Box in the torso frame, or in the body frame when `upright`. */
  box(f0: number, r0: number, u0: number, f1: number, r1: number, u1: number, upright = false): void {
    const P = (f: number, r: number, u: number) => this.world(upright ? [f, r * this.rc + u * this.rs, u * this.rc - r * this.rs] : this.torso(f, r, u));
    this.mesh.hexa([
      P(f0, r0, u0), P(f1, r0, u0), P(f1, r1, u0), P(f0, r1, u0),
      P(f0, r0, u1), P(f1, r0, u1), P(f1, r1, u1), P(f0, r1, u1),
    ]);
  }
}

/** Middle joint of a two-part limb, bent toward `pole`. */
function joint(a: V3, b: V3, l1: number, l2: number, pole: V3): V3 {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = Math.min(Math.hypot(...d), (l1 + l2) * 0.999) || 1e-3;
  const n = d.map((v) => v / (Math.hypot(...d) || 1)) as V3;
  const x = (l1 * l1 - l2 * l2 + l * l) / (2 * l);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const dot = pole[0] * n[0] + pole[1] * n[1] + pole[2] * n[2];
  const p: V3 = [pole[0] - n[0] * dot, pole[1] - n[1] * dot, pole[2] - n[2] * dot];
  const pl = Math.hypot(...p) || 1;
  return [a[0] + n[0] * x + (p[0] / pl) * h, a[1] + n[1] * x + (p[1] / pl) * h, a[2] + n[2] * x + (p[2] / pl) * h];
}

/** Foot position through a cycle: planted and drifting back at body speed, then swung forward. */
function foot(p: number, stride: number, lift: number): [number, number] {
  p -= Math.floor(p);
  if (p < 0.5) return [stride / 4 - stride * p, 0];
  const q = (p - 0.5) * 2, s = q * q * (3 - 2 * q);
  return [-stride / 4 + (stride / 2) * s, Math.sin(q * Math.PI) * lift];
}

function pose(look: Look, facing: number, moving: boolean, frame: number): Mesh {
  const rig = new Rig(facing);
  const man = look.kind === 'man';
  const { crouched, loaded } = look;
  const stride = strideLength(look);
  const p = moving ? frame / WALK_FRAMES : 0;
  const sway = Math.sin((moving ? p * 2 : frame / IDLE_FRAMES) * Math.PI * 2);
  const TAU = Math.PI * 2;
  const tired = look.pose === 'tired', sit = look.pose === 'sit', hang = look.pose === 'hang';

  // --- Feet and hips ---
  const lift = crouched ? 0.1 : man ? 0.17 : 0.13;
  const fl = moving ? foot(p, stride, lift) : sit ? [0.44, 0] : hang ? [-0.02 + sway * 0.02, 0.02] : [crouched ? 0.2 : 0.05, 0];
  const fr = moving ? foot(p + 0.5, stride, lift) : sit ? [0.36, 0] : hang ? [-0.12 + sway * 0.03, 0.06] : [crouched ? -0.2 : -0.05, 0];
  const bob = moving ? Math.cos(p * TAU * 2) * (crouched ? 0.012 : loaded ? 0.035 : 0.028) : 0;
  const hipZ = (sit ? 0.56 : hang ? 0.94 : crouched ? 0.37 : loaded ? 0.86 : 0.9) - bob - (moving ? 0 : sway * 0.006);
  const hipF = crouched ? -0.2 : loaded ? -0.08 : -0.01;
  const lean = sit ? 0.6 + sway * 0.02 : tired ? 0.36 + sway * 0.02 : crouched ? 0.92 : moving ? (loaded ? 0.3 : 0.12) : loaded ? 0.2 : 0.02;
  rig.setTorso([hipF, moving ? Math.sin(p * TAU) * 0.015 : 0, hipZ], lean, (look.tilt ?? 0) * (crouched ? 0.12 : 0.17));
  const spread = crouched ? 0.14 : 0.1;

  const legs: [number, number[]][] = [[-1, fl], [1, fr]];
  const knees: V3[] = [];
  for (const [side, ft] of legs) {
    const hip: V3 = [hipF, side * 0.09, hipZ];
    const ankle: V3 = [ft[0] - 0.03, side * spread, 0.09 + ft[1]];
    const knee = joint(hip, ankle, 0.43, 0.42, [1, side * (crouched ? 0.5 : 0.1), 0.1]);
    knees.push(knee);
    rig.use('trousers', 1 + side);
    rig.limb(hip, 0.1, knee, 0.082);
    rig.limb(knee, 0.08, ankle, 0.068);
    rig.use('boot', 5 + side);
    rig.limb([ankle[0], ankle[1], ankle[2] + 0.12], 0.08, ankle, 0.08);
    const toe = ft[1] > 0.02 ? -0.02 : 0;
    rig.limb([ankle[0], ankle[1], ankle[2] - 0.02], 0.075, [ankle[0] + 0.15, ankle[1], ankle[2] - 0.03 + toe], 0.062);
  }

  // --- Coat: rings from the shoulders down, opened at the front, hem driven by the legs ---
  const cloth: Material = man ? 'coat' : (['jacketA', 'jacketB', 'jacketC', 'jacketB'] as const)[look.kind as number];
  const lining: Material = man ? 'coatIn' : cloth;
  const hemZ = crouched ? 0.07 : man ? 0.3 : look.kind === 1 ? 0.5 : 0.68;
  const flare = man ? (crouched ? 0.12 : 0.125) : look.kind === 1 ? 0.09 : 0.03;
  const N = 20;
  interface Ring { at(t: number): V3 }
  const rings: Ring[] = [];
  // [height above hip, half width, half depth]
  const upper: [number, number, number][] = [
    [0.62, 0.1, 0.09], [0.57, 0.21, 0.13], [0.5, 0.27, 0.16], [0.36, 0.255, 0.175], [0.17, 0.205, 0.16], [0, 0.235, 0.185],
  ];
  for (const [u, rr, rf] of upper) {
    rings.push({ at: (t) => rig.torso(Math.cos(t) * rf, Math.sin(t) * rr, u) });
  }
  const LOW = 5;
  for (let i = 1; i <= LOW; i++) {
    const k = i / LOW;
    rings.push({
      at: (t) => {
        const c = Math.cos(t), s = Math.sin(t);
        const rr = 0.235 + flare * k + (crouched ? 0.05 * k : 0);
        const rf = 0.185 + (flare + 0.03) * k + (crouched ? 0.1 * k : 0);
        let f = hipF + c * rf, r = s * rr;
        let z = hipZ + (hemZ - hipZ) * k;
        if (moving) {
          // The cloth trails behind, and swings across with each step a beat late.
          const loose = man ? 1 : 0.4;
          f -= k * k * (crouched ? 0.05 : 0.12) * loose;
          r += Math.sin(p * TAU - k * 1.6) * 0.055 * k * loose;
          if (c < 0) {
            f += c * k * k * 0.09 * loose * (1 + 0.8 * Math.sin(p * TAU * 2 - k * 2.2 + s * 1.5));
            z += -c * k * k * 0.05 * loose * (1 + Math.sin(p * TAU * 2 - k * 2 + s * 2));
          }
        } else {
          f += Math.sin((frame / IDLE_FRAMES) * TAU - k * 2) * 0.018 * k;
          r += Math.sin((frame / IDLE_FRAMES) * TAU - k * 1.5 + s) * 0.02 * k;
        }
        // Knees and shins push the cloth out from inside.
        for (let j = 0; j < 2; j++) {
          const side = j ? 1 : -1;
          const w = Math.max(0, Math.min(1, 0.5 + s * side * 1.4));
          const [ff] = legs[j][1];
          const reach = knees[j][2] > z ? knees[j][0] + (ff - knees[j][0]) * Math.min(1, (knees[j][2] - z) / 0.42)
            : hipF + (knees[j][0] - hipF) * Math.min(1, (hipZ - z) / Math.max(0.05, hipZ - knees[j][2]));
          if (c > 0) f = Math.max(f, f + (reach + 0.11 - f) * w * c);
          else f = Math.min(f, f + (reach - 0.13 - f) * w * -c);
        }
        return [f, r, z];
      },
    });
  }
  rig.use(cloth, 10, lining);
  for (let j = 0; j + 1 < rings.length; j++) {
    const k = Math.max(0, j - upper.length + 1) / LOW;
    // Front opening widens toward the hem; the back has a riding vent.
    const open = man || look.kind === 1 ? 0.12 + k * 0.42 : 0;
    const vent = man && k > 0.35 ? (k - 0.35) * 0.3 : 0;
    const ta = (i: number, half: number, ven: number) => {
      const a = (i / N) * TAU;
      if (a <= Math.PI) return half + (a / Math.PI) * (Math.PI - half - ven);
      return Math.PI + ven + ((a - Math.PI) / Math.PI) * (Math.PI - half - ven);
    };
    const below = j >= upper.length - 2;
    const o0 = below ? Math.max(0, open - 0.09) : 0, o1 = below ? open : 0;
    for (let i = 0; i < N; i++) {
      const a0 = i === N / 2 && vent ? Math.PI + vent : ta(i, o0, vent);
      rig.quad(rings[j + 1].at(i === N / 2 && vent ? Math.PI + vent : ta(i, o1, vent)), rings[j + 1].at(ta(i + 1, o1, vent)),
        rings[j].at(ta(i + 1, o0, vent)), rings[j].at(a0));
    }
  }

  // --- Head ---
  const headU = crouched ? 0.7 : 0.8;
  const head = tired || sit ? rig.torso(0.12, 0, 0.74) : rig.torso(crouched ? 0.02 : 0.03, 0, headU);
  if (!crouched && loaded) head[0] += 0.03;
  rig.use("skin", 20);
  rig.ball(head, 0.125, 0.115, 0.15);
  rig.ball([head[0] + 0.12, head[1], head[2] - 0.02], 0.035, 0.03, 0.045);
  if (man) {
    // Swept-back hair and a short beard.
    rig.use('hair', 21);
    rig.ball([head[0] - 0.045, head[1], head[2] + 0.05], 0.135, 0.14, 0.135);
    rig.ball([head[0] - 0.1, head[1], head[2] - 0.03], 0.08, 0.115, 0.13);
    rig.ball([head[0] + 0.055, head[1], head[2] - 0.115], 0.075, 0.08, 0.05);
    // Turned-up collar, open at the throat.
    rig.use('coat', 22, 'coatIn');
    const col = (t: number, k: number): V3 => rig.torso(Math.cos(t) * (0.125 + k * 0.045) + 0.0, Math.sin(t) * (0.14 + k * 0.05), 0.55 + k * (0.15 - 0.04 * Math.cos(t)));
    for (let i = 0; i < 12; i++) {
      const t0 = 0.55 + (i / 12) * (TAU - 1.1), t1 = 0.55 + ((i + 1) / 12) * (TAU - 1.1);
      rig.quad(col(t0, 0), col(t1, 0), col(t1, 1), col(t0, 1));
    }
    rig.use('belt', 23);
    for (let i = 0; i < 16; i++) {
      const t0 = (i / 16) * TAU, t1 = ((i + 1) / 16) * TAU;
      const b = (t: number, u: number) => rig.torso(Math.cos(t) * 0.178, Math.sin(t) * 0.222, u);
      rig.quad(b(t0, 0.12), b(t1, 0.12), b(t1, 0.2), b(t0, 0.2));
    }
  } else if (look.kind === 0 || look.kind === 3) {
    rig.use('hood', 21);
    rig.ball([head[0] - 0.05, head[1], head[2] + 0.03], 0.15, 0.155, 0.17);
    rig.ball([head[0] - 0.09, head[1], head[2] - 0.12], 0.14, 0.18, 0.1);
    rig.use('hood', 22);
    rig.ball([head[0] + 0.05, head[1], head[2] - 0.13], 0.1, 0.12, 0.07);
  } else if (look.kind === 1) {
    rig.use('hood', 21);
    rig.ball([head[0] - 0.02, head[1], head[2] + 0.085], 0.14, 0.14, 0.1);
    rig.ball([head[0] - 0.01, head[1], head[2] - 0.15], 0.16, 0.18, 0.07);
    // Scarf tail down the back.
    rig.limb(rig.torso(-0.15, 0.08, 0.55), 0.05, rig.torso(-0.23 + sway * 0.02, 0.1 + sway * 0.03, 0.2), 0.045);
  } else {
    rig.use('hair', 21);
    rig.ball([head[0] - 0.05, head[1], head[2] + 0.06], 0.125, 0.13, 0.12);
    rig.use('hood', 22);
    rig.ball([head[0] + 0.02, head[1], head[2] - 0.08], 0.125, 0.13, 0.08);
    rig.ball([head[0] - 0.02, head[1], head[2] - 0.16], 0.15, 0.17, 0.06);
  }

  // --- Arms ---
  const swing = moving ? Math.cos(p * TAU) * (crouched ? 0.1 : man ? 0.24 : 0.18) : 0;
  const hands: V3[] = [];
  for (const side of [-1, 1]) {
    const sh = rig.torso(0, side * 0.27, 0.48);
    let hand: V3;
    if (hang) hand = rig.torso(0.03, side * 0.2, 1.0);
    else if (sit) hand = [0.3, side * 0.13, 0.6];
    else if (man && loaded) hand = rig.torso(0.2, side * 0.17, 0.3);
    else if (crouched) hand = [sh[0] + 0.16 + side * swing, side * 0.24, 0.32];
    else hand = [sh[0] + 0.06 + side * swing, side * (0.33 + (man ? 0 : 0.02)), sh[2] - 0.5 + Math.abs(swing) * 0.25];
    // The scout holds field glasses to his eyes. Tool arms are held steadier.
    if (look.kind === 3) hand = [head[0] + 0.2, side * 0.09, head[2] - 0.02];
    else if (!man && side === 1) hand = [sh[0] + 0.2 + swing * 0.3, 0.3, sh[2] - 0.34];
    const elbow = joint(sh, hand, 0.29, 0.29, [-0.8, side * 0.9, -0.2]);
    rig.use(cloth, 30 + side);
    rig.limb(sh, 0.09, elbow, 0.078);
    rig.limb(elbow, 0.078, [hand[0], hand[1], hand[2] + 0.03], 0.068);
    rig.use('skin', 33 + side);
    rig.ball(hand, 0.055, 0.055, 0.06);
    hands.push(hand);
  }

  if (man && look.bare) return rig.mesh;
  if (man) {
    // --- Pack ---
    const d = crouched ? -0.1 : 0;
    rig.use('packDark', 40);
    rig.box(-0.44, -0.22, d + 0.0, -0.15, 0.22, d + 0.56);
    rig.use('pack', 41);
    rig.box(-0.47, -0.235, d + 0.36, -0.15, 0.235, d + 0.6);
    rig.box(-0.5, -0.13, d + 0.05, -0.43, 0.13, d + 0.26);
    rig.use('belt', 42);
    for (const s of [-1, 1]) {
      rig.box(-0.485, s * 0.15 - 0.022, d + 0.24, -0.46, s * 0.15 + 0.022, d + 0.5);
      // Shoulder straps down the chest.
      rig.use('pack', 43);
      rig.box(0.13, s * 0.15 - 0.03, 0.2, 0.19, s * 0.15 + 0.03, 0.5);
      rig.box(-0.18, s * 0.16 - 0.035, 0.5, 0.17, s * 0.16 + 0.035, 0.57);
      rig.use('belt', 42);
    }
    rig.use('roll', 44);
    const rollU = d + 0.68;
    if (!loaded) rig.limb(rig.torso(-0.31, -0.25, rollU), 0.095, rig.torso(-0.31, 0.25, rollU), 0.095);
    if (loaded) {
      // The crate rides high on the pack, or slung low behind it while he crouches.
      if (crouched) crateBoxes(rig, -0.56, 0.68, true);
      else crateBoxes(rig, -0.36, 0.9, false);
    }
  } else if (look.kind === 3) {
    rig.use('coatIn', 45);
    for (const s of [-1, 1]) rig.limb([head[0] + 0.12, s * 0.055, head[2] + 0.02], 0.045, [head[0] + 0.33, s * 0.065, head[2]], 0.06);
    rig.use('glass', 46);
    for (const s of [-1, 1]) rig.ball([head[0] + 0.38, s * 0.065, head[2]], 0.03, 0.045, 0.045);
  } else {
    const h = hands[1];
    rig.use(look.kind === 2 ? 'wood' : 'steel', 45);
    if (look.kind === 0) rig.limb([h[0] - 0.1, h[1], h[2] - 0.16], 0.032, [h[0] + 0.28, h[1] + 0.04, h[2] + 0.42], 0.036);
    else if (look.kind === 1) {
      rig.limb([h[0] - 0.05, h[1], h[2] + 0.1], 0.03, [h[0] + 0.12, h[1], h[2] - 0.42], 0.03);
      rig.limb([h[0] + 0.12, h[1], h[2] - 0.42], 0.03, [h[0] + 0.24, h[1], h[2] - 0.4], 0.03);
    } else {
      // Shovel over the shoulder.
      const e: V3 = [h[0] - 0.62, h[1] - 0.04, h[2] + 0.72];
      rig.limb([h[0] + 0.12, h[1], h[2] - 0.12], 0.03, e, 0.03);
      rig.use('steel', 46);
      rig.limb(e, 0.05, [e[0] - 0.13, e[1], e[2] + 0.15], 0.085);
    }
    // Satchel on the hip.
    rig.use('packDark', 47);
    rig.box(-0.2, -0.36, -0.12, 0.06, -0.22, 0.1);
  }
  return rig.mesh;
}

/** The supply crate, centred at (f, u). Shared by the one on his back and the one on the floor. */
function crateBoxes(rig: Rig, f: number, u: number, upright: boolean): void {
  const hf = 0.25, hr = 0.34, hu = 0.21;
  rig.use('crate', 50);
  rig.box(f - hf, -hr, u - hu, f + hf, hr, u + hu, upright);
  rig.use('crateBand', 51);
  const e = 0.018;
  for (const s of [-1, 1]) {
    const c = s * (hr - 0.05);
    rig.box(f - hf - e, c - 0.05, u - hu - e, f + hf + e, c + 0.05, u + hu + e, upright);
  }
  // White relief marking on every upright face.
  rig.use('crateMark', 52);
  rig.box(f - hf - e, -0.13, u - 0.045, f + hf + e, 0.13, u + 0.045, upright);
  rig.box(f - hf - e, -0.045, u - 0.13, f + hf + e, 0.045, u + 0.13, upright);
  rig.box(f - 0.11, -hr - e, u - 0.045, f + 0.11, hr + e, u + 0.045, upright);
  rig.box(f - 0.04, -hr - e, u - 0.12, f + 0.04, hr + e, u + 0.12, upright);
}

// --- Baking -------------------------------------------------------------------------------------

const SS = 3;
const SW = 76, SH = 84, AX = 38, AY = 62;
const big = new GBuffer(-AX * SS, -AY * SS, SW * SS, SH * SS);
const CW = 150, CH = 90, CX = 30, CY = 30;
const castBuf = new GBuffer(-CX, -CY, CW, CH);

function bake(mesh: Mesh): Sprite {
  big.depth.fill(-1e9);
  big.draw(mesh, SS);
  const n = SW * SH;
  const mat = new Int16Array(n).fill(-1), tag = new Uint8Array(n);
  const depth = new Float32Array(n), z = new Float32Array(n);
  const litV = new Float32Array(n), shadeV = new Float32Array(n);
  const votes = new Map<number, number>();
  let bx0 = SW, by0 = SH, bx1 = 0, by1 = 0;
  for (let t = 0; t < mesh.tris.length; t += 3) {
    const px = isoX(mesh.tris[t], mesh.tris[t + 1]) + AX, py = isoY(mesh.tris[t], mesh.tris[t + 1], mesh.tris[t + 2]) + AY;
    bx0 = Math.min(bx0, px); bx1 = Math.max(bx1, px); by0 = Math.min(by0, py); by1 = Math.max(by1, py);
  }
  // One pixel is kept clear all round for the outline.
  bx0 = Math.max(1, Math.floor(bx0)); by0 = Math.max(1, Math.floor(by0));
  bx1 = Math.min(SW - 2, Math.floor(bx1)); by1 = Math.min(SH - 2, Math.floor(by1));
  for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
    votes.clear();
    let filled = 0, best = -1, bestN = 0;
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
      const k = (y * SS + j) * big.w + x * SS + i;
      if (big.depth[k] < -1e8) continue;
      filled++;
      const key = big.tag[k] * 256 + big.mat[k], c = (votes.get(key) ?? 0) + 1;
      votes.set(key, c);
      if (c > bestN) { bestN = c; best = key; }
    }
    if (filled < 4) continue;
    const o = y * SW + x;
    let d = 0, h = 0, a = 0, b = 0;
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
      const k = (y * SS + j) * big.w + x * SS + i;
      if (big.depth[k] < -1e8 || big.tag[k] * 256 + big.mat[k] !== best) continue;
      const nx = big.normal[k * 3] / 127, ny = big.normal[k * 3 + 1] / 127, nz = big.normal[k * 3 + 2] / 127;
      const sun = Math.max(0, nx * SUN.x + ny * SUN.y + nz * SUN.z);
      d += big.depth[k];
      h += big.z[k];
      a += 0.27 + 0.1 * nz + 0.56 * sun;
      // In shade only the sky lights him: brighter on top and slightly on the open (left) side.
      b += 0.25 + 0.15 * nz + 0.06 * (ny - nx);
    }
    mat[o] = best & 255;
    tag[o] = best >> 8;
    depth[o] = d / bestN;
    z[o] = h / bestN;
    litV[o] = a / bestN;
    shadeV[o] = b / bestN;
  }

  let x0 = SW, y0 = SH, x1 = 0, y1 = 0;
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) if (mat[y * SW + x] >= 0) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  x0--; y0--; x1++; y1++;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const s: Sprite = {
    x: x0 - AX, y: y0 - AY, w, h,
    lit: new Uint8Array(w * h).fill(255), shade: new Uint8Array(w * h).fill(255),
    depth: new Float32Array(w * h), z: new Float32Array(w * h),
    cast: castShadow(mesh),
  };
  const near = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = (y + y0) * SW + x + x0, o = y * w + x;
    if (mat[k] >= 0) {
      let a = Math.floor(litV[k] * 7);
      let b = Math.floor(shadeV[k] * 7);
      // Crease where another part of him passes in front, light rim on the side facing the sun.
      for (const [dx, dy] of near) {
        const q = k + dy * SW + dx;
        if (mat[q] >= 0 && tag[q] !== tag[k] && depth[q] > depth[k] + 0.13) { a--; b--; break; }
      }
      if (mat[k - 1] < 0) { a++; b++; }
      a = Math.max(0, Math.min(6, a));
      b = Math.max(0, Math.min(4, b));
      s.lit[o] = RAMP_TABLE[mat[k] * 8 + a];
      s.shade[o] = RAMP_TABLE[mat[k] * 8 + b];
      s.depth[o] = depth[k];
      s.z[o] = z[k];
    } else {
      for (const [dx, dy] of near) {
        const xx = x + x0 + dx, yy = y + y0 + dy;
        if (xx < 0 || yy < 0 || xx >= SW || yy >= SH) continue;
        const q = yy * SW + xx;
        if (mat[q] < 0) continue;
        s.lit[o] = s.shade[o] = C.outline;
        s.depth[o] = depth[q];
        s.z[o] = z[q];
        break;
      }
    }
  }
  return s;
}

/** Flattens the figure along the sunlight onto z = 0. */
function castShadow(m: Mesh): Sprite['cast'] {
  const flat = new Mesh();
  for (let t = 0; t < m.tris.length; t += 3) {
    const h = Math.max(0, m.tris[t + 2]) / SUN.z;
    flat.tris.push(m.tris[t] - SUN.x * h, m.tris[t + 1] - SUN.y * h, 0);
  }
  flat.triInfo = m.triInfo;
  castBuf.depth.fill(-1e9);
  castBuf.draw(flat);
  let x0 = CW, y0 = CH, x1 = 0, y1 = 0;
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) if (castBuf.depth[y * CW + x] > -1e8) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, bits = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) bits[y * w + x] = Number(castBuf.depth[(y + y0) * CW + x + x0] > -1e8);
  return { x: x0 - CX, y: y0 - CY, w, h, bits };
}

/** The crate standing on the ground. */
export function crateSprite(): Sprite {
  const rig = new Rig(Math.PI / 2);
  crateBoxes(rig, 0, 0.23, true);
  return bake(rig.mesh);
}

/** What is left of it after one drop too many. */
export function brokenCrateSprite(): Sprite {
  const rig = new Rig(Math.PI / 2);
  // The bottom still holds, with one side standing and the lid thrown clear.
  rig.use('crate', 50);
  rig.box(-0.3, -0.36, 0, 0.24, 0.34, 0.07, true);
  rig.box(-0.32, -0.34, 0.05, -0.25, 0.1, 0.34, true);
  rig.box(-0.32, 0.1, 0.05, -0.25, 0.3, 0.2, true);
  rig.use('crateBand', 51);
  rig.box(-0.34, -0.32, 0, -0.23, -0.22, 0.38, true);
  rig.box(0.16, 0.2, 0, 0.27, 0.3, 0.16, true);
  const planks: [V3, V3][] = [
    [[0.3, -0.5, 0.03], [0.62, 0.02, 0.05]], [[0.1, 0.42, 0.04], [0.5, 0.7, 0.04]],
    [[-0.5, 0.36, 0.04], [-0.12, 0.6, 0.06]], [[-0.1, -0.3, 0.1], [0.34, 0.1, 0.3]], [[-0.5, -0.62, 0.03], [-0.2, -0.46, 0.05]],
  ];
  planks.forEach(([a, b], i) => {
    rig.use('crate', 53 + i);
    rig.limb(a, 0.045, b, 0.035);
  });
  rig.use('crateMark', 52);
  rig.box(0.02, -0.12, 0.07, 0.12, 0.14, 0.11, true);
  return bake(rig.mesh);
}

/** His backpack on its own, slumped on the floor. */
export function packSprite(): Sprite {
  const rig = new Rig(Math.PI * 0.75);
  rig.use('packDark', 40);
  rig.box(-0.16, -0.23, 0, 0.16, 0.23, 0.5, true);
  rig.use('pack', 41);
  rig.box(-0.18, -0.245, 0.3, 0.18, 0.245, 0.55, true);
  rig.box(0.15, -0.13, 0.04, 0.23, 0.13, 0.24, true);
  rig.use('belt', 42);
  for (const s of [-1, 1]) rig.box(0.17, s * 0.15 - 0.022, 0.18, 0.2, s * 0.15 + 0.022, 0.46, true);
  rig.use('pack', 43);
  rig.limb([-0.17, -0.12, 0.46], 0.025, [-0.34, -0.1, 0.03], 0.025);
  rig.use('roll', 44);
  rig.limb([-0.02, -0.26, 0.62], 0.095, [0.02, 0.26, 0.62], 0.095);
  return bake(rig.mesh);
}

export const ROTOR_FRAMES = 4;
/** The carrier drone, with a bar slung under it. */
export function droneSprite(frame: number): Sprite {
  const rig = new Rig(Math.PI / 4);
  rig.use('steel', 60);
  rig.box(-0.34, -0.2, 0.06, 0.34, 0.2, 0.26, true);
  rig.use('coat', 61);
  rig.box(-0.2, -0.24, 0.02, 0.26, 0.24, 0.16, true);
  rig.use('glow', 62);
  rig.box(0.33, -0.09, 0.09, 0.38, 0.09, 0.16, true);
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const x = a * 0.56, y = b * 0.56, turn = (frame / ROTOR_FRAMES) * Math.PI * (a * b) + a;
    rig.use('coat', 63);
    rig.limb([a * 0.24, b * 0.14, 0.18], 0.04, [x, y, 0.24], 0.035);
    rig.use('steel', 64);
    rig.limb([x, y, 0.2], 0.055, [x, y, 0.34], 0.045);
    rig.use('metal', 65);
    for (const s of [-1, 1]) {
      const c = Math.cos(turn) * s, d = Math.sin(turn) * s;
      rig.quad([x - d * 0.035, y + c * 0.035, 0.37], [x + c * 0.36 - d * 0.05, y + d * 0.36 + c * 0.05, 0.38], [x + c * 0.36 + d * 0.05, y + d * 0.36 - c * 0.05, 0.36], [x + d * 0.035, y - c * 0.035, 0.36]);
    }
  }
  rig.use('belt', 66);
  for (const s of [-1, 1]) rig.limb([0, s * 0.18, 0.04], 0.018, [0, s * 0.27, -0.24], 0.018);
  rig.use('steel', 67);
  rig.limb([0, -0.32, -0.25], 0.03, [0, 0.32, -0.25], 0.03);
  return bake(rig.mesh);
}

// --- Sprite cache -------------------------------------------------------------------------------

const cache = new Map<string, Sprite>();

export function figureSprite(look: Look, facing: number, moving: boolean, frame: number): Sprite {
  const dir = ((Math.round(facing / (Math.PI / 4)) % 8) + 8) % 8;
  const key = `${look.kind}${look.crouched ? 'c' : 's'}${look.loaded ? 'l' : 'u'}t${look.tilt ?? 0}${look.bare ? 'b' : ''}${look.pose ?? ''}${dir}${moving ? 'w' : 'i'}${frame}`;
  let s = cache.get(key);
  if (!s) cache.set(key, (s = bake(pose(look, (dir * Math.PI) / 4, moving, frame))));
  return s;
}

/** Every sprite the game can ask for, as jobs, so loading can be spread over frames. */
export function* bakeAll(): Generator<void> {
  const looks: Look[] = [];
  for (const loaded of [false, true]) for (const crouched of [false, true]) looks.push({ kind: 'man', crouched, loaded });
  const tilted: Look[] = [];
  for (const tilt of [-1, 1, -2, 2]) for (const crouched of [false, true]) tilted.push({ kind: 'man', crouched, loaded: true, tilt });
  for (const kind of [0, 1, 2, 3] as const) looks.push({ kind, crouched: false, loaded: false });
  looks.push(...tilted);
  for (const l of looks) for (let d = 0; d < 8; d++) {
    // Scouts never leave their towers.
    if (l.kind !== 3) for (let f = 0; f < WALK_FRAMES; f++) { figureSprite(l, (d * Math.PI) / 4, true, f); yield; }
    for (let f = 0; f < IDLE_FRAMES; f++) { figureSprite(l, (d * Math.PI) / 4, false, f); yield; }
  }
}

