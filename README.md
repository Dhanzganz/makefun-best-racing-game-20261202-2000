[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/Dhanzganz/makefun-best-racing-game-20261202-2000/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/Dhanzganz/makefun-best-racing-game-20261202-2000/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

# Ember Coast GP

A top-down 2D circuit racer in vanilla JS + canvas — zero libraries, zero network, no build step. Built for the make.fun bounty [best-racing-game-20261202-2000](https://make.fun/bounty/best-racing-game-20261202-2000).

## The game

- **Two original tracks** (Catmull-Rom spline closed circuits, ~1,500 m each): **Ember Coast** — sunset cliffs, a hairpin and a long straight, sand and sea at the edges; **Neon Docks** — a night harbour with tight chicanes, headlight beams and wet asphalt.
- **Cars with real trade-offs** — Comet S (balanced, 209 km/h), Falcon GT (fastest, 238 km/h, loose), Gecko R (grippy, 187 km/h), plus the Vortex X wild card. The choice changes your lap times.
- **Four-car field, 3 laps** — you against 3 AI rivals with spline-lookahead steering, corner-speed targets, rubber-banding and slipstream, so the field stays close.
- **Checkpoint gates** — 8 per lap; a lap only counts after every gate is passed in order. Course cutting is impossible.
- **Arcade physics** — drift with fading skid marks and tire smoke, off-track slowdown, car-to-car collision push and camera shake.
- **Full race flow** — title screen with car + track select, 3-2-1-GO countdown, live position / lap / best-lap HUD with minimap, pause, and a results screen with per-car times.
- **Synthesized WebAudio** — engine hum pitched by speed, skid noise, countdown beeps, finish fanfare. No audio files.
- **Deterministic** — seeded RNG; autotest mode (`?autotest=1&seed=N`) autopilots a full 3-lap race and writes a JSON verdict.

## Play it

```sh
node serve.ts --port 8080
```

Then open http://localhost:8080 — or just open `game/index.html` in a browser. Arrow keys / WASD to drive.

## Layout

- `game/` — the game itself (`index.html` + `src/` modules: rng, track, physics, ai, audio, render, game, main)
- `main.ts` — the make.fun hand-in program (copies `game/` + `screenshots/`, writes `dossier.json`)
- `serve.ts` — static server for local play
- `screenshots/` — title, race, track overview and results shots
- `vendor/makefun-game.ts` — the kit hand-in library

MIT licensed.
