import { TUNING } from './config.ts';
import type { LevelDef } from './level.ts';
import { isoX, isoY, snap, TX, TY } from './render/iso.ts';
import { levelDepth } from './sim/world.ts';

/** Steps to wait before turning back again, and the fastest pan in pixels per step. */
const TURN_REST = 12;
const MAX_PAN = 4;

/**
 * Follows the man on whole pixels. What is smoothed is the camera's offset from him, and that
 * offset is rounded separately from his own position. So while he walks steadily he holds dead
 * still on screen and the world moves under him by whole pixels: nothing can shimmer.
 */
export class Camera {
  /** World pixel at the top-left corner of the view. */
  x = 0;
  y = 0;
  private ox = 0;
  private oy = 0;
  private vx = 0;
  private vy = 0;
  private rx = 0;
  private ry = 0;
  /** Position on each axis, which way it last moved, and the step when it last turned back. */
  private readonly axisX = { at: 0, dir: 0, turned: 0 };
  private readonly axisY = { at: 0, dir: 0, turned: 0 };
  private cut = true;
  /** Fixed steps taken, in total and by the last time the view was placed. */
  private steps = 0;
  private placed = 0;
  private readonly bounds: { x0: number; y0: number; x1: number; y1: number };

  /** Left edge and middle row of the view over the block itself, which the backdrop is composed for. */
  readonly home: { x: number; y: number };

  constructor(level: LevelDef) {
    const m = TUNING.camera.margin;
    const depth = levelDepth(level);
    this.bounds = {
      x0: isoX(0, depth) - m, x1: isoX(level.width, 0) + m, y0: -m - 34,
      y1: Math.max(isoY(level.width, level.height), isoY(level.road.x1, depth)) + m + 20,
    };
    this.home = { x: isoX(0, level.height) - m, y: (this.bounds.y0 + isoY(level.width, level.height) + m + 20) / 2 };
  }

  get minX(): number { return this.bounds.x0; }
  /** How far the camera can travel sideways for a given view width. */
  travel(vw: number): number { return Math.max(0, this.bounds.x1 - this.bounds.x0 - vw); }

  /** Cuts straight to him. */
  jump(): void {
    this.ox = this.oy = this.vx = this.vy = this.rx = this.ry = 0;
    this.cut = true;
  }

  /** Fixed-step update: eases toward a point ahead of his velocity (world units per second). */
  step(vx: number, vy: number, dt: number): void {
    this.steps++;
    const { lookAhead, smoothTime } = TUNING.camera;
    // Screen velocity as a fraction of a full-speed walk straight across (or up) the screen.
    const full = TUNING.player.walkSpeed * Math.SQRT2;
    const tx = (isoX(vx, vy) / (full * TX)) * lookAhead.x;
    const ty = (isoY(vx, vy) / (full * TY)) * lookAhead.y;
    // Critically damped spring.
    const w = 2 / smoothTime, e = Math.exp(-w * dt);
    const dx = this.ox - tx, kx = (this.vx + w * dx) * dt;
    this.ox = tx + (dx + kx) * e;
    this.vx = (this.vx - w * kx) * e;
    const dy = this.oy - ty, ky = (this.vy + w * dy) * dt;
    this.oy = ty + (dy + ky) * e;
    this.vy = (this.vy - w * ky) * e;
  }

  /** Settles the view for drawing, given his interpolated position. */
  place(x: number, y: number, vw: number, vh: number): void {
    // A little stickiness keeps the rounded offset from chattering between two pixels.
    if (Math.abs(this.ox - this.rx) > 0.75) this.rx = Math.round(this.ox);
    if (Math.abs(this.oy - this.ry) > 0.75) this.ry = Math.round(this.oy);
    const b = this.bounds;
    const clamp = (v: number, lo: number, hi: number, view: number) =>
      hi - lo <= view ? Math.round((lo + hi - view) / 2) : Math.max(lo, Math.min(hi - view, v));
    const px = isoX(x, y), py = isoY(x, y);
    // The level's edges come first, so a camera resting against one has nothing left to undo.
    const left = (v: number) => clamp(v - (vw >> 1), b.x0, b.x1, vw);
    const top = (v: number) => clamp(v - (vh >> 1) - 10, b.y0, b.y1, vh);
    this.x = this.settle(this.axisX, left(snap(px) + this.rx), left(px + this.ox));
    this.y = this.settle(this.axisY, top(snap(py) + this.ry), top(py + this.oy));
    this.cut = false;
    this.placed = this.steps;
  }

  /**
   * When his movement and the look-ahead nearly cancel, their separate rounding would make the view
   * tremble. So the camera only turns back once it is clearly off, and never again straight
   * after turning. What it owes is then paid back at a steady pan.
   */
  private settle(axis: { at: number; dir: number; turned: number }, next: number, exact: number): number {
    if (this.cut) {
      axis.at = next;
      axis.dir = 0;
      axis.turned = this.steps - TURN_REST;
      return next;
    }
    const dir = Math.sign(next - axis.at);
    if (dir === 0) return axis.at;
    if (axis.dir !== 0 && dir !== axis.dir) {
      if (Math.abs(exact - axis.at) <= 2.5 || this.steps - axis.turned < TURN_REST) return axis.at;
      axis.turned = this.steps;
    }
    axis.dir = dir;
    const most = MAX_PAN * Math.max(1, this.steps - this.placed);
    axis.at += dir * Math.min(most, Math.abs(next - axis.at));
    return axis.at;
  }
}
