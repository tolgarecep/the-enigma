import { TUNING } from './config.ts';
import { isoX, isoY, snap, TX, TY } from './render/iso.ts';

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
  /** Unclamped position on each axis, and which way it last moved. */
  private readonly axisX = { at: 0, dir: 0 };
  private readonly axisY = { at: 0, dir: 0 };
  private cut = true;
  private readonly bounds: { x0: number; y0: number; x1: number; y1: number };

  constructor(levelW: number, levelH: number) {
    const m = TUNING.camera.margin;
    this.bounds = { x0: isoX(0, levelH) - m, x1: isoX(levelW, 0) + m, y0: -m - 34, y1: isoY(levelW, levelH) + m + 20 };
  }

  get minX(): number { return this.bounds.x0; }
  /** How far the camera can travel sideways for a given view width. */
  travel(vw: number): number { return Math.max(0, this.bounds.x1 - this.bounds.x0 - vw); }
  get midY(): number { return (this.bounds.y0 + this.bounds.y1) / 2; }

  /** Cuts straight to him. */
  jump(): void {
    this.ox = this.oy = this.vx = this.vy = this.rx = this.ry = 0;
    this.cut = true;
  }

  /** Fixed-step update: eases toward a point ahead of his velocity (world units per second). */
  step(vx: number, vy: number, dt: number): void {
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
    this.x = clamp(this.settle(this.axisX, snap(px) + this.rx, px + this.ox) - (vw >> 1), b.x0, b.x1, vw);
    this.y = clamp(this.settle(this.axisY, snap(py) + this.ry, py + this.oy) - (vh >> 1) - 10, b.y0, b.y1, vh);
    this.cut = false;
  }

  /**
   * When his movement and the look-ahead nearly cancel, their separate rounding would make the view
   * tremble. So the camera only turns back once it is clearly off, by a couple of pixels.
   */
  private settle(axis: { at: number; dir: number }, next: number, exact: number): number {
    if (this.cut) {
      axis.at = next;
      axis.dir = 0;
      return next;
    }
    const dir = Math.sign(next - axis.at);
    if (dir !== 0 && (dir === axis.dir || axis.dir === 0 || Math.abs(exact - axis.at) > 2.5)) {
      axis.at = next;
      axis.dir = dir;
    }
    return axis.at;
  }
}
