import { TUNING } from '../config.ts';
import type { Look } from '../render/figure.ts';

/** One line of the call. The capsule's words are only ever shown and heard in its own language. */
export interface Line { who: 'capsule' | 'man'; text: string }

export const CALL: Line[] = [
  { who: 'capsule', text: 'OSSU VEHAR. IRITH ANNO KEL TAMUREN' },
  { who: 'capsule', text: 'SOTH UMBRE LAI. VEHAR IX DORUNE, IX DORUNE' },
  { who: 'capsule', text: 'KAEL ENNUI ZOR HATHE MIRUN. PELOSSA WEN' },
  { who: 'capsule', text: 'ENIGMA. ENIGMA TAL VEHAR' },
  { who: 'man', text: 'READY FOR DEPARTURE.' },
];

export const MENU = [{ id: 'again', label: 'NEW DELIVERY' }] as const;

/** Things that happened during a step, for the sound to follow. */
export type StoryEvent = 'open' | 'capsule' | 'man' | 'close' | 'drone' | 'grip' | 'pack' | 'menu';

/**
 * arrive: he sets the crate down. call: the capsule speaks, then he answers. prompt: waiting for
 * the player. lift: a drone takes him away. home: the safehouse. menu: waiting again.
 */
export type Scene = 'none' | 'arrive' | 'call' | 'prompt' | 'lift' | 'home' | 'menu';

/** Everything after the delivery, as a sequence on the same fixed steps as the game. */
export class Story {
  scene: Scene = 'none';
  /** Seconds in this scene, and in the current line of the call. */
  t = 0;
  line = 0;
  lineTime = 0;
  events: StoryEvent[] = [];
  /** The menu entry chosen, once there is one. */
  chosen: (typeof MENU)[number]['id'] | null = null;

  reset(): void {
    this.scene = 'none';
    this.t = this.line = this.lineTime = 0;
    this.events = [];
    this.chosen = null;
  }

  begin(): void {
    this.go('arrive');
  }

  private go(scene: Scene): void {
    this.scene = scene;
    this.t = 0;
  }

  /** Letters of the current line heard so far. */
  get heard(): number {
    const { text, who } = CALL[this.line];
    return Math.min(text.length, Math.floor(this.lineTime * (who === 'man' ? TUNING.story.manRate : TUNING.story.capsuleRate)));
  }
  /** Is somebody talking right now? */
  get speaking(): boolean {
    return this.scene === 'call' && this.t > TUNING.story.open && this.heard < CALL[this.line].text.length;
  }

  /** `confirm` is true on the step the player pressed or clicked to go on. */
  step(dt: number, confirm: boolean): void {
    const S = TUNING.story, before = this.t;
    if (this.scene === 'none') return;
    this.t += dt;
    const passed = (at: number) => before < at && this.t >= at;
    switch (this.scene) {
      case 'arrive':
        if (this.t < S.arrive) return;
        this.go('call');
        this.events.push('open');
        this.line = this.lineTime = 0;
        return;
      case 'call': {
        if (this.t <= S.open) return;
        const { text, who } = CALL[this.line], had = this.heard;
        this.lineTime += dt;
        if (this.heard > had && text[this.heard - 1] !== ' ') this.events.push(who);
        if (this.heard < text.length) return;
        // He has to hear every line out. Only then does it go on.
        if (this.line === CALL.length - 1) {
          if (this.lineTime > text.length / S.manRate + S.beat) this.go('prompt');
        } else if (confirm) {
          this.line++;
          this.lineTime = 0;
        }
        return;
      }
      case 'prompt':
        if (!confirm) return;
        this.go('lift');
        this.events.push('close');
        return;
      case 'lift':
        if (passed(S.close)) this.events.push('drone');
        if (passed(S.grip)) this.events.push('grip');
        if (this.t >= S.gone) this.go('home');
        return;
      case 'home':
        if (passed(HOME.drop + HOME.fall)) this.events.push('pack');
        if (this.t < HOME.end) return;
        this.go('menu');
        this.events.push('menu');
        return;
      case 'menu':
        if (confirm) this.chosen = MENU[0].id;
    }
  }
}

