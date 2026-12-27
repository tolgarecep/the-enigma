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
| Q / E | With the crate on: lean left / right to keep your balance |
| R | Restart, at any time |

Red ground is what a scavenger sees. Hatched ground is safe if you are crouched. The eye over the
man is shut when nobody near could see him, open when somebody could, and red when somebody does.

Two scouts with field glasses stand on towers, one of them watching the crate. They see over walls,
so only the ground close behind a wall is hidden from them.

Turning swings the crate outward. Turn left and you have to lean left, turn right and lean right, or
you go down on one knee and the crate is thrown aside. Go and lift it again.
The bar at your feet shows the tip and which key to press.
Left and right are the man's own. Standing still steadies the load.

The crate survives two drops. The third breaks it and ends the run. Each one is loud: the ring on the
ground shows how far it carries, and anyone inside it stops and looks that way.

Lifting the crate brings the night. Two of the scavengers fade away and come back as ghosts, who drift
through walls. Walls still block their sight, so hiding works on them as on anyone.

## Where things are

- `src/config.ts`: every tuning value (speeds, weights, crate health, noise, volume, view ranges, suspicion, camera)
- `src/level.ts`: the room as data (walls, props, floors, patrols, items)
- `src/audio.ts`: sound, also made from code
- `src/sim/`: game logic in flat world coordinates, on a fixed timestep
- `src/render/`: projection, art and drawing. All art is generated from code at load

`npm test` checks collision, sliding, camera steadiness and load, then searches the room for unseen
ways in and out on both routes. Run it after changing the level or the tuning.
