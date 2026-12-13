# Emberfall Tactics

![make.fun](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)
![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/ayangg88/emberfall-tactics/reward.svg)

A complete turn-based tactics campaign on a volcanic archipelago at dusk.
Six heroes, three islands, one magma colossus waking beneath the shrine.
Every tile, flank and action point counts.

## The campaign

1. **The Ashen Shore** — defeat every cultist holding the landing beach.
2. **Shrine of Cinders** — hold the cinder shrine for 3 rounds while the cult
   throws everything at whoever carries the flame.
3. **Heart of the Mountain** — destroy the **Magma Colossus**, a boss whose
   3×3 magma slam is telegraphed a full round in advance. Move, or burn.

Clear missions fast with heroes standing to earn **S / A / B / C ranks**
(par rounds, casualties and critical hits all count). Three difficulties:
Story, Normal and Brutal. Best ranks persist between visits.

## Features

- **Six hero classes, two abilities each** — Knight (Shieldwall, Ember
  Cleave), Ranger (Piercing Shot, Overwatch), Pyromancer (Fireball AoE,
  Cinder Brand), Frostwarden (Freeze Lance, Rime Field), Cleric (Mend,
  Dawn Blessing), Rogue (Backstab, Shadowstep) — plus seven enemy types
  including healers, venom spitters, wraiths and the boss.
- **Speed initiative ribbon** with portraits, HP bars and AP pips; each unit
  gets **2 action points** per activation, in any order, with **undo move**
  before attacking.
- **Full damage forecast** on hover: hit-chance breakdown (base, flanking,
  high ground, cover, blessings, marks…), damage and crit ranges, kill
  marker and counter-attack warning.
- **Terrain that matters** — animated lava channels, destructible obsidian
  cover, high-ground mesas, ember vents (+damage, self-scorch), healing
  tide pools, basalt rubble and the consecrated shrine. BFS movement with
  terrain costs and a dashed path preview.
- **Status effects** — burn, poison, freeze (steals AP), slow, shields,
  blessings, marks and overwatch reactions, all with icons and log entries.
- **Enemy AI** that focus-fires wounded heroes, seeks cover and high ground,
  keeps ranged units at range, heals its own, contests the shrine and
  telegraphs the boss slam onto your most clustered heroes.
- **Juice everywhere** — cloaked canvas-drawn figures with distinct
  silhouettes and weapons, bobbing idle, attack lunges, projectiles, hit
  flashes, floating damage numbers, screen shake, death dissolves, drifting
  ember particles, turn banners and a vignette.
- **Synthesised audio** — WebAudio SFX for every action plus an ambient
  volcanic pad with sparse chimes. No audio assets, no network, no libraries.
- **Deterministic seeded RNG**, combat log, contextual hint bar, tutorial
  overlay, pause, and full keyboard play. The shrine even mends its holder
  a little each round it is held — small mercies, hard won.

## How to play

Units act in speed order — watch the initiative ribbon. On a hero's turn,
teal tiles are movement (terrain costs apply), red-ringed enemies can be
attacked, and abilities are on the right panel or keys `1`–`2`. Hover any
enemy for the exact forecast before you commit. Flank for +15% hit, take
mesas for high ground, hide behind obsidian, and never end a turn inside
the Colossus's telegraphed slam.

## Controls

| Input | Action |
| --- | --- |
| Mouse click | Move / attack / target ability |
| `1` / `2` | Arm ability 1 / 2 |
| `Tab` | Cycle hero inspection |
| `WASD` / arrows | Move keyboard cursor |
| `Enter` | Confirm cursor tile |
| `Space` | End turn |
| `U` | Undo move |
| `Q` | Wait |
| `R` | Restart mission |
| `H` | Help overlay |
| `M` | Mute |
| `Esc` | Cancel targeting / pause |

## Run it

Static files only — serve the `game/` folder with any static server, or use
the bundled one from the repo root:

```sh
node serve.ts        # then open http://localhost:8080
```

Screenshot staging for reviewers: `?shot=cover|battle|boss|victory` renders
real mid-game states through the normal engine and renderer (add
`&seed=N` to vary the deterministic RNG).

## Layout

```
game/index.html     page shell: header, initiative ribbon, board, side panel
game/styles.css     ash-and-ember theme, fixed 1280×800 stage
game/src/data.js    terrain, classes, abilities, missions, difficulties
game/src/engine.js  deterministic rules: movement, combat, statuses, turns
game/src/ai.js      enemy tactics as a paced generator
game/src/render.js  all canvas art: tiles, figures, particles, portraits
game/src/audio.js   WebAudio synth SFX + ambient loop
game/src/main.js    input, screens, panels, turn pacing, shot staging
```

Built for make.fun — join the fun: https://make.fun/?ref=ye9vf8mj
