import { hash, noise } from './iso.ts';

/**
 * The two faces of the call screen. Each is a small sculpture in distance fields, looked at
 * straight on and kept as brightness only: the screen turns that into phosphor.
 */
export const PW = 104, PH = 122;

export interface Portrait {
  /** 0 to 1 per pixel, or negative where the background shows. */
  light: Float32Array;
  /** How much each pixel lights up with the voice. */
  glow: Float32Array;
}

type P = [number, number, number];
const len = Math.hypot;
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smin = (a: number, b: number, k: number) => { const h = clamp(0.5 + (0.5 * (b - a)) / k); return mix(b, a, h) - k * h * (1 - h); };
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
const ball = (p: P, x: number, y: number, z: number, a: number, b: number, c: number) => {
  const dx = (p[0] - x) / a, dy = (p[1] - y) / b, dz = (p[2] - z) / c, l = len(dx, dy, dz);
  return (l - 1) * Math.min(a, b, c);
};
const rod = (p: P, a: P, b: P, ra: number, rb: number) => {
  const d: P = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], q: P = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const t = clamp((q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2));
  return len(q[0] - d[0] * t, q[1] - d[1] * t, q[2] - d[2] * t) - mix(ra, rb, t);
};

/** What a point of the surface is made of: base tone, sheen, and glow with the voice. */
interface Skin { tone: number; shine: number; glow: number }
interface Model { key?: P; field(p: P): number; skin(p: P, n: P): Skin }

/** x right, y up, z toward the viewer; the panel spans about -1..1 across. One row per yield. */
export function* carve(model: Model): Generator<void, Portrait> {
  const light = new Float32Array(PW * PH).fill(-1), glow = new Float32Array(PW * PH);
  const S = 2 / PW, key: P = model.key ?? [-0.62, 0.55, 0.56], rim: P = [0.86, 0.3, -0.4];
  for (let j = 0; j < PH; j++) {
    for (let i = 0; i < PW; i++) {
      const p: P = [(i + 0.5 - PW / 2) * S, (PH / 2 - j - 0.5) * S, 1.6];
      let hit = false;
      for (let k = 0; k < 70 && p[2] > -1.4; k++) {
        const d = model.field(p);
        if (d < 0.004) { hit = true; break; }
        p[2] -= Math.max(0.004, d * 0.8);
      }
      if (!hit) continue;
      const e = 0.007, f = model.field;
      const n: P = [f([p[0] + e, p[1], p[2]]) - f([p[0] - e, p[1], p[2]]), f([p[0], p[1] + e, p[2]]) - f([p[0], p[1] - e, p[2]]), f([p[0], p[1], p[2] + e]) - f([p[0], p[1], p[2] - e])];
      const l = len(...n) || 1;
      n[0] /= l; n[1] /= l; n[2] /= l;
      const dot = (v: P) => n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
      // Is the key light blocked by the rest of the head?
      let shade = 1;
      for (let t = 0.05; t < 0.7; t += 0.07) shade = Math.min(shade, clamp((f([p[0] + key[0] * t, p[1] + key[1] * t, p[2] + key[2] * t]) / t) * 9));
      const hollow = clamp(f([p[0] + n[0] * 0.09, p[1] + n[1] * 0.09, p[2] + n[2] * 0.09]) / 0.09, 0.25);
      const s = model.skin(p, n), diffuse = Math.max(0, dot(key)) * shade;
      const o = j * PW + i;
      light[o] = clamp(s.tone * (0.26 * hollow + 0.95 * diffuse) + Math.max(0, dot(rim)) ** 2 * 0.42 * (0.35 + s.tone) + diffuse ** 14 * s.shine);
      glow[o] = s.glow;
    }
    yield;
  }
  return { light, glow };
}

