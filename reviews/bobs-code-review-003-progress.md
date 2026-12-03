# Code Review #003: progress

How the findings of [`bobs-code-review-003.md`](bobs-code-review-003.md) have been handled since the review.
Keep this up to date as findings are worked on. The next review starts its "progress since the last review"
section from here.

**Last updated:** 2026-12-03 (Q1, Q2, Q3, Q4)

File and line references in the review point at commit `6f87ac4`. Where code has moved, the current location is
given below.

---

## Status of every finding

| # | Finding | Status | Where |
|---|---|---|---|
| S1 | Hazard specifics creeping back into the app and view layers | **Done** | Each hazard's sound is beside it, as ambience's is: `SnakeSound`, `IcicleSound`, `ScarabSound`, `WispSound` (in each hazard's folder), each with its recordings as static `samples`, listed in `HAZARD_SOUNDS` (`src/gameplay/hazards/hazardSounds.ts`). `AudioDirector` keeps only the core sounds and hands each hazard's sound a `SoundKit` (its rate limit, on/off, pause, stereo pan); `samples.ts` keeps only Refrakt's recordings and derives each world's hazard recordings from the registry. `Game.hearWisps` moved into `WispSound.frame` (`AudioDirector.frame`). `HazardSystem.paddleTint` replaces `burdensPaddle` and the paddle view's read of the snakes' venom colour: snakes give it while their bite's shove plays out, scarabs while any cling. No change in play: every sound call is the same line for line (checked against the old `AudioDirector`), and icicles push with `slide`, so only snakes ever set the venom tint. Tests: `tests/samples.test.ts`, `tests/snakes.test.ts` and `tests/scarabs.test.ts` (tint), `tests/wisps.test.ts` (whispers through `WispSound`) |
| S2 | Three hand-rolled settings schemas | Open | Roadmap 9 |
| P1 | Light count measurable but unmeasured | **Done: measured, no change** | `?debugLights` (`src/app/launchOptions.ts`) switches off every ambience light but the level's own (`Ambience.showLights`, `GameView.setAmbience`): the rain's lightning and the two dust torches, dark but shaded until now. Measured 2026-12-03 with the debug readout's GPU time, headless Chrome on this PC's GPU (ANGLE, D3D11), 1600×900, autopilot, 12 one-second readings after 10 s, three runs each way (medians, ms). Pharoughs Tomb (1 light off): 9.0, 8.3, 8.9 with every light; 8.1, 8.8, 8.8 with the flag. Outer Space (all 3 off): 7.9, 9.2, 7.9; 7.7, 7.7, 8.0. Under 0.2 ms either way, inside the run-to-run noise. The shared light rig was built anyway, for structure (the user decided, 2026-12-03: more lights are coming, and the editor will get light controls): `LightRig` (`src/engine/render/LightRig.ts`) makes a fixed budget of slots once (`LIGHT_BUDGET` in `src/themes/scenery/lighting.ts`: 4 directional, 5 point, the same as before, so nothing recompiles and nothing looks different); lights are `LightSpec` data; `Environment` claims the studio lights and the ball's; ambiences borrow theirs while they play (`Ambience.borrowLight`: dust's torches, rain's lightning) from one shared share (`AMBIENCE_LIGHTS`). `?debugLights` now switches the rig's free slots off. Checked against screenshots before and after (Outer Space, Pharoughs Tomb). Tests: `tests/lightRig.test.ts`. Still to do, when wanted: world-authored lights in the editor. Closes 002-P2 |
| P2 | Wall segments keep growing | Open | Roadmap 8: index the segments by x, no geometry change |
| P3 | Per-step `Object.values` in scarabs and wisps | Open | Roadmap 7 |
| P4 | Readout "CPU" time starts at the rAF timestamp | **Done** | `Game.frame` takes `performance.now()` as it starts and measures the game's CPU time from there, not from the frame's rAF timestamp |
| Q1 | A level ending mid-cycle carries the storm or fog bank into the next | **Done** | `716c738`. Not Bob's fix (an `exitPulse` on load, easing the storm out): the user decided that ambience and hazards reset on every level change. `Ambience.restart` (`src/gameplay/ambience/Ambience.ts`) clears the cycle's state at once and settles any loop the cycle raised (rain, fog drone) back to its calm level; `GameView.setAmbience` uses it for every level. The hazards already reset with `World.loadLevel`, and their visuals and the wisps' whispers mirror the simulation each frame. The editor reloads the level on every edit but never runs the cycle, so it is unaffected. Tests: `tests/rain.test.ts`, `tests/fog.test.ts` ("starts each new level calm") |
| Q2 | Lint red, and type-aware lint not hermetic | **Done** | `2d28b06`. `@types/node` 24.19.4 (the desktop build's version) is a root dev dependency; the 7 top-level `test()` calls in `tools/world-store.check.mjs` are `void test(...)`. Lint checked with `deploy/node_modules` present and moved aside: clean both ways. `npm run verify` passes (386 tests) |
| Q3 | The desktop build never updates its shipped worlds | **Done** | Bob's smaller fix (fingerprints), not the separate shipped and user folders. `deploy/worlds.mjs` `seedWorlds` runs on every launch: `seeded.json` in the profile records each shipped world's fingerprint as installed; a world whose shipped version is unchanged is left alone (edited or not); a new or changed one is installed, and the player's copy, if they had edited it, goes to `world-backups` first (`<name>--<time>--before-update.json`). The user chose updating with a backup over keeping the edited copy (2026-12-03). Profiles from the first build (no record) are handled the same way: differing copies are backed up and replaced. New shipped worlds are appended to the player's `index.json`; their own worlds and order are kept, and a shipped world they removed is not added back. Also from Q3: a missing static file is 404, and `/worlds/` files are served as stored instead of parsed and rewritten. Tests: `deploy/worlds.check.mjs` (5, in `npm test`). Checked in the packaged app: the startup smoke test on a fresh profile, and a first-build profile with an edited Jungle Ruins (updated, edit backed up, 7 worlds recorded) |
| Q4 | `validateWorld` keeps unknown keys outside hazards and areas; warning fallback | **Done** | `validateWorld` (`src/content/authoredWorlds.ts`) now builds its result only from what it validated: the key, `world` (name, music), each level's name and rows, the background, play areas, hazard, hazards, cues and ambience. Stray keys anywhere are dropped on reading and leave the file at its next save; the old list of legacy keys to delete is gone, as they are dropped the same way. Each part keeps its keys in the file's order (`inOrder`), so a saved world keeps its layout. A missing warning now gets the ambience's own (`info.warning`: fog's 4 s), as the comment said. Tests: `tests/authoredWorlds.test.ts` (stray keys; every shipped world reads back byte for byte), `tests/ambienceClock.test.ts` (warning default). Finishes 002-Q2 |
| Q5 | GPU timer not rebuilt after a context restore | Open | Roadmap 7 |
| Q6 | Template-arena assumptions (carried from 002-Q6) | Deferred | As in the 002 tracker's follow-up. Jungle Ruins' ball area is now x −16.7 to 16.8 |
| Q7 | Leftovers (stacked comment, `bindSnakes`, unread `PerfReadout.latest`, `hazardVisuals.ts` comment, stale 002 tracker) | Partly done | The stacked comment over `paddleRoll` and `bindSnakes` went with S1. Still open: `PerfReadout.latest`, the `hazardVisuals.ts` comment, the 002 tracker. Roadmap 10 |
| Q8 | Gaps in tests and verification | Partly done | The level-change ambience test is in (with Q1). Still open: a gate or reminder for the desktop build, UI DOM tests, bundle headroom (893 kB against the 900 kB warning) |

---

## Behaviour changes

- **Desktop worlds (Q3).** Each launch installs shipped worlds that changed since the player's last build. A
  shipped world the player edited is replaced when its shipped version changes, their copy kept in the profile's
  `world-backups` folder (restoring it is by hand for now).
- **Level changes (`716c738`).** A new level opens in calm rain or with the fog clear, even when the last one was
  cleared in a storm or bank. The rain loop drops back to its calm level over 0.3 s, and the fog drone over 3 s.
  The menu demo's storm no longer carries into a new run either.
