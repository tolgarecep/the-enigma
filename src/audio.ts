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

/** Browsers only allow sound once a key has been pressed, so it is set up on the first one. */
export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private wet: GainNode | null = null;
  private swell: GainNode | null = null;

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
  }

  crate(broken: boolean): void {
    if (this.ctx && this.out) crateSound(this.ctx, this.out, broken);
  }
}