/** The courier, three-quarters toward the capsule. `mouth` 0 to 1 is how far it is open. */
export function manModel(mouth: number, blink: boolean, breath: number): Model {
  const HEAD = 1.3, yaw = -0.5, c = Math.cos(yaw), s = Math.sin(yaw);
  /** Into the head's own space, where it faces +z. */
  const head = (p: P): P => {
    const x = (p[0] - 0.04) / HEAD, y = (p[1] - 0.2 - breath * 0.012) / HEAD, z = p[2] / HEAD;
    return [x * c - z * s, y, x * s + z * c];
  };
  const eyes = (q: P) => Math.min(ball(q, -0.128, 0.035, 0.27, 0.062, 0.05, 0.06), ball(q, 0.128, 0.035, 0.27, 0.062, 0.05, 0.06));
  const face = (q: P) => {
    let d = ball(q, 0, 0.13, -0.05, 0.335, 0.37, 0.4);
    d = smin(d, ball(q, 0, -0.17, 0.05, 0.235, 0.25, 0.27), 0.12);
    d = smin(d, ball(q, 0, -0.31, 0.17, 0.11, 0.075, 0.1), 0.07);
    const m: P = [Math.abs(q[0]), q[1], q[2]];
    // Cheekbones, brow, sockets.
    d = smin(d, ball(m, 0.18, -0.05, 0.2, 0.085, 0.06, 0.09), 0.07);
    d = smin(d, rod(m, [0.03, 0.115, 0.335], [0.2, 0.125, 0.25], 0.035, 0.03), 0.045);
    d = smax(d, -ball(m, 0.13, 0.04, 0.37, 0.085, 0.055, 0.09), 0.05);
    d = smin(d, eyes(q), 0.012);
    // Lids: heavy ones.
    d = smin(d, ball(m, 0.13, blink ? 0.028 : 0.068, 0.277, 0.075, blink ? 0.045 : 0.028, 0.063), 0.012);
    // Nose, with a break in it.
    d = smin(d, rod(q, [0.004, 0.1, 0.34], [-0.004, -0.075, 0.435], 0.028, 0.042), 0.035);
    d = smin(d, ball(m, 0.04, -0.09, 0.375, 0.032, 0.026, 0.035), 0.02);
    // Mouth.
    const open = 0.008 + mouth * 0.032;
    d = smin(d, rod(m, [0, -0.175, 0.345], [0.075, -0.185, 0.3], 0.024, 0.014), 0.025);
    d = smin(d, rod(m, [0, -0.222 - open, 0.335], [0.065, -0.215 - open * 0.6, 0.3], 0.026, 0.014), 0.025);
    d = smax(d, -ball(q, 0, -0.2 - open * 0.5, 0.37, 0.085, open, 0.07), 0.012);
    // Ears.
    return smin(d, ball(m, 0.335, 0.0, -0.03, 0.035, 0.085, 0.055), 0.03);
  };
  const beard = (q: P) => smax(face(q) - 0.02, Math.max(q[1] + 0.12 - Math.abs(q[0]) * 0.42, -(len(q[0] * 0.8, q[1] + 0.2) - 0.095 + (q[2] < 0.2 ? 9 : 0))), 0.03);
  const strands = (q: P) => noise(q[0] * 9 + 40, (q[2] - q[1] * 0.3) * 3 + 40, 401) * 0.035 + noise(q[0] * 24 + 40, q[2] * 5 + 40, 402) * 0.02;
  const hair = (q: P) => {
    let d = ball(q, 0, 0.2, -0.1, 0.365, 0.375, 0.41);
    d = smin(d, ball(q, 0.02, 0.45, 0.06, 0.24, 0.12, 0.2), 0.1);
    // Off the forehead and clear of the ears.
    d = smax(d, -ball(q, 0, 0.0, 0.32, 0.31, 0.32, 0.32), 0.04);
    return d - strands(q);
  };
  const shrug = breath * 0.014;
  const body = (p: P) => {
    const m: P = [Math.abs(p[0] - 0.02), p[1] - shrug, p[2]];
    let d = rod(m, [0.0, -0.95, -0.12], [0.58, -0.88, -0.14], 0.34, 0.25);
    d = smin(d, ball(m, 0, -1.25, 0, 0.62, 0.5, 0.36), 0.15);
    return d - noise(p[0] * 5 + 20, p[1] * 5 + 20, 403) * 0.02;
  };
  /** The turned-up collar: a flared band open at the throat. */
  const collar = (p: P) => {
    const y = p[1] - shrug, r = 0.36 + (y + 0.45) * 0.3, d = len(p[0] - 0.03, p[2] + 0.04);
    const band = Math.max(Math.abs(d - r) - 0.03, Math.abs(y + 0.42) - 0.24 - 0.05 * Math.sin(p[0] * 5));
    const gap = Math.max(0.1 + (y + 0.66) * 0.55 - Math.abs(p[0] + 0.1), -p[2]);
    return smax(band, gap, 0.02);
  };
  const strap = (p: P) => {
    const m: P = [Math.abs(p[0] - 0.02), p[1] - shrug, p[2]];
    return Math.max(Math.abs(body(p)) - 0.03, Math.abs(m[0] - 0.42 - (m[1] + 0.8) * 0.12) - 0.055);
  };
  const neck = (p: P) => rod(p, [0.04, -0.6, -0.08], [0.05, 0.0, -0.05], 0.23, 0.2);
  const parts = (p: P) => { const q = head(p); return [face(q) * HEAD, hair(q) * HEAD, beard(q) * HEAD, neck(p), body(p), collar(p), strap(p)]; };
  return {
    field: (p) => Math.min(...parts(p)) * 0.9,
    skin: (p) => {
      const d = parts(p), i = d.indexOf(Math.min(...d)), q = head(p);
      const grain = hash(Math.round(p[0] * 60), Math.round(p[1] * 60), 404);
      if (i === 0) {
        if (!blink && eyes(q) < 0.007) {
          // Dark irises, turned to the capsule.
          const x = Math.abs(q[0]) - 0.128 + (q[0] > 0 ? 0.014 : -0.014);
          return { tone: len(x, q[1] - 0.036) < 0.028 ? 0.05 : 0.8, shine: 0.6, glow: 0 };
        }
        const scar = Math.abs(q[0] - 0.19 - (q[1] + 0.05) * 0.35) < 0.007 && Math.abs(q[1] + 0.05) < 0.09;
        const stubble = q[1] < -0.02 ? 0.1 : 0;
        return { tone: scar ? 1 : 0.76 - stubble - grain * 0.06, shine: 0.12, glow: 0 };
      }
      if (i === 1) return { tone: 0.2 + strands(q) * 4.5, shine: 0.3, glow: 0 };
      if (i === 2) return { tone: 0.24 + grain * 0.2, shine: 0, glow: 0 };
      if (i === 3) return { tone: 0.6, shine: 0, glow: 0 };
      if (i === 6) return { tone: 0.55, shine: 0.1, glow: 0 };
      return { tone: (i === 5 ? 0.46 : 0.36) + noise(p[0] * 14 + 9, p[1] * 14 + 9, 405) * 0.12, shine: 0, glow: 0 };
    },
  };
}

