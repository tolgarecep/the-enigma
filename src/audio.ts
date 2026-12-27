import { TUNING } from './config.ts';

/**
 * The crate hitting the ground, made from nothing: a low thump, the knock of hollow wood, and a
 * burst of grit. When it breaks, a scatter of splinters follows.
 */
export function crateSound(ctx: BaseAudioContext, out: AudioNode, broken: boolean): void {
  const now = ctx.currentTime;
  const envelope = (at: number, level: number, fade: number): GainNode => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0005, at + fade);
    g.connect(out);
    return g;
  };
  const tone = (type: OscillatorType, from: number, to: number, at: number, level: number, fade: number) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + fade * 0.6);
    o.connect(envelope(at, level, fade));
    o.start(at);
    o.stop(at + fade);
  };
  const grit = (pitch: number, q: number, at: number, level: number, fade: number) => {
    const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * fade), ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const n = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    n.buffer = b;
    f.type = 'bandpass';
    f.frequency.value = pitch;
    f.Q.value = q;
    n.connect(f).connect(envelope(at, level, fade));
    n.start(at);
  };
  tone('sine', 130, 42, now, 0.75, 0.32);
  tone('triangle', 310, 190, now, 0.3, 0.1);
  grit(900, 0.8, now, 0.5, 0.12);
  // It rocks once and settles.
  tone('sine', 105, 48, now + 0.13, 0.3, 0.18);
  grit(650, 1, now + 0.13, 0.2, 0.08);
  if (!broken) return;
  grit(1900, 0.6, now + 0.01, 0.7, 0.35);
  for (let i = 0; i < 9; i++) {
    const at = now + 0.05 + i * 0.055 + Math.random() * 0.04, fall = 1 - i / 11;
    tone('triangle', 420 + Math.random() * 700, 260, at, 0.24 * fall, 0.07);
    grit(1400 + Math.random() * 1800, 3, at, 0.5 * fall, 0.05);
  }
}

/** A low chord that swells under the title and dies away with it. */
export function titleSound(ctx: BaseAudioContext, out: AudioNode): void {
  const T = TUNING.title, now = ctx.currentTime, peak = now + T.bars + T.appear, end = peak + T.hold + T.vanish + T.bars;
  const soft = ctx.createBiquadFilter(), g = ctx.createGain();
  soft.type = 'lowpass';
  soft.frequency.setValueAtTime(180, now);
  soft.frequency.linearRampToValueAtTime(900, peak);
  soft.frequency.linearRampToValueAtTime(160, end);
  g.gain.setValueAtTime(0, now);
  g.gain.linearRampToValueAtTime(0.5, peak);
  g.gain.setValueAtTime(0.5, peak + T.hold * 0.5);
  g.gain.linearRampToValueAtTime(0, end);
  soft.connect(g).connect(out);
  // An open fifth on D with a minor third far above, each note doubled slightly out of tune.
  for (const [note, level] of [[36.7, 0.3], [73.4, 0.3], [110, 0.2], [146.8, 0.14], [174.6, 0.1], [293.7, 0.05]]) {
    for (const detune of [-5, 6]) {
      const o = ctx.createOscillator(), v = ctx.createGain();
      o.type = note < 100 ? 'triangle' : 'sawtooth';
      o.frequency.value = note;
      o.detune.value = detune;
      v.gain.value = level;
      o.connect(v).connect(soft);
      o.start(now);
      o.stop(end);
    }
  }
}

/** Steady rain: endless hiss with the harshness taken off. Returns its volume control. */
function rainLoop(ctx: AudioContext, out: AudioNode): GainNode {
  const b = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() < 0.002 ? 1.6 : 0.5);
  const n = ctx.createBufferSource(), low = ctx.createBiquadFilter(), high = ctx.createBiquadFilter(), g = ctx.createGain();
  n.buffer = b;
  n.loop = true;
  low.type = 'lowpass';
  low.frequency.value = 3200;
  high.type = 'highpass';
  high.frequency.value = 350;
  g.gain.value = 0;
  n.connect(low).connect(high).connect(g).connect(out);
  n.start();
  return g;
}

export type Cue = 'open' | 'capsule' | 'man' | 'close' | 'drone' | 'grip' | 'pack' | 'menu';

