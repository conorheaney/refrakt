# Code Review #002: progress

How the findings of [`bobs-code-review-002.md`](bobs-code-review-002.md) have been handled since the review.
Keep this up to date as findings are worked on. The next review starts its "progress since the last review"
section from here.

**Last updated:** 2026-12-03 (closing notes after review 003; work since then is tracked in [`bobs-code-review-003-progress.md`](bobs-code-review-003-progress.md))

File and line references in the review point at commit `c8fd3b0`. Where code has moved, the current location is
given below.

---

## Status of every finding

| # | Finding | Status | Where |
|---|---|---|---|
| S1 | Hazard-specific calls bypass `HazardSystem` | **Done** | `1d78fa9`: paddle lean is paddle physics (`src/gameplay/paddle.ts`; `leanKick` moved to `PADDLE`). `HazardSystem` gained `onPaddleBounce(x)` (scarabs crush with it) and `burdensPaddle` (the paddle view's tint). `WorldContext` lists every hazard instead of exposing the scarabs. `GameView` still names hazards in its handlers: that is S4 |
| S2 | Simulation logic on the event bus, which swallows errors | **Done** | `f007d10`: an ambience pulse sets off its cued hazards by a direct call (`AmbienceClock`'s `onPulse` → `HazardTriggers.cue`) before `ambiencePulse` goes out for the view. Bob's optional "rethrow in tests" mode was not added |
| S3 | The editor is one module-level script | **Done** | `editor/src/EditorModel.ts`: the world, selected level, unsaved flag, open file and undo/redo, with every edit as a method (painting, fill and clear, names, music, background, the tools' commits, opening a world, finishing a save). `editor/src/session.ts`: reading and writing the session through a given storage. `main.ts` (782 → 708 lines) now only binds the page to them; redrawing happens exactly where it did. `tests/editorModel.test.ts` (10 tests). Checked with `npm run smoke` |
| S4 | `GameView` is a 705-line event switchboard | **Done** | `GameView` is down to ~410 lines and names no hazard (only the wisp debug panel's `showWispFields`). Effects draw on a shared `FxKit` (`src/gameplay/fx/FxKit.ts`). Brick effects: `src/gameplay/bricks/BrickFx.ts`. Each hazard's presentation (its view and its effects) is a `HazardVisual` beside it (`SnakeVisual`, `IcicleVisual`, `ScarabVisual`, `WispVisual`), built and updated from the `HAZARD_VISUALS` list (`src/gameplay/hazards/hazardVisuals.ts`), like `AMBIENCE_TYPES`. A new hazard's look is one more entry there. Checked: the view run headless with seeded randomness (canvas and environment stubbed) draws exactly the same on every frame of 90 s in every shipped world, and the same 256 scene objects in the same order |
| P1 | Decoded audio never released; loops keep a second copy | **Done (parts 1–3 and the loop copy); part 4 closed by decision** | `5f0cd0a`: `AudioEngine.retain` keeps only the world being played's recordings (`worldSounds`), a clip released mid-load is dropped when it arrives, and nothing is fetched while muted. `c6e4224`: loops are blended in place and play between `loopStart`/`loopEnd`, with no second copy. Part 4 (mono or shorter ambience beds) declined: the user keeps the current recordings |
| P2 | Ten lights in every world | **Deferred: with the perf readout** | Ten lights are lit for every pixel of every lit surface in every world, including the rain's lightning and the Tomb's two torches at zero intensity (kept on purpose: adding or removing lights recompiles every material). Agreed 2026-11-29: do it as part of the perf readout work. Add GPU time to the readout (`EXT_disjoint_timer_query`), compare Pharoughs Tomb with all ten lights and without the unused ones, and only then build Bob's shared ambience light rig (about seven lights, no recompiles) if the difference is worth it. **Since:** the GPU timer went into the debug perf readout (`35bcda4`); review 003 P1 measured the unused lights (under 0.2 ms, noise: `d50b4b0`, `?debugLights`) and the light rig was built anyway, for structure (`8a17213`, `src/engine/render/LightRig.ts`) |
| P3 | Refrakt rays allocate per ray | **Done** | `3c04c19`: a fixed pool of 256 rays with preallocated colours; the oldest makes way when full; finished rays swap-remove |
| P4 | Expand's width never settles | **Done** | `0a904f7`: the easing snaps its last 0.001, and a new game resets the width (it was also one of the Q1 carry-overs) |
| P5 | Dense corner sampling; backgrounds with mipmaps | **Closed by decision** | Adaptive corner samples skipped: it would shift the walls (seeded runs would no longer replay) for ~0.2 ms a frame at most. Background mipmaps kept: dropping them saves ~2.5 MB of GPU memory but would make the backdrop grainy in small windows and at lowered resolution |
| Q1 | Wisp clock never reset; seeds don't replay | **Done** | `0a904f7`. The new replay test found two more carry-overs: the Expand width (P4) and level loads resetting the old level's hazards, which drew on the hazard random stream. Fixed all three. **Seeded runs differ from before this commit from their second level on** |
| Q2 | `validateWorld` returns the raw copy | **Done** | `daf4283`: returns the validated hazards (`flameColor` upgraded, colours normalised, unknown keys dropped) and play areas holding only points, radius and drain edge. Shipped worlds read back unchanged |
| Q3 | Editor outline differs from the walls | **Done** | `4f4515a`: the editor draws play areas from the game's own `areaContour` (new optional `PathGroup.outline`), so a ball area's drain corners show sharp. Editor-only; no game code changed. Gaps closed: 0.23 units in Frozen Sanctuary, 0.14 in Pharoughs Tomb, 0.11 in Jungle Ruins |
| Q4 | Helper Vite servers watch `.tmp/` | **Done** | `0f212a4`: `watch: null` on the validator servers. World-store check ~26–50 s → ~3 s |
| Q5 | Event-bus re-entrancy | **Done** | `f007d10`: subscribing and unsubscribing replace the handler list (copy-on-write), so a dispatch runs over the list as it began. Emitting allocates nothing. `tests/eventBus.test.ts` |
| Q6 | Template-arena assumptions | **Deferred: revisit** | Snake bite shoves towards x = 0; stereo pan scales by `FIELD.halfWidth`; wisp bounds default to ±14 (harmless: replaced on every load before use). Every shipped lane is centred within 0.44 of x = 0, so nothing fails today. See the follow-up below |
| Q7 | Developer readout ships to players | **Done** | First kept visible by decision; then the HUD was tidied (`f2ef896`) and the readout became a debug-only tool (`35bcda4`, `src/app/debug/PerfReadout.ts`, `?debug`, with its own switch in settings): since review 003 Q7: fps, worst frame, CPU, GPU and resolution scale in one row (draw calls and triangles measured, not shown) |
| Q8 | Stale comments and dead code | **Done** | `48e22fe`: removed `Music.beat` and its kick ring, `WispView.dispose`, `heartSvg`, `setSurfaceGlow`; dropped `UI.setLevel`'s name and `BrickView.colorOf`'s time; fixed the orphaned and stacked doc comments; removed the editor's `eslint-disable` line (oxlint is clean without it). Bob's note on 001's stale tracker: corrected in `bobs-code-review-001-progress.md` |
| Q9 | Gaps in tests and verification | **Done** | `0f212a4`: `npm run verify` (Prettier, oxlint, type-check, tests, world-store check, build into `.tmp/verify-dist`, ~26 s) and `npm run smoke` (the editor browser test, now building into `.tmp/` itself, never `dist/`). Q1 and Q2 regression tests added. Editor model unit tests came with S3 |

New tests since the review: replay of every shipped world on a reused `World` (`tests/world.test.ts`), the
`validateWorld` upgrade (`tests/authoredWorlds.test.ts`), `tests/audioEngine.test.ts`, `tests/eventBus.test.ts`,
`tests/refraktFx.test.ts`, and `worldSounds` (`tests/samples.test.ts`).

---

## How refactors were checked

Every change that should not alter play (S1, S2, Q5) was checked with a **fingerprint**: a temporary Vitest file
runs 28 three-minute autopilot games (each shipped world, levels 3 and 9, two seeds), hashing every step's score,
lives, level, paddle (x, width, lean, tilt, shove), balls, scarabs and wisps, plus the order events fire in. It is
recorded before the change and compared after; then the change is deliberately broken to confirm the fingerprint
notices (6 runs changed each time: the ones that meet scarabs, or where pulses bring wisps and scarabs). The
Refrakt ray pool (P3) was checked the same way at the view level: every drawn ray on 600 frames of a scripted
Refrakt, compared order-free.

The fingerprint relies on Q1: seeds now replay exactly, on a fresh or a reused `World`.

---

## Behaviour changes

- **Seeded runs (`0a904f7`).** Level loads no longer draw on the hazard random stream for the outgoing level's
  hazards, so a seed plays differently from before this commit from its second level on. Normal play is
  unaffected.
- **Audio (`5f0cd0a`).** Coming back to a world fetches and decodes its recordings again; in Verdant Hollow the fog
  drone can be silent for a moment while it does. Muted, nothing loads until sound is back on.
- **Loops (`c6e4224`).** Same sound, no second copy. The seam was measured in the browser (the jump where the fog
  drone wraps is no bigger than an ordinary step between neighbouring samples) but still deserves a listen in play.
- **Editor (`4f4515a`).** A ball area's drain corners are drawn sharp. After splitting the floor, the far floor
  corner on the non-drain piece shows rounded, as it always played.

---

## Known follow-ups

- **Revisit Q6: the play-area centre (user, 2026-11-29).** Deferred. When revisiting, start by showing it in the
  editor: each world's screenshot with x = 0 and the old ±14 template edges (fixed, the same in every world), the
  ball area and the paddle lane (per world), and the lane's real centre as a clear marker with a close-up against
  x = 0. A first try for Jungle Ruins was hard to read because the lane centre sits almost on x = 0. Then decide
  between: the snake fix (shove away from the snake's wall, towards the lane's centre, as its comment says), the
  pan fix (scale by the world's own ball area), both, or closing it. Where things stand now:

  | World | Ball area (x) | Paddle lane (x) | Lane centre |
  |---|---|---|---|
  | Outer Space | −16.3 to 16.3 | −13.7 to 13.7 | 0.00 |
  | Verdant Hollow | −14.5 to 14.6 | −8.4 to 8.9 | +0.25 |
  | Pharoughs Tomb | −14.4 to 14.4 | −10.5 to 10.7 | +0.08 |
  | Frozen Sanctuary | −14.8 to 14.8 | −10.9 to 10.9 | 0.00 |
  | Sunken Citadel | −15.2 to 15.3 | −11.5 to 11.5 | −0.03 |
  | Volcanic Forge | −16.0 to 15.8 | −11.6 to 11.1 | −0.25 |
  | Jungle Ruins (snakes) | −17.9 to 16.8 | −12.1 to 11.2 | −0.44 |

  It matters only for a world drawn well off-centre (bites would shove the paddle towards x = 0, into a left-wall
  snake's own wall) or much wider (edge bricks all pan alike). The overlay screenshots work by fitting a
  perspective mapping from the editor's point handles to world coordinates (the editor shows the scene through the
  game's tilted camera, so a plain scale-and-offset is off by ~50 px).

- **HUD and perf readout (user, 2026-11-29). Done** (see Q7), except the small frame-time graph, still an idea.
- **More wall segments.** The reshaped ball areas (`1c10e87`) added corner rounding to Verdant Hollow and Volcanic
  Forge, each rounded corner becoming 12 segments: Verdant Hollow 70 → 782 segments, Volcanic Forge 49 → 600. Still
  cheap in play (below), but the test suite slowed enough that the Forest arch corner test needed a 15 s limit
  (`303437d`). If segment counts keep growing, revisit P5's adaptive corner samples or bucket segments by x.
  **Since:** they kept growing (Jungle Ruins 1,276 → 1,406 with `05bc847`); review 003 P2 put the walls in a 1×1 grid
  instead (`a74a84e`), Jungle multiball 136 → 21 µs.
- **Lint went red after this tracker's last update** (type-aware lint saw Node's types once `deploy/node_modules`
  was installed). Fixed by review 003 Q2 (`2d28b06`).

---

## Measurements

Cost of `World.step` with one ball, after the reshaped areas (`1c10e87`): one run of 6,000 steps on level 3 with
an autopilot. Absolute numbers vary between runs on this machine.

| World | Wall segments | µs per step |
|---|---|---|
| Outer Space | 12 | 9.2 |
| Verdant Hollow | 782 | 29.1 |
| Pharoughs Tomb | 496 | 15.4 |
| Frozen Sanctuary | 795 | 16.6 |
| Sunken Citadel | 49 | 7.1 |
| Volcanic Forge | 600 | 8.9 |
| Jungle Ruins | 1,276 | 13.9 |

Decoded audio held (estimates: length × 48 kHz × 2 channels × 4 bytes): Verdant Hollow, the largest, went from
about 75 MB (with loop copies, and never released) to about 47 MB, held only while one of its levels is loaded.
Before `5f0cd0a`, browsing every world in the menu held about 150 MB for the rest of the session.

World-store check (`node --test tools/world-store.check.mjs`): 26–50 s → ~3 s (`0f212a4`).

---

## Suggested order for what's left

1. Q6, when revisited (see follow-ups): screenshots per world first, then decide.
2. P2, as part of the perf readout follow-up: GPU time in the readout first, then measure the lights and decide.
Every structural finding (S1–S4) is done.
