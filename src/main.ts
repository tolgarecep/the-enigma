import { crateSound, Sound, titleSound } from './audio.ts';
import { Camera } from './camera.ts';
import { TUNING } from './config.ts';
import { Input } from './input.ts';
import { LEVEL } from './level.ts';
import { bakeAll } from './render/figure.ts';
import { Renderer, type Frame, type Pose } from './render/renderer.ts';
import { buildWorldArt } from './render/worldArt.ts';
import { Game } from './sim/game.ts';
import { rainAt } from './sim/world.ts';

const DT = 1 / TUNING.tickRate;
const canvas = document.getElementById('game') as HTMLCanvasElement;

async function main(): Promise<void> {
  const game = new Game(LEVEL);
  const input = new Input();
  const sound = new Sound();
  const camera = new Camera(LEVEL);

  // Draw the room, letting the page breathe between stages.
  const build = buildWorldArt(LEVEL, game.solids);
  let step = build.next();
  while (!step.done) {
    await new Promise((r) => setTimeout(r));
    step = build.next();
  }
  const renderer = new Renderer(canvas, step.value, camera);

  // The sprites he needs first are baked now, the rest in spare time while playing.
  const bakery = bakeAll();
  const until = performance.now() + 500;
  while (performance.now() < until && !bakery.next().done);

  const snapshot = (): Frame => {
    const { player, enemies } = game.state;
    const pose = ({ x, y, walked }: Pose): Pose => ({ x, y, walked });
    return { man: pose(player), enemies: enemies.map(pose) };
  };
  let before = snapshot(), after = before;

  const restart = () => {
    game.reset();
    sound.hush();
    camera.jump();
    renderer.reset();
    before = after = snapshot();
  };

  let last = performance.now(), debt = 0;
  const tick = (now: number) => {
    // A long stall (hidden tab) is dropped rather than caught up.
    debt += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (input.takeRestart()) {
      restart();
      debt = 0;
    }
    while (debt >= DT) {
      debt -= DT;
      before = after;
      const { drops, title } = game.state;
      game.step(input.take(), DT);
      const { player, phase } = game.state;
      if (game.state.drops > drops) sound.crate(phase === 'broken');
      if (title < 0 && game.state.title >= 0) sound.title();
      camera.step(player.vx, player.vy, DT);
      after = snapshot();
    }
    const t = debt / DT;
    const mix = (a: Pose, b: Pose): Pose => ({
      x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, walked: a.walked + (b.walked - a.walked) * t,
    });
    const frame: Frame = { man: mix(before.man, after.man), enemies: before.enemies.map((e, i) => mix(e, after.enemies[i])) };
    camera.place(frame.man.x, frame.man.y, renderer.vw, renderer.vh);
    sound.rain(rainAt(LEVEL, frame.man.y));
    renderer.draw(game, frame, now / 1000);
    if (performance.now() - now < 9) bakery.next();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  // Handle for automated checks. Not present in production builds.
  if (import.meta.env.DEV) Object.assign(window, { enigma: { game, camera, renderer, sound, crateSound, titleSound } });
}

void main();