/** The sounds of everything after the delivery. */
export function cue(ctx: BaseAudioContext, out: AudioNode, what: Cue): void {
  const now = ctx.currentTime;
  const shaped = (at: number, level: number, rise: number, fade: number): GainNode => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + rise);
    g.gain.exponentialRampToValueAtTime(0.0005, at + rise + fade);
    g.connect(out);
    return g;
  };
  const tone = (type: OscillatorType, from: number, to: number, at: number, level: number, length: number) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + length);
    o.connect(shaped(at, level, 0.004, length));
    o.start(at);
    o.stop(at + length + 0.02);
  };
  const hiss = (pitch: number, q: number, at: number, level: number, length: number, rise = 0.005) => {
    const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * (length + rise)), ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const n = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    n.buffer = b;
    f.type = 'bandpass';
    f.frequency.value = pitch;
    f.Q.value = q;
    n.connect(f).connect(shaped(at, level, rise, length));
    n.start(at);
  };
  switch (what) {
    case 'open':
      hiss(2600, 0.5, now, 0.35, 0.9);
      for (const [i, f] of [392, 523, 392, 659].entries()) tone('triangle', f, f * 1.002, now + 0.12 + i * 0.13, 0.22, 0.1);
      break;
    case 'close':
      hiss(1800, 0.6, now, 0.3, 0.3);
      tone('triangle', 660, 90, now, 0.3, 0.35);
      break;
    case 'capsule': {
      // A voice of sorts: a buzzing tone bent through two moving resonances, never the same twice.
      const o = ctx.createOscillator(), g = shaped(now, 0.5, 0.012, 0.11), base = 95 * 2 ** (Math.floor(Math.random() * 6) / 5);
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(base, now);
      o.frequency.linearRampToValueAtTime(base * (0.8 + Math.random() * 0.5), now + 0.12);
      for (const f of [500 + Math.random() * 500, 1300 + Math.random() * 1200]) {
        const r = ctx.createBiquadFilter();
        r.type = 'bandpass';
        r.Q.value = 7;
        r.frequency.setValueAtTime(f, now);
        r.frequency.linearRampToValueAtTime(f * (0.7 + Math.random() * 0.7), now + 0.12);
        o.connect(r).connect(g);
      }
      o.start(now);
      o.stop(now + 0.14);
      if (Math.random() < 0.25) tone('sine', 1800 + Math.random() * 900, 900, now, 0.06, 0.09);
      break;
    }
    case 'man':
      tone('triangle', 118 + Math.random() * 22, 98, now, 0.3, 0.06);
      break;
    case 'drone': {
      // Four rotors a little apart in pitch. Louder as it comes down, away again as it climbs.
      const S = TUNING.story, g = ctx.createGain(), low = ctx.createBiquadFilter(), end = now + S.gone - S.close + 0.6;
      low.type = 'lowpass';
      low.frequency.value = 900;
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(0.3, now + S.grip - S.close);
      g.gain.setValueAtTime(0.3, now + S.grip - S.close + S.hold);
      g.gain.linearRampToValueAtTime(0, end);
      low.connect(g).connect(out);
      for (const f of [86, 91, 97, 173]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f * 0.92, now);
        o.frequency.linearRampToValueAtTime(f, now + S.grip - S.close + S.hold);
        o.frequency.linearRampToValueAtTime(f * 1.22, now + S.grip - S.close + S.hold + 0.9);
        const v = ctx.createGain();
        v.gain.value = 0.28;
        o.connect(v).connect(low);
        o.start(now);
        o.stop(end);
      }
      break;
    }
    case 'grip':
      tone('square', 240, 120, now, 0.12, 0.05);
      hiss(3000, 2, now, 0.3, 0.06);
      break;
    case 'pack':
      tone('sine', 95, 45, now, 0.6, 0.22);
      hiss(420, 0.7, now, 0.6, 0.16);
      hiss(1500, 1.5, now + 0.05, 0.12, 0.1);
      break;
    case 'menu':
      tone('sine', 294, 294, now, 0.12, 0.7);
      tone('sine', 440, 440, now + 0.12, 0.08, 0.9);
  }
}

/** Browsers only allow sound once a key has been pressed, so it is set up on the first one. */
export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private wet: GainNode | null = null;
  private swell: GainNode | null = null;
  private story: GainNode | null = null;

  constructor() {
    const wake = () => {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.out = this.ctx.createGain();
        this.out.gain.value = TUNING.volume;
        this.out.connect(this.ctx.destination);
      }
      if (this.ctx.state !== 'running') void this.ctx.resume();
    };
    addEventListener('keydown', wake);
    addEventListener('pointerdown', wake);
  }

  /** Called every frame with how hard it is raining, 0 to 1. */
  rain(amount: number): void {
    if (!this.ctx || !this.out) return;
    if (!this.wet) {
      if (amount === 0) return;
      this.wet = rainLoop(this.ctx, this.out);
    }
    this.wet.gain.setTargetAtTime(amount * 0.3, this.ctx.currentTime, 0.3);
  }

  /** A short sound of the story, on a channel that a restart can cut. */
  play(what: Cue): void {
    if (this.ctx && this.out) cue(this.ctx, (this.story ??= this.channel()), what);
  }

  private channel(): GainNode {
    const g = this.ctx!.createGain();
    g.connect(this.out!);
    return g;
  }

  title(): void {
    if (!this.ctx || !this.out) return;
    this.swell = this.ctx.createGain();
    this.swell.connect(this.out);
    titleSound(this.ctx, this.swell);
  }

  /** Cuts anything still ringing, for a restart. */
  hush(): void {
    this.swell?.disconnect();
    this.swell = null;
    this.story?.disconnect();
    this.story = null;
  }

  crate(broken: boolean): void {
    if (this.ctx && this.out) crateSound(this.ctx, this.out, broken);
  }
}
