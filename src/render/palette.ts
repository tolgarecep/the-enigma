/**
 * The one palette. Each material is a ramp from cool shadow to warm sunlight, and neighbouring
 * ramps share their darkest entries so everything sits in the same dusk.
 */
export const PALETTE: number[] = [];
const seen = new Map<string, number>();

function color(hex: string): number {
  let i = seen.get(hex);
  if (i === undefined) {
    i = PALETTE.length;
    const n = parseInt(hex, 16);
    // Canvas pixels are little-endian ABGR.
    PALETTE.push((0xff000000 | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0);
    seen.set(hex, i);
  }
  return i;
}
const ramp = (s: string) => s.split(' ').map(color);

export const RAMPS = {
  none: ramp('12101c'),
  concrete: ramp('1f1b2e 37324a 544c62 7c6c74 aa8a78 d6ac82 f3d29e'),
  plaster: ramp('1f1b2e 3d3650 5d5268 8a7478 bd957c e6b987 f3d29e'),
  asphalt: ramp('12101c 1f1b2e 2b273c 3b374c 544c62 756359 9a7d62'),
  pavement: ramp('1f1b2e 2b273c 463f56 63586a 8a7478 b08f74 d6ac82'),
  tile: ramp('1f1b2e 2b3346 44505e 63706f 948c76 c3aa7e e6c990'),
  tileDark: ramp('12101c 1f1b2e 2b273c 463f56 6d4a4a 99694f c08a5c'),
  brick: ramp('1f1b2e 3a2438 5a3042 7f4042 ad5c45 d47d4d eda566'),
  rust: ramp('1f1b2e 3a2438 5a3042 7f4042 ad5c45 d47d4d eda566'),
  paintTeal: ramp('12101c 1c2534 2c3e4c 44605f 6f8272 a69c78 d6c690'),
  paintCream: ramp('1f1b2e 37324a 5d5268 8a7478 bd957c e6b987 f3d29e'),
  paintRed: ramp('12101c 3a2438 5a3042 7f4042 ad5c45 d47d4d eda566'),
  glass: ramp('12101c 1c2534 2b3346 44505e 8a7478 e6b987 fdeab0'),
  metal: ramp('12101c 1f1b2e 37324a 544c62 7c6c74 b08f74 e6c990'),
  wood: ramp('1f1b2e 3a2438 583a40 7f5444 a97650 d29c62 edc682'),
  soil: ramp('12101c 1f1b2e 2f2434 46323c 6d4a4a 99694f c08a5c'),
  grass: ramp('1c2534 26343a 3c4a3c 5f6440 8e8644 c0a850 e2cc70'),
  bark: ramp('12101c 1f1b2e 37324a 583a40 7f5444 a97650 d29c62'),
  sign: ramp('1f1b2e 3a2438 5a3042 8f3438 c04a40 e86f4c fdeab0'),
  white: ramp('37324a 5d5268 7c7488 a39694 cbb096 f0d6a8 fdeab0'),
  // The man. Cold slate coat against warm ruins, ochre pack against the coat.
  coat: ramp('0c0f1a 162130 22384a 335366 55737c 8f9a8c d9c79a'),
  coatIn: ramp('0c0f1a 0c0f1a 162130 162130 22384a 335366 335366'),
  belt: ramp('0c0f1a 0c0f1a 162130 1f1b2e 3a2438 583a40 7f5444'),
  pack: ramp('3a2438 583a40 8a5636 bd7c36 e0a540 f6cc62 fdeab0'),
  packDark: ramp('1f1b2e 3a2438 583a40 8a5636 a97650 d29c62 edc682'),
  roll: ramp('2b3346 44505e 6b8088 93a8a4 c3cbb0 f0e2b8 fdeab0'),
  trousers: ramp('12101c 1f1b2e 2f2434 46323c 5d5268 7c6c74 aa8a78'),
  boot: ramp('0c0f1a 12101c 1f1b2e 3a2438 583a40 7f5444 a97650'),
  skin: ramp('3a2438 6d3c44 9a5a4c c9805c e9a878 f8cf9a fdeab0'),
  hair: ramp('0c0f1a 12101c 1f1b2e 2f2434 46323c 7f5444 a97650'),
  scarf: ramp('3a2438 5a3042 8f3438 c04a40 e86f4c f59a62 fdeab0'),
  crate: ramp('3a2438 583a40 7f5444 b08048 dba655 f6cc62 fdeab0'),
  crateBand: ramp('0c0f1a 162130 22384a 335366 55737c 8f9a8c d9c79a'),
  crateMark: ramp('5d5268 7c7488 a39694 cbb096 f0e2b8 fdeab0 fdeab0'),
  // Scavengers. Reds and dirty browns.
  hood: ramp('28101f 5a1a2c 8f2836 c03c3c e86048 f59a62 fdc080'),
  jacketA: ramp('1f1b2e 2f2434 583a40 7f5444 a97650 d29c62 edc682'),
  jacketB: ramp('12101c 28101f 46323c 6d4a4a 99694f c08a5c e6b987'),
  jacketC: ramp('1f1b2e 26343a 3c4a3c 5f6440 8e8644 c0a850 e2cc70'),
  steel: ramp('1f1b2e 44505e 6b8088 93a8a4 c3cbb0 f0e2b8 fdeab0'),
} satisfies Record<string, number[]>;

export type Material = keyof typeof RAMPS;
export const MATERIALS = Object.keys(RAMPS) as Material[];
export const MAT = Object.fromEntries(MATERIALS.map((m, i) => [m, i])) as Record<Material, number>;
/** Ramp entry lookup: RAMP_TABLE[material * 8 + level]. */
export const RAMP_TABLE = new Uint8Array(MATERIALS.length * 8);
MATERIALS.forEach((m, i) => {
  for (let l = 0; l < 8; l++) RAMP_TABLE[i * 8 + l] = RAMPS[m][Math.min(l, RAMPS[m].length - 1)];
});

export const C = {
  ink: color('12101c'),
  outline: color('0c0f1a'),
  shadow: color('1f1b2e'),
  dim: color('7c6c74'),
  text: color('f0e2b8'),
  soft: color('a39694'),
  bright: color('fdeab0'),
  amber: color('f6cc62'),
  orange: color('e86f4c'),
  red: color('e0323c'),
  redDark: color('8f2836'),
  teal: color('6b8088'),
  tealBright: color('8fd0c4'),
  // Sky, top to horizon.
  sky: ramp('241d40 35264e 4b2f5a 663a62 874866 a95a64 cb7060 e68c5c f4ac62 fac878 fde2a0'),
  sun: color('fff6d0'),
  cloudLit: color('f59a62'),
  far: ramp('a95a64 874866 c0685f'),
  mid: ramp('663a62 4b2f5a 8f4c62'),
  near: ramp('35264e 241d40 6a3d58'),
};

function blend(c: number, t: number, k: number): number {
  const ch = (s: number) => Math.round(((c >>> s) & 255) * (1 - k) + ((t >>> s) & 255) * k) << s;
  return (0xff000000 | ch(16) | ch(8) | ch(0)) >>> 0;
}

/** Whole-palette recolourings, so overlays stay flat, limited colour rather than soft alpha. */
function tint(target: number, k: number): Uint32Array {
  return Uint32Array.from(PALETTE, (c) => blend(c, target, k));
}
const abgr = (hex: number) => ((hex & 255) << 16) | (hex & 0xff00) | (hex >> 16);
export const PLAIN = Uint32Array.from(PALETTE);
export const TINT = {
  cone: tint(abgr(0xf0503c), 0.4),
  coneEdge: tint(abgr(0xff8a5c), 0.75),
  coneAlert: tint(abgr(0xff3030), 0.62),
  coneAlertEdge: tint(abgr(0xffc09a), 0.9),
  exit: tint(abgr(0xfdeab0), 0.45),
  /** The man while cover hides him: sunk into the blue of the shadows. */
  hidden: tint(abgr(0x1c3c5c), 0.27),
  fade: tint(abgr(0x12101c), 0.62),
};
