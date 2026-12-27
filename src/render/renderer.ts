import type { Camera } from '../camera.ts';
import { TUNING } from '../config.ts';
import { carriedWeight, isLow, type Game } from '../sim/game.ts';
import { rainAt, sandHeight } from '../sim/world.ts';
import { FAN_RAYS, hiddenAt, sightFan, type Viewer } from '../sim/sight.ts';
import { Backdrop } from './backdrop.ts';
import { homeAt, HOME, liftAt, type Story } from '../sim/story.ts';
import { brokenCrateSprite, crateSprite, droneSprite, figureSprite, packSprite, ROTOR_FRAMES, IDLE_FRAMES, strideLength, WALK_FRAMES, type Look, type Sprite } from './figure.ts';
import { GLYPHS, textWidth } from './font.ts';
import { bayer, hash, isoX, isoY, snap, SUN, TX, TY, TZ } from './iso.ts';
import { C, GHOSTLY, MARK, MOONLIT, PALETTE, tablesFor, type Tables } from './palette.ts';
import { departButton, drawCall, drawMenu, fade, inside, type Faces, type Painter } from './screens.ts';
import { drawTitle, TITLE_LENGTH } from './title.ts';
import { rain, splashes } from './weather.ts';
import type { WorldArt } from './worldArt.ts';

/** Where one person is to be drawn: positions already interpolated between simulation steps. */
export interface Pose { x: number; y: number; walked: number }
export interface Frame { man: Pose; enemies: Pose[] }

interface Actor {
  sprite: Sprite;
  x: number; y: number;
  /** Height he stands at. */
  up: number;
  sx: number; sy: number;
  who: 'man' | 'enemy' | 'crate' | 'thing';
  /** For enemies: how much of him is there, and whether as a ghost. */
  solid: number;
  ghost: boolean;
}

/** Turns distance walked into a walk frame, surviving changes of stride. */
class Gait {
  private phase = 0;
  private last = 0;
  frame(walked: number, stride: number): number {
    if (walked < this.last) this.last = walked;
    this.phase = (this.phase + (walked - this.last) / stride) % 1;
    this.last = walked;
    return Math.floor(this.phase * WALK_FRAMES) % WALK_FRAMES;
  }
}

/** Where the view sits. The follow camera, or a fixed one indoors. */
type View = Pick<Camera, 'x' | 'y' | 'minX' | 'home'>;

export class Renderer implements Painter {
  /** The faces of the call, once sculpted. */
  faces: Faces | null = null;
  vw = 0;
  vh = 0;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly outside: WorldArt;
  private readonly inside: WorldArt;
  private world: WorldArt;
  private readonly follow: Camera;
  private cam: View;
  private image!: ImageData;
  out!: Uint32Array;
  // The frame before it becomes colour.
  private idx!: Uint8Array;
  private dark!: Uint8Array;
  private mark!: Uint8Array;
  /** MOONLIT where the moon reaches, else 0. */
  private moon!: Uint8Array;
  private floor!: Uint8Array;
  private depth!: Float32Array;
  private z!: Float32Array;
  private backdrop!: Backdrop;
  private readonly crate = crateSprite();
  private readonly brokenCrate = brokenCrateSprite();
  private readonly pack = packSprite();
  private readonly drone = Array.from({ length: ROTOR_FRAMES }, (_, i) => droneSprite(i));
  private gaits: Gait[] = [];
  private window = 0;
  private lastTime = 0;
  /** Seconds since the crate went on his back, for the first hint. */
  private carriedFor = 0;
  private darkFor = 0;
  /** Seconds since he first carried it onto sand. */
  private sandFor = 0;
  private tables: Tables = tablesFor(0);
  /** Sunlight only reaches things higher than this. It climbs as the sun sinks. */
  private sunLine = -99;
  /** 0 to 1 at the very end of dusk. The moon shines from where the sun did. */
  private moonlight = 0;

  constructor(canvas: HTMLCanvasElement, world: WorldArt, room: WorldArt, cam: Camera) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.world = this.outside = world;
    this.inside = room;
    this.cam = this.follow = cam;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  /** Whole-number pixel scale, then as many of those pixels as cover the window. */
  private resize(): void {
    const dpr = devicePixelRatio || 1;
    const dw = Math.max(1, Math.round(innerWidth * dpr)), dh = Math.max(1, Math.round(innerHeight * dpr));
    const scale = Math.max(1, Math.round(Math.min(dw / TUNING.view.width, dh / TUNING.view.height)));
    const vw = Math.ceil(dw / scale), vh = Math.ceil(dh / scale);
    this.canvas.style.width = `${(vw * scale) / dpr}px`;
    this.canvas.style.height = `${(vh * scale) / dpr}px`;
    if (vw === this.vw && vh === this.vh) return;
    this.vw = this.canvas.width = vw;
    this.vh = this.canvas.height = vh;
    this.image = this.ctx.createImageData(vw, vh);
    this.out = new Uint32Array(this.image.data.buffer);
    const n = vw * vh;
    this.idx = new Uint8Array(n);
    this.dark = new Uint8Array(n);
    this.mark = new Uint8Array(n);
    this.moon = new Uint8Array(n);
    this.floor = new Uint8Array(n);
    this.depth = new Float32Array(n);
    this.z = new Float32Array(n);
    this.backdrop = new Backdrop(vw, vh, this.follow.travel(vw), this.follow.home.x - this.follow.minX);
  }

