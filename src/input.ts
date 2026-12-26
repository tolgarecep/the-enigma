import type { Controls } from './sim/game.ts';

const UP = ['KeyW', 'ArrowUp'], DOWN = ['KeyS', 'ArrowDown'], LEFT = ['KeyA', 'ArrowLeft'], RIGHT = ['KeyD', 'ArrowRight'];
const CROUCH = ['ShiftLeft', 'ShiftRight'];
const OURS = new Set([...UP, ...DOWN, ...LEFT, ...RIGHT, ...CROUCH, 'KeyQ', 'KeyE', 'KeyR']);

export class Input {
  private readonly held = new Set<string>();
  private use = false;
  private restart = false;

  constructor() {
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !OURS.has(e.code)) return;
      e.preventDefault();
      if (e.repeat) return;
      this.held.add(e.code);
      if (e.code === 'KeyE') this.use = true;
      if (e.code === 'KeyR') this.restart = true;
    });
    addEventListener('keyup', (e) => {
      this.held.delete(e.code);
      // Some browsers swallow one Shift's release while the other is down.
      if (e.key === 'Shift') for (const c of CROUCH) this.held.delete(c);
    });
    addEventListener('blur', () => this.held.clear());
  }

  /** Reads the buttons for one simulation step. Presses are reported once. */
  take(): Controls {
    const on = (keys: string[]) => keys.some((k) => this.held.has(k));
    const c = { up: on(UP), down: on(DOWN), left: on(LEFT), right: on(RIGHT), crouch: on(CROUCH), leanLeft: on(['KeyQ']), leanRight: on(['KeyE']), use: this.use };
    this.use = false;
    return c;
  }
  takeRestart(): boolean {
    const r = this.restart;
    this.restart = false;
    return r;
  }
}
