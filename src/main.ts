import { crateSound, Sound, titleSound } from './audio.ts';
import { Camera } from './camera.ts';
import { TUNING } from './config.ts';
import { Input } from './input.ts';
import type { LevelDef } from './level.ts';
import { LEVEL, SAFEHOUSE } from './level.ts';
import { bakeAll } from './render/figure.ts';
import { capsuleModel, carve, manModel, type Portrait } from './render/portrait.ts';
import { departButton, inside, menuButton } from './render/screens.ts';
import { Renderer, type Frame, type Pose } from './render/renderer.ts';
import { buildWorldArt } from './render/worldArt.ts';
import { Game } from './sim/game.ts';
import { Story } from './sim/story.ts';
import { buildSolids, rainAt, type Solid } from './sim/world.ts';

const DT = 1 / TUNING.tickRate;
const canvas = document.getElementById('game') as HTMLCanvasElement;

async function main(): Promise<void> {
  const game = new Game(LEVEL);
  const input = new Input();
  const sound = new Sound();
  const camera = new Camera(LEVEL);

  // Draw the room, letting the page breathe between stages.
  const paint = async (level: LevelDef, solids: Solid[]) => {
    const build = buildWorldArt(level, solids);
    let step = build.next();
    while (!step.done) {
      await new Promise((r) => setTimeout(r));
      step = build.next();
    }
    return step.value;
  };
  const story = new Story();
  const renderer = new Renderer(canvas, await paint(LEVEL, game.solids), await paint(SAFEHOUSE, buildSolids(SAFEHOUSE)), camera);

  // The sprites he needs first are baked now, the rest in spare time while playing.
  const bakery = bakeAll();
  // The faces of the call come after those. There are minutes to spare before they are needed.
  const studio = (function* () {
    const all: Portrait[] = [];
    for (const m of [capsuleModel(), manModel(0, false, 0), manModel(0, false, 1), manModel(0, true, 0), manModel(1, false, 0.5)]) all.push(yield* carve(m));
    const [capsule, a, b, blink, talk] = all;
    renderer.faces = { capsule, man: { idle: [a, b], blink, talk } };
  })();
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
    story.reset();
    sound.hush();
    camera.jump();
    renderer.reset();
    before = after = snapshot();
  };

  let last = performance.now(), debt = 0, confirm = false;
  /** The mouse in the game's own pixels. */
  const pointer = () => ({ x: Math.floor((input.pointer.x / canvas.clientWidth) * renderer.vw), y: Math.floor((input.pointer.y / canvas.clientHeight) * renderer.vh) });
  /** What there is to click on right now, if anything. */
  const target = () => story.scene === 'prompt' ? departButton(renderer.vw, renderer.vh) : story.scene === 'menu' ? menuButton(renderer.vw, renderer.vh, 0) : null;

  const tick = (now: number) => {
    // A long stall (hidden tab) is dropped rather than caught up.
    debt += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (input.takeRestart()) {
      restart();
      debt = 0;
    }
    const go = input.takeConfirm(), at = pointer(), button = target();
    const over = !!button && inside(button, at.x, at.y);
    canvas.style.cursor = over ? 'pointer' : '';
    // Kept until a step has seen it: a fast screen can draw twice between steps.
    confirm ||= go.key || (go.click && (over || !button));
    while (debt >= DT) {
      debt -= DT;
      before = after;
      const { drops, title } = game.state;
      game.step(input.take(), DT);
      const { player, phase } = game.state;
      if (game.state.drops > drops) sound.crate(phase === 'broken');
      if (phase === 'finished' && story.scene === 'none') story.begin();
      story.step(DT, confirm);
      confirm = false;
      for (const e of story.events.splice(0)) sound.play(e);
      if (title < 0 && game.state.title >= 0) sound.title();
      camera.step(player.vx, player.vy, DT);
      after = snapshot();
    }
    if (story.chosen === 'again') restart();
    const t = debt / DT;
    const mix = (a: Pose, b: Pose): Pose => ({
      x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, walked: a.walked + (b.walked - a.walked) * t,
    });
    const frame: Frame = { man: mix(before.man, after.man), enemies: before.enemies.map((e, i) => mix(e, after.enemies[i])) };
    camera.place(frame.man.x, frame.man.y, renderer.vw, renderer.vh);
    const { scene } = story;
    sound.rain(rainAt(LEVEL, frame.man.y) * (scene === 'home' || scene === 'menu' ? 0 : scene === 'call' || scene === 'prompt' ? 0.25 : 1));
    renderer.draw(game, frame, now / 1000, story, at);
    // Spare time goes into sprites and faces. If the call is already up, the faces cannot wait.
    if (scene === 'call' && !renderer.faces) for (let i = 0; i < 40 && !studio.next().done; i++);
    else if (performance.now() - now < 9 && bakery.next().done) studio.next();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  // Handle for automated checks. Not present in production builds.
  if (import.meta.env.DEV) Object.assign(window, { enigma: { game, story, camera, renderer, sound, crateSound, titleSound } });
}

void main();