/** The capsule: a sealed pod, scorched and torn open along one flank, trailing its cables. */
export function capsuleModel(): Model {
  const tilt = 0.17, c = Math.cos(tilt), s = Math.sin(tilt);
  const local = (p: P): P => [p[0] * c - p[1] * s, p[0] * s + p[1] * c - 0.06, p[2]];
  const shell = (q: P) => {
    const r = rod(q, [0, -0.4, 0], [0, 0.42, 0], 0.4, 0.38);
    const rib = (y: number, w: number, h: number) => Math.max(Math.abs(q[1] - y) - w, len(q[0], q[2]) - h);
    let d = Math.min(r, rib(0.44, 0.035, 0.425), rib(-0.42, 0.045, 0.445), rib(-0.3, 0.014, 0.42));
    // Antenna stub, and the collar it once docked by.
    d = Math.min(d, rod(q, [0.08, 0.8, 0], [0.12, 1.02, 0], 0.022, 0.012), Math.max(Math.abs(q[1] + 0.8) - 0.05, len(q[0], q[2]) - 0.2));
    return d;
  };
  /** The tear, jagged along both lips. */
  const tear = (q: P) => {
    const y = q[1] + 0.03, jag = (noise(q[1] * 13 + 30, 1, 411) - 0.5) * 0.15 + (hash(Math.floor(q[1] * 24), 2, 412) - 0.5) * 0.04;
    const x = q[0] - 0.15 - y * 0.34 + jag, half = Math.max(0, 0.14 * (1 - (y / 0.4) ** 2));
    return Math.max(Math.abs(x) - half, Math.abs(y) - 0.4, 0.12 - q[2]);
  };
  // Lips of plating bent outward beside it.
  const lips = (q: P) => Math.min(
    rod(q, [0.33, 0.12, 0.25], [0.45, 0.2, 0.3], 0.03, 0.012), rod(q, [0.27, -0.08, 0.31], [0.36, -0.14, 0.37], 0.03, 0.012),
    rod(q, [0.03, 0.02, 0.4], [-0.03, 0.0, 0.46], 0.026, 0.01));
  const cables = (q: P) => {
    let d = 9;
    for (const [x, z, l, w] of [[0.1, 0.42, 0.62, 0.018], [0.02, 0.42, 0.4, 0.022], [-0.08, 0.1, 0.62, 0.02]]) {
      const y0 = l === 0.62 ? -0.8 : -0.16, t = clamp((y0 - q[1]) / l);
      const cx = x + Math.sin(t * 4 + l * 9) * 0.05 * t, cz = z + 0.06 * Math.sin(t * 3);
      d = Math.min(d, Math.max(len(q[0] - cx, q[2] - cz) - w, q[1] - y0, y0 - l - q[1]));
    }
    return d;
  };
  const hatch = (q: P) => Math.max(len((q[0] + 0.19) / 0.13, (q[1] - 0.2) / 0.15) - 1, 0.1 - q[2]) * 0.16;
  return {
    key: [-0.34, 0.42, 0.84],
    field: (p) => {
      const q = local(p);
      const hull = Math.max(shell(q) + (Math.abs(hatch(q)) < 0.012 ? 0.012 : 0), -tear(q));
      // Whatever lies behind the tear is only darkness a little further in.
      const inside = rod(q, [0, -0.4, 0], [0, 0.42, 0], 0.3, 0.29);
      return Math.min(hull, inside, lips(q), cables(q)) * 0.75;
    },
    skin: (p) => {
      const q = local(p);
      if (cables(q) < 0.012) return { tone: 0.42, shine: 0.3, glow: q[1] < -0.5 ? 0.25 : 0 };
      if (lips(q) < 0.012) return { tone: 0.8, shine: 0.7, glow: 0.12 };
      if (shell(q) > 0.03 || shell(q) < -0.04) {
        // Nothing to make out in there: a few cold points and a murmur of light.
        const spark = hash(Math.round(q[0] * 30), Math.round(q[1] * 30), 413);
        return { tone: 0.02, shine: 0, glow: 0.3 + (spark > 0.9 ? 0.7 : 0) };
      }
      const a = Math.atan2(q[0], q[2]), scorch = noise(q[0] * 5 + 9, q[1] * 5 + 9, 414), scratch = noise(a * 26 + 30, q[1] * 4 + 9, 415);
      const h = hatch(q);
      let tone = 0.68 - clamp((scorch - 0.45) * 2.2) * 0.42 - clamp(1 - Math.abs(tear(q)) * 9) * 0.34 + (scratch > 0.8 ? 0.2 : 0);
      if (Math.abs(tear(q)) < 0.022) return { tone: 1, shine: 0.6, glow: 0.15 };
      // The hatch is shuttered, blind, and cracked across.
      if (h < 0) tone = Math.abs(q[0] + 0.19 - (q[1] - 0.2) * 0.6 + Math.sin(q[1] * 40) * 0.012) < 0.009 ? 0.6 : 0.16 + (Math.floor((q[1] + 1) * 26) % 3 === 0 ? 0.12 : 0);
      else {
        if (Math.abs(((a * 3 + 9) % 1.57) - 0.78) < 0.03 && Math.abs(q[1]) < 0.42) tone -= 0.3;
        if (Math.abs(q[1] + 0.12) < 0.008) tone -= 0.25;
        // Stencilled marks in its own hand.
        const gx = Math.floor((a + 0.62) * 22), gy = Math.floor((q[1] + 0.27) * 40);
        if (gx >= 0 && gx < 12 && gx % 4 !== 3 && gy >= 0 && gy < 4 && hash(gx, gy, 416) < 0.55) tone = 0.12;
      }
      return { tone: clamp(tone, 0.05), shine: 0.35, glow: 0 };
    },
  };
}