  /** Forget walk cycles and the see-through window. */
  reset(): void {
    this.gaits = [];
    this.window = 0;
    this.carriedFor = this.darkFor = this.sandFor = 0;
  }

  /** `pointer` is the mouse in screen pixels of the game. */
  draw(game: Game, frame: Frame, now: number, story: Story, pointer: { x: number; y: number }): void {
    const { scene } = story;
    if (scene === 'home' || scene === 'menu') this.room(story, now, pointer);
    // Once the call fills the screen there is no need to draw what lies behind it.
    else if ((scene === 'call' && story.t >= TUNING.story.open) || scene === 'prompt') {
      drawCall(this, story, this.faces, now, 1, scene === 'prompt' && inside(departButton(this.vw, this.vh), pointer.x, pointer.y));
      this.lastTime = now;
    } else {
      this.field(game, frame, now, story);
      if (scene === 'call') drawCall(this, story, this.faces, now, story.t / TUNING.story.open, false);
      if (scene === 'lift') {
        if (story.t < TUNING.story.close) drawCall(this, story, this.faces, now, 1 - story.t / TUNING.story.close, false);
        fade(this, (story.t - TUNING.story.gone + 1.3) / 1.2);
      }
    }
    this.ctx.putImageData(this.image, 0, 0);
  }

  /** The safehouse, seen from a fixed spot with room for the menu beside it. */
  private room(story: Story, now: number, pointer: { x: number; y: number }): void {
    const { out, vw, vh } = this, t = story.scene === 'home' ? story.t : HOME.end + story.t, h = homeAt(t);
    this.lastTime = now;
    this.world = this.inside;
    const x = 16 - Math.round(vw * 0.35), y = 42 - (vh >> 1);
    this.cam = { x, y, minX: x, home: { x, y } };
    this.tables = tablesFor(0.12);
    this.sunLine = -99;
    this.moonlight = this.window = 0;
    const place = (sprite: Sprite, px: number, py: number, up: number, who: Actor['who']): Actor =>
      ({ sprite, x: px, y: py, up, who, solid: 1, ghost: false, sx: snap(isoX(px, py)) - x, sy: snap(isoY(px, py, up)) - y });
    const f = h.moving ? Math.floor((h.walked / strideLength(h.look)) * WALK_FRAMES) % WALK_FRAMES : Math.floor(now * 1.7) % IDLE_FRAMES;
    const actors = [place(figureSprite(h.look, h.facing, h.moving, f), h.x, h.y, 0, 'man')];
    if (h.pack) actors.push(place(this.pack, h.pack.x, h.pack.y, h.pack.z, 'thing'));
    this.drawWorld(actors[0], 0, true);
    for (const a of actors) this.castShadow(a);
    for (let k = 0; k < out.length; k++) out[k] = this.tables.plain[this.idx[k]];
    actors.sort((a, b) => a.x + a.y - b.x - b.y);
    for (const a of actors) this.drawActor(a, false);
    this.dust(now, 9, 7, 70);
    fade(this, 1 - (t - 0.1) / HOME.fade);
    if (story.scene === 'menu') drawMenu(this, story.t, pointer);
    this.world = this.outside;
    this.cam = this.follow;
  }

