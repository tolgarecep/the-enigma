# the-enigma
A pixel-art, isometric action-adventure stealth game based on the first-principles challenges of cargo delivery and tactical espionage.

Get into the ruin, lift the supply crate, carry it back to the flags where you came in.

```bash
npm install
npm run dev
```

Pushing to `main` publishes the game to https://tolgarecep.github.io/the-enigma/.

| Key | |
| --- | --- |
| WASD / arrows | Move, relative to the screen |
| Shift | Crouch. Low cover hides you only while you stay down |
| E | Lift the crate |
| R | Restart, at any time |

Red ground is what a scavenger sees. Hatched ground is safe if you are crouched. The eye over the
man is shut when nobody near could see him, open when somebody could, and red when somebody does.

Two scouts with field glasses stand on towers, one of them watching the crate. They see over walls,
so only the ground close behind a wall is hidden from them.

## Where things are

- `src/config.ts`: every tuning value (speeds, weights, view ranges, suspicion, camera)
- `src/level.ts`: the room as data (walls, props, floors, patrols, items)
- `src/sim/`: game logic in flat world coordinates, on a fixed timestep
- `src/render/`: projection, art and drawing. All art is generated from code at load

`npm test` checks collision, sliding, camera steadiness and load, then searches the room for unseen
ways in and out on both routes. Run it after changing the level or the tuning.
