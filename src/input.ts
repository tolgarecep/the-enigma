import type { Controls } from './sim/game.ts';

const UP = ['KeyW', 'ArrowUp'], DOWN = ['KeyS', 'ArrowDown'], LEFT = ['KeyA', 'ArrowLeft'], RIGHT = ['KeyD', 'ArrowRight'];
const CROUCH = ['ShiftLeft', 'ShiftRight'];
const OURS = new Set([...UP, ...DOWN, ...LEFT, ...RIGHT, ...CROUCH, 'KeyQ', 'KeyE', 'KeyR', 'Enter', 'Space']);

export class Input {
  private readonly held = new Set<string>();
  private use = false;
  private restart = false;
  private confirm = false;
  /** Where the mouse is, in page pixels. */
  readonly pointer = { x: -1, y: -1 };
  private clicked = false;

  constructor() {
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !OURS.has(e.code)) return;
      e.preventDefault();
      if (e.repeat) return;
      this.held.add(e.code);
      if (e.code === 'KeyE') this.use = true;
      if (e.code === 'KeyE' || e.code === 'Enter' || e.code === 'Space') this.confirm = true;
      if (e.code === 'KeyR') this.restart = true;
    });
    addEventListener('keyup', (e) => {
      this.held.delete(e.code);
      // Some browsers swallow one Shift's release while the other is down.
      if (e.key === 'Shift') for (const c of CROUCH) this.held.delete(c);
    });
    const point = (e: PointerEvent) => { this.pointer.x = e.clientX; this.pointer.y = e.clientY; };
    addEventListener('pointermove', point);
    addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      point(e);
      this.clicked = true;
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
  /** Whether he pressed on, by key or by mouse, since this was last asked. */
  takeConfirm(): { key: boolean; click: boolean } {
    const c = { key: this.confirm, click: this.clicked };
    this.confirm = this.clicked = false;
    return c;
  }
  takeRestart(): boolean {
    const r = this.restart;
    this.restart = false;
    return r;
  }
}