  private field(game: Game, frame: Frame, now: number, story: Story): void {
    const { cam, out } = this;
    const s = game.state, p = s.player;
    const dt = Math.min(0.1, now - this.lastTime);
    this.lastTime = now;

    const loaded = s.items.some((i) => i.carried);
    this.darkFor = s.night >= 1 ? this.darkFor + dt : 0;
    this.tables = tablesFor(s.night * s.night * (3 - 2 * s.night));
    this.sunLine = s.night > 0 ? s.night * 6.5 - 0.6 : -99;
    this.moonlight = Math.max(0, (s.night - 0.7) / 0.3);
    this.carriedFor = loaded ? this.carriedFor + dt : 0;
    if (this.sandFor > 0 || (loaded && p.sand > 0.4)) this.sandFor += dt;
    const wet = rainAt(game.level, frame.man.y);
    const ground = (x: number, y: number) => sandHeight(game.level, x, y);
    const actors: Actor[] = [];
    const add = (sprite: Sprite, x: number, y: number, who: Actor['who'], up = 0) => {
      actors.push({ sprite, x, y, up, who, solid: 1, ghost: false, sx: snap(isoX(x, y)) - cam.x, sy: snap(isoY(x, y, up)) - cam.y });
    };
    const figure = (look: Look, facing: number, speed: number, pose: Pose, n: number, who: Actor['who'], up = 0) => {
      const gait = (this.gaits[n] ??= new Gait());
      const f = gait.frame(pose.walked, strideLength(look));
      const moving = speed > 0.12;
      add(figureSprite(look, facing, moving, moving ? f : Math.floor(now * 2.2 + n * 1.3) % IDLE_FRAMES), pose.x, pose.y, who, up);
    };
    figure({ kind: 'man', crouched: isLow(p), loaded: loaded && p.lifting < TUNING.player.liftTime * 0.45,
      tilt: Math.sign(p.tip) * (Math.abs(p.tip) > 0.55 ? 2 : Math.abs(p.tip) > 0.2 ? 1 : 0) || 0 },
      p.facing, p.speed, frame.man, 0, 'man', ground(frame.man.x, frame.man.y));
    s.enemies.forEach((e, i) => figure({ kind: e.def.outfit, crouched: false, loaded: false }, e.facing, e.form === 'man' ? e.speed : 0, frame.enemies[i], i + 1, 'enemy',
      e.z + (e.form === 'man' ? 0 : s.night * (0.16 + Math.sin(now * 1.7 + i * 2) * 0.06))));
    s.enemies.forEach((e, i) => {
      // The man thins out to nothing in the first half of dusk. Something else gathers in the last part.
      if (e.form === 'man') return;
      const a = actors[i + 1];
      a.ghost = s.night > 0.5;
      a.solid = a.ghost ? Math.max(0, (s.night - 0.7) / 0.3) : 1 - s.night / 0.45;
    });
    const { scene } = story;
    if (scene === 'lift' && story.t > TUNING.story.close) {
      // The drone comes down for him, and takes him up and away.
      const l = liftAt(story.t), { x, y } = frame.man, z = ground(x, y);
      const mx = x - l.drift, my = y + l.drift * 0.2, sway = Math.floor(now * 2.2) % IDLE_FRAMES;
      const reaching = story.t > TUNING.story.grip - 0.35;
      actors.length = 0;
      add(figureSprite({ kind: 'man', crouched: false, loaded: false, pose: reaching ? 'hang' : undefined }, Math.PI * 0.75, false, sway), mx, my, 'man', z + l.man);
      add(this.drone[Math.floor(now * 30) % ROTOR_FRAMES], mx, my + 0.01, 'thing', z + l.drone + Math.sin(now * 2.6) * (l.held ? 0 : 0.08));
    }
    const man = actors[0];
    const lifting = p.lifting >= TUNING.player.liftTime * 0.45;
    for (const i of s.items) {
      if (i.carried && !lifting) continue;
      // Thrown: off his shoulders, up a little, and down.
      const f = 1 - i.air / TUNING.balance.throwTime;
      const x = i.fromX + (i.x - i.fromX) * f, y = i.fromY + (i.y - i.fromY) * f;
      add(i.health > 0 ? this.crate : this.brokenCrate, x, y, 'crate', ground(x, y) + (i.air > 0 ? 1.5 * (1 - f) + 1.8 * f * (1 - f) : 0));
    }

    this.updateWindow(man, dt);
    this.drawWorld(man, s.night);
    for (const a of actors) if (!a.ghost) this.castShadow(a);
    if (scene === 'none') s.enemies.forEach((e, i) => e.form !== 'changing' && this.viewCone({ x: frame.enemies[i].x, y: frame.enemies[i].y, facing: e.facing, vision: e.vision }, e.suspicion > 0, e.form === 'ghost', game));
    this.noiseRing(game);
    this.exitMark(game, loaded, now);

    const over = s.phase === 'caught' || s.phase === 'broken';
    for (let k = 0; k < out.length; k++) out[k] = this.tables.marks[this.mark[k] + this.moon[k]][this.idx[k]];
    if (over) for (let k = 0; k < out.length; k++) out[k] = this.tables.fade[this.idx[k]];

    const view = { out, vw: this.vw, vh: this.vh, camX: cam.x, camY: cam.y };
    if (wet > 0 && !over) splashes(view, this.floor, wet, now);
    actors.sort((a, b) => a.x + a.y - b.x - b.y);
    for (const a of actors) this.drawActor(a, a.who === 'man' && p.cover === 'hidden' && this.threatened(game) && !over);
    this.dust(now);
    if (wet > 0 && !over) rain(view, wet, now);
    if (scene === 'none' || scene === 'arrive') this.interface(game, actors, man, frame, now);
    if (s.phase === 'playing') drawTitle(out, this.vw, this.vh, s.title);
  }