const ease = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

/** The pick-up: how high the drone and the man are, and how far they have drifted. */
export function liftAt(t: number): { drone: number; man: number; drift: number; held: boolean } {
  const S = TUNING.story;
  const down = ease((t - S.close) / (S.grip - S.close));
  const up = Math.max(0, t - S.grip - S.hold);
  const man = up * up * 0.62;
  return { drone: S.hang + (1 - down) * 13 + man, man, drift: up * up * 0.22, held: t > S.grip };
}

// --- The safehouse -------------------------------------------------------------------------------

const DOOR = { x: 5.5, y: 0.2 }, TURN = { x: 5.5, y: 1.7 }, STOP = { x: 3.7, y: 3.2 }, COT = { x: 1.45, y: 3.9 };
const PACE = 1.15;
const leg = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(b.x - a.x, b.y - a.y);
const FADE = 0.7;
const stopAt = FADE + (leg(DOOR, TURN) + leg(TURN, STOP)) / PACE;
const HOME_DROP = stopAt + 1.1, FALL = 0.32, REST = HOME_DROP + FALL + 1.2;
const sitAt = REST + leg(STOP, COT) / PACE;
/** Seconds into the safehouse at which things happen. */
export const HOME = { fade: FADE, stop: stopAt, drop: HOME_DROP, fall: FALL, rest: REST, sit: sitAt, end: sitAt + 1.5 };
const PACK = { x: STOP.x + 0.1, y: STOP.y + 0.62 };

export interface HomeView {
  x: number; y: number; facing: number; walked: number; moving: boolean;
  look: Look;
  /** The backpack once it is off his shoulders. */
  pack: { x: number; y: number; z: number } | null;
}

/** Where he is and what he is doing, any number of seconds after coming through the door. */
export function homeAt(t: number): HomeView {
  const walk = (a: { x: number; y: number }, b: { x: number; y: number }, d: number) => {
    const l = leg(a, b), f = Math.max(0, Math.min(1, d / l));
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, facing: Math.atan2(b.y - a.y, b.x - a.x) };
  };
  const first = leg(DOOR, TURN), d = Math.max(0, t - FADE) * PACE;
  const weary: Look = { kind: 'man', crouched: false, loaded: false, pose: 'tired' };
  if (t < HOME.stop) {
    return { ...(d < first ? walk(DOOR, TURN, d) : walk(TURN, STOP, d - first)), walked: d, moving: t > FADE, look: { kind: 'man', crouched: false, loaded: false }, pack: null };
  }
  const facing = Math.PI * 0.75, walked = first + leg(TURN, STOP);
  if (t < HOME.drop) {
    // Stands there a moment, then lets his head hang.
    return { ...STOP, facing, walked, moving: false, look: t < HOME.stop + 0.45 ? { ...weary, pose: undefined } : weary, pack: null };
  }
  const f = Math.min(1, (t - HOME.drop) / FALL);
  // It slides off his shoulder and lands beside him.
  const pack = { x: STOP.x + (PACK.x - STOP.x) * f, y: STOP.y + (PACK.y - STOP.y) * f, z: 0.75 * (1 - f * f) };
  const bare: Look = { ...weary, bare: true };
  if (t < HOME.rest) return { ...STOP, facing, walked, moving: false, look: bare, pack };
  if (t < HOME.sit) {
    const on = (t - HOME.rest) * PACE;
    return { ...walk(STOP, COT, on), walked: walked + on, moving: true, look: { ...bare, pose: undefined }, pack };
  }
  return { ...COT, facing: 0, walked, moving: false, look: { ...bare, pose: 'sit' }, pack };
}