  /** Is anyone near enough for hiding to matter? */
  private threatened(game: Game): boolean {
    const { player, enemies } = game.state;
    return enemies.some((e) => e.form !== 'changing' && Math.hypot(e.x - player.x, e.y - player.y) < e.vision.range * 1.35);
  }

  /** Opens a window through tall things when they cover him, closes it when they no longer do. */
  private updateWindow(man: Actor, dt: number): void {
    const { world, cam } = this;
    const { sprite: sp } = man, L = world.full, d0 = man.x + man.y;
    let covered = 0, total = 0;
    for (let y = 0; y < sp.h; y += 2) for (let x = 0; x < sp.w; x += 2) {
      if (sp.lit[y * sp.w + x] === 255) continue;
      total++;
      const wx = man.sx + cam.x + sp.x + x - world.ox, wy = man.sy + cam.y + sp.y + y - world.oy;
      if (wx < 0 || wy < 0 || wx >= world.w || wy >= world.h) continue;
      const k = wy * world.w + wx;
      if (L.depth[k] > d0 + 0.6 && world.cut.depth[k] < L.depth[k] - 0.05) covered++;
    }
    const target = covered > total * 0.12 ? 50 : 0;
    this.window += Math.max(-260 * dt, Math.min(260 * dt, target - this.window));
  }

  private drawWorld(man: Actor, night: number, indoors = false): void {
    const { world, cam, vw, vh, idx, dark, depth, z, floor, backdrop, moon, moonlight } = this;
    const { full, cut } = world;
    backdrop.aim(cam.x - cam.minX, Math.min(cam.y + vh / 2 - cam.home.y, 270), night);
    this.mark.fill(0);
    const R = this.window, front = man.x + man.y + 0.35, cx = man.sx, cy = man.sy - 16;
    for (let y = 0; y < vh; y++) {
      const wy = y + cam.y - world.oy;
      for (let x = 0; x < vw; x++) {
        const o = y * vw + x, wx = x + cam.x - world.ox;
        const k = wx >= 0 && wy >= 0 && wx < world.w && wy < world.h ? wy * world.w + wx : -1;
        let L = full;
        if (R > 0 && k >= 0 && full.depth[k] > front) {
          const r = Math.hypot(x - cx, (y - cy) * 1.15);
          if (r < R - bayer(wx, wy) * 9) L = cut;
        }
        moon[o] = 0;
        const c = k >= 0 ? L.color[k] : 255;
        if (c === 255) {
          idx[o] = dark[o] = indoors ? C.outline : backdrop.sample(x, y);
          depth[o] = -1e9;
          z[o] = 0;
          floor[o] = 0;
        } else {
          idx[o] = c;
          if (L.z[k] < this.sunLine + bayer(wx, wy) * 0.7) {
            if (c !== L.shaded[k] && bayer(wx, wy) < moonlight) moon[o] = MOONLIT;
            else idx[o] = L.shaded[k];
          }
          dark[o] = L.shaded[k];
          depth[o] = L.depth[k];
          z[o] = L.z[k];
          floor[o] = L.floor[k];
        }
      }
    }
  }

  /** Someone's long shadow, falling correctly over whatever it lands on. */
  private castShadow(a: Actor): void {
    const { vw, vh, cam, idx, dark, depth, z, moon } = this;
    const { cast } = a.sprite;
    // From up on a tower it falls well below and beyond where he stands.
    const reach = a.up / SUN.z;
    const fx = isoX(-SUN.x * reach, -SUN.y * reach), fy = isoY(-SUN.x * reach, -SUN.y * reach) + a.up * TZ;
    const x0 = Math.max(0, a.sx + cast.x - 2), x1 = Math.min(vw, Math.ceil(a.sx + cast.x + cast.w + 2 + fx));
    const y0 = Math.max(0, a.sy + cast.y - 50), y1 = Math.min(vh, Math.ceil(a.sy + cast.y + cast.h + fy));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const k = y * vw + x;
      if (depth[k] < -1e8 || idx[k] === dark[k]) continue;
      let mx = x - a.sx - cast.x, my = y - a.sy - cast.y;
      const h = z[k] - a.up;
      if (Math.abs(h) > 0.01) {
        // Follow the sunbeam from this pixel to the level he stands on and look there instead.
        const t = h / SUN.z, u = (x + cam.x + 0.5) / TX;
        const wx = (depth[k] + u) / 2, wy = (depth[k] - u) / 2;
        if ((wx - a.x) * SUN.x + (wy - a.y) * SUN.y > 0.35) continue;
        const gx = wx - SUN.x * t, gy = wy - SUN.y * t;
        mx = Math.floor((gx - gy) * TX - (a.x - a.y) * TX - cast.x);
        my = Math.floor((gx + gy) * TY - (a.x + a.y) * TY - cast.y);
      }
      if (mx >= 0 && my >= 0 && mx < cast.w && my < cast.h && cast.bits[my * cast.w + mx]) {
        idx[k] = dark[k];
        moon[k] = 0;
      }
    }
  }

  /** Paints what an enemy sees on the ground, using the same ray fan the sight rules describe. */
  private viewCone(v: Viewer, alert: boolean, ghost: boolean, game: Game): void {
    const { vw, vh, cam, depth, floor, mark } = this;
    const R = v.vision.range;
    const sx = isoX(v.x, v.y) - cam.x, sy = isoY(v.x, v.y) - cam.y, rx = R * Math.SQRT2 * TX, ry = R * Math.SQRT2 * TY;
    if (sx + rx < 0 || sx - rx > vw || sy + ry < 0 || sy - ry > vh) return;
    const fan = sightFan(v, game.solids);
    const x0 = Math.max(0, Math.floor(sx - rx)), x1 = Math.min(vw, Math.ceil(sx + rx));
    const y0 = Math.max(0, Math.floor(sy - ry)), y1 = Math.min(vh, Math.ceil(sy + ry));
    const fill = alert ? MARK.alert : ghost ? MARK.ghost : MARK.cone;
    const line = alert ? MARK.alertEdge : ghost ? MARK.ghostEdge : MARK.edge;
    const width = (FAN_RAYS - 1) * fan.step;
    const cos = Math.cos(v.facing), sin = Math.sin(v.facing), minCos = Math.cos(width / 2 + 0.02);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const k = y * vw + x;
      if (!floor[k]) continue;
      const u = (x + cam.x + 0.5) / TX;
      const dx = (depth[k] + u) / 2 - v.x, dy = (depth[k] - u) / 2 - v.y;
      const d = Math.hypot(dx, dy);
      if (d > R || d < 0.3 || dx * cos + dy * sin < d * minCos) continue;
      let a = Math.atan2(dy, dx) - fan.start;
      a -= Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));
      const i = Math.round(a / fan.step);
      if (i < 0 || i >= FAN_RAYS ) continue;
      const low = hiddenAt(fan.crouched[i], d);
      if (low && hiddenAt(fan.standing[i], d)) continue;
      if (d > R - 0.1 || a * d < 0.07 || (width - a) * d < 0.07) { mark[k] = line; continue; }
      // Ground that is only safe crouched is hatched. The hatch is fixed to the world, not the screen.
      if (!low) { if (mark[k] !== line) mark[k] = fill; } else if (((x + cam.x) + 2 * (y + cam.y)) % 6 === 0 && !mark[k]) mark[k] = fill;
    }
  }

  /** The sound of a drop running out over the ground, as far as it can be heard. */
  private noiseRing(game: Game): void {
    const { noise } = game.state, life = 0.55;
    if (!noise || noise.age > life) return;
    const { vw, vh, cam, depth, floor, mark } = this;
    const R = TUNING.noise.radius, t = noise.age / life, r = R * (1 - (1 - t) ** 2);
    const sx = isoX(noise.x, noise.y) - cam.x, sy = isoY(noise.x, noise.y) - cam.y, rx = r * Math.SQRT2 * TX, ry = r * Math.SQRT2 * TY;
    for (let y = Math.max(0, Math.floor(sy - ry)); y < Math.min(vh, sy + ry + 1); y++) {
      for (let x = Math.max(0, Math.floor(sx - rx)); x < Math.min(vw, sx + rx + 1); x++) {
        const k = y * vw + x;
        if (!floor[k]) continue;
        const u = (x + cam.x + 0.5) / TX;
        const d = Math.hypot((depth[k] + u) / 2 - noise.x, (depth[k] - u) / 2 - noise.y);
        // A crisp front with a tail that breaks up behind it, all of it thinning as it goes.
        if (d > r || d < r - 0.9) continue;
        const strength = d > r - 0.13 ? 1.4 - t * 0.7 : (1 - (r - d) / 0.9) * 0.5 * (1 - t);
        if (bayer(x + cam.x, y + cam.y) < strength) mark[k] = MARK.exit;
      }
    }
  }

  /** Corner marks on the ground where the crate has to go. */
  private exitMark(game: Game, loaded: boolean, now: number): void {
    if (!loaded || (game.state.phase === 'playing' && now % 1 > 0.72)) return;
    const { exit } = game.level, { vw, vh, cam, depth, floor, mark } = this;
    const xs = [isoX(exit.x0, exit.y1), isoX(exit.x1, exit.y0)], ys = [isoY(exit.x0, exit.y0), isoY(exit.x1, exit.y1)];
    for (let y = Math.max(0, Math.floor(ys[0] - cam.y)); y < Math.min(vh, ys[1] - cam.y + 1); y++) {
      for (let x = Math.max(0, Math.floor(xs[0] - cam.x)); x < Math.min(vw, xs[1] - cam.x + 1); x++) {
        const k = y * vw + x;
        if (!floor[k]) continue;
        const u = (x + cam.x + 0.5) / TX, wx = (depth[k] + u) / 2, wy = (depth[k] - u) / 2;
        const a = Math.min(wx - exit.x0, exit.x1 - wx), b = Math.min(wy - exit.y0, exit.y1 - wy);
        if (a >= 0 && b >= 0 && Math.min(a, b) < 0.13 && Math.max(a, b) < 1) mark[k] = MARK.exit;
      }
    }
  }

  private drawActor(a: Actor, hidden: boolean): void {
    const { vw, vh, depth, out, cam, world } = this;
    const s = a.sprite, base = a.x + a.y;
    if (a.solid <= 0) return;
    const table = hidden ? this.tables.hidden : this.tables.people;
    // Sunlight is tested up his height, so he passes into shadow from the feet up.
    const sunlit: boolean[] = [];
    for (let i = 0; i < 14; i++) sunlit.push((0.1 + i * 0.2 > this.sunLine || this.moonlight > 0.5) && world.sun.lit(a.x, a.y, a.up + 0.1 + i * 0.2, 0.02));
    for (let y = 0; y < s.h; y++) {
      const Y = a.sy + s.y + y;
      if (Y < 0 || Y >= vh) continue;
      for (let x = 0; x < s.w; x++) {
        const X = a.sx + s.x + x;
        if (X < 0 || X >= vw) continue;
        const o = y * s.w + x;
        if (s.lit[o] === 255) continue;
        const k = Y * vw + X;
        // Fading in or out, grain by grain, and a ghost has no feet.
        const whole = a.ghost ? Math.min(a.solid, 0.92, s.z[o] * 1.5 - 0.1) : a.solid;
        if (whole < 1 && bayer(x, y) >= whole) continue;
        // Arms and pack may reach over a wall he stands against, so his depth is kept shallow.
        const d = base + 0.3 + Math.max(-0.15, Math.min(a.who === 'crate' ? 1 : 0.3, s.depth[o]));
        if (d < depth[k]) {
          // Behind something: keep a flat, open-weave silhouette.
          if (((X + cam.x + Y + cam.y) & 1) === 0) out[k] = PALETTE[a.who === 'man' ? C.teal : a.ghost ? C.ghost[2] : a.who === 'enemy' ? C.redDark : C.amber];
          continue;
        }
        depth[k] = d;
        const on = sunlit[Math.max(0, Math.min(13, Math.round(s.z[o] * 5)))];
        out[k] = a.ghost ? PALETTE[GHOSTLY[s.lit[o]]] : table[on ? s.lit[o] : s.shade[o]];
      }
    }
  }

  /** Motes drifting in the last light. */
  private dust(now: number, W = 36.5, H = 36.5, count = 150): void {
    const { cam, world, vw, vh, depth, out } = this;
    for (let i = 0; i < count; i++) {
      const x = (hash(i, 1) * W + now * (0.22 + hash(i, 4) * 0.2)) % W, y = (hash(i, 2) * H + Math.sin(now * 0.3 + i) * 0.4 + H) % H;
      const z = 0.4 + hash(i, 3) * 2 + Math.sin(now * 0.7 + i * 2) * 0.2;
      const X = Math.floor(isoX(x, y)) - cam.x, Y = Math.floor(isoY(x, y) - z * TZ) - cam.y;
      if (X < 0 || Y < 0 || X >= vw || Y >= vh) continue;
      const k = Y * vw + X;
      if (z < this.sunLine || depth[k] > x + y || depth[k] < -1e8 || !world.sun.lit(x, y, z)) continue;
      out[k] = PALETTE[C.amber];
    }
  }

  // --- Interface ------------------------------------------------------------------------------

  dot(x: number, y: number, c: number): void {
    if (x >= 0 && y >= 0 && x < this.vw && y < this.vh) this.out[y * this.vw + x] = PALETTE[c];
  }
  rect(x: number, y: number, w: number, h: number, c: number): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.dot(x + i, y + j, c);
  }
  text(s: string, x: number, y: number, c: number): void {
    const plot = (dx: number, dy: number, col: number) => [...s].forEach((ch, i) =>
      GLYPHS[ch]?.forEach((row, j) => { for (let q = 0; q < 5; q++) if (row[q] === '#') this.dot(x + i * 6 + q + dx, y + j + dy, col); }));
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]]) plot(dx, dy, C.outline);
    plot(0, 0, c);
  }
  private art(rows: string[], x: number, y: number, colors: Record<string, number>): void {
    rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch !== ' ') this.dot(x + i, y + j, colors[ch]); }));
  }

  /** Drops the crate can still take, one block each. The one just lost flashes before it goes. */
  private healthBar(x: number, y: number, game: Game): void {
    const { items, noise } = game.state, { health, type } = items[0], full = TUNING.items[type].health;
    const w = 7, c = health === 1 ? C.red : health < full ? C.amber : C.tealBright;
    this.rect(x, y, full * (w + 1) + 1, 5, C.outline);
    for (let i = 0; i < full; i++) {
      const lost = i === health && noise && noise.age < 0.9 && noise.age % 0.18 < 0.1;
      this.rect(x + 1 + i * (w + 1), y + 1, w, 3, i < health ? c : lost ? C.bright : C.shadow);
    }
  }

  /** The load's balance, at his feet. Left end is his left; the key to press lights up. */
  private balanceBar(man: Actor, tip: number): void {
    const x = man.sx, y = man.sy + 10, half = 17;
    const hot = Math.abs(tip) > 0.55 ? C.red : Math.abs(tip) > 0.2 ? C.amber : C.tealBright;
    this.rect(x - half - 1, y, half * 2 + 3, 5, C.outline);
    this.rect(x - half, y + 1, half * 2 + 1, 3, C.shadow);
    this.rect(x, y + 1, 1, 3, C.dim);
    this.rect(x + Math.round(tip * (half - 1)) - 1, y - 1, 3, 7, hot);
    for (const [key, side] of [['Q', -1], ['E', 1]] as const) {
      const wanted = tip * side < -0.2;
      const kx = x + side * (half + 7) - 2;
      this.rect(kx - 2, y - 3, 9, 11, C.outline);
      if (wanted) this.rect(kx - 1, y - 2, 7, 9, hot);
      GLYPHS[key].forEach((r, j) => [...r].forEach((c, i) => { if (c === '#') this.dot(kx + i, y - 1 + j, wanted ? C.outline : C.dim); }));
    }
  }

  private interface(game: Game, actors: Actor[], man: Actor, frame: Frame, now: number): void {
    const { vw, vh, cam } = this;
    const s = game.state, p = s.player;
    const kg = carriedWeight(s.items);

    // Suspicion over each enemy.
    s.enemies.forEach((e, i) => {
      if (e.form === 'changing') return;
      const f = frame.enemies[i];
      const x = snap(isoX(f.x, f.y)) - cam.x, y = snap(isoY(f.x, f.y, e.z)) - cam.y - 52;
      const full = Math.round(e.suspicion * 13);
      this.rect(x - 8, y - 1, 17, 6, C.outline);
      this.rect(x - 7, y, 15, 4, e.suspicion > 0 ? C.dim : C.shadow);
      this.rect(x - 6, y + 1, 13, 2, C.outline);
      this.rect(x - 6, y + 1, full, 2, e.suspicion > 0.6 ? C.red : C.amber);
      if (e.suspicion > TUNING.suspicion.noticeAt || e.heard) {
        const hot = e.suspicion >= 1 ? C.red : C.amber;
        const g = e.suspicion > 0.6 ? ['ooooo', 'o##o ', 'o##o ', 'o##o ', 'o##o ', 'ooooo', 'o##o ', 'ooooo'].map((r) => r.slice(0, 4))
          : ['oooooo', 'o####o', 'ooo##o', ' o##oo', ' o##o ', ' oooo ', ' o##o ', ' oooo '];
        this.art(g, x - (g[0].length >> 1), y - 10, { o: C.outline, '#': hot });
      }
    });

    // An eye over the man: shut when nobody could see him, open when somebody could, red when seen.
    if (s.phase === 'playing' && this.threatened(game)) {
      const low = isLow(p);
      const x = man.sx - 5, y = man.sy - (low ? 36 : 52) - (kg > 0 && !low ? 5 : 0);
      if (p.cover === 'hidden') {
        this.art(['           ', ' oo     oo ', 'o##ooooo##o', ' oo#####oo ', ' o#o#o#o#o ', '  o o o o  '], x, y, { o: C.outline, '#': C.tealBright });
      } else {
        const c = p.cover === 'seen' ? C.red : C.text;
        this.art(['  ooooooo  ', ' o#######o ', 'o##ooo###o '.replace('ooo###o ', 'oxxo###o').slice(0, 11), 'o##oxxo##o ', ' o#######o ', '  ooooooo  '], x, y, { o: C.outline, '#': c, x: c });
      }
    }

    // Key prompt over the crate.
    const item = s.phase === 'playing' ? game.itemInReach() : null;
    for (const a of actors) {
      if (a.who !== 'crate' || p.lifting > 0 || s.phase === 'broken' || s.phase === 'finished') continue;
      // Its health shows beside it as soon as it has been hurt.
      if (s.drops > 0) this.healthBar(a.sx - 12, a.sy + 9, game);
      const y = a.sy - 31 + Math.round(Math.sin(now * 3) * 1.4);
      if (item) {
        this.rect(a.sx - 6, y - 2, 13, 13, C.outline);
        this.rect(a.sx - 5, y - 1, 11, 11, C.text);
        GLYPHS.E.forEach((r, j) => [...r].forEach((c, i) => { if (c === '#') this.dot(a.sx - 2 + i, y + 1 + j, C.outline); }));
      } else {
        this.art(['ooooooo', 'o#####o', ' o###o ', '  o#o  ', '   o   '], a.sx - 3, y + 4, { o: C.outline, '#': C.amber });
      }
    }

    if (kg > 0 && s.phase === 'playing' && p.lifting <= 0) this.balanceBar(man, p.tip);

    // Load, bottom right.
    const label = `${kg} KG`;
    const bx = vw - 58;
    this.art([' ooooooo ', 'o#######o', 'o#ooooo#o', 'o#######o', 'o#o###o#o', 'o#ooooo#o', 'o#######o', ' ooooooo '], bx - 13, vh - 17, { o: C.outline, '#': kg ? C.amber : C.dim });
    this.text(label, bx, vh - 19, kg ? C.bright : C.text);
    this.rect(bx - 1, vh - 10, 50, 4, C.outline);
    this.rect(bx, vh - 9, 48, 2, C.shadow);
    this.rect(bx, vh - 9, Math.round(48 * Math.min(1, kg / TUNING.weight.hudFull)), 2, C.amber);

    this.text('CRATE', bx - 13, vh - 32, C.text);
    this.healthBar(bx + 22, vh - 31, game);

    // Controls, bottom left.
    let x = 8;
    const moves = [['WASD', 'MOVE'], ['SHIFT', 'CROUCH'], kg > 0 ? ['Q/E', 'BALANCE'] : ['E', 'LIFT']];
    for (const [key, what] of [...(s.phase === 'finished' ? [] : moves), ['R', 'RESTART']]) {
      this.text(key, x, vh - 14, C.text);
      x += textWidth(key) + 5;
      this.text(what, x, vh - 14, C.soft);
      x += textWidth(what) + 11;
    }

    const centre = (t: string, y: number, c: number) => this.text(t, (vw - textWidth(t)) >> 1, y, c);
    if (s.phase === 'playing') {
      const { health } = s.items[0];
      if (s.drops > 0 && s.noise!.age < 4) {
        centre(health === 1 ? 'ONE MORE DROP WILL BREAK THE CRATE.' : `${health} MORE DROPS WILL BREAK THE CRATE.`, 14, health === 1 ? C.red : C.text);
      } else if (kg === 0 && s.time < 6) centre('FIND THE CRATE IN THE RUIN.', 14, C.text);
      else if (kg > 0 && this.carriedFor < 6) {
        centre('TURNING TIPS THE LOAD.', 14, C.text);
        centre('LEAN INTO THE TURN: Q LEFT - E RIGHT', 25, C.text);
      } else if (s.night >= 1 && this.darkFor < 5) centre('THE DEAD WALK THROUGH WALLS.', 14, C.ghost[4]);
      else if (kg > 0 && this.carriedFor > 11 && this.carriedFor < 17 && s.title < 0) centre('GO OUT THE WAY YOU CAME, THEN DOWN THE LONG ROAD.', 14, C.text);
      else if (this.sandFor > 0 && this.sandFor < 5 && s.title > TITLE_LENGTH) centre('SAND IS SLOW AND GIVES UNDERFOOT. GO ROUND IT WHERE YOU CAN.', 14, C.text);
      return;
    }
    const lost = s.phase !== 'finished';
    const y = 10, grow = Math.min(1, s.phaseTime * 6), half = Math.round((vw / 2) * grow);
    this.rect((vw >> 1) - half, y, half * 2, 34, C.outline);
    this.rect((vw >> 1) - half, y + 1, half * 2, 1, lost ? C.red : C.amber);
    this.rect((vw >> 1) - half, y + 32, half * 2, 1, lost ? C.red : C.amber);
    if (grow < 1) return;
    const t = Math.floor(s.time), time = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    centre(s.phase === 'caught' ? 'CAUGHT' : s.phase === 'broken' ? 'THE CRATE IS BROKEN' : `CRATE DELIVERED - ${time}`, y + 7, lost ? C.orange : C.bright);
    if (lost) centre('PRESS R TO TRY AGAIN', y + 20, C.text);
    else if (s.phaseTime > 1.1 && s.phaseTime % 0.4 < 0.28) centre('INCOMING CALL', y + 20, C.tealBright);
  }
}
