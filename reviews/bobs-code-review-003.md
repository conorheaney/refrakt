# Refrakt — Code Review #003

**Reviewer:** Bob (senior TypeScript / AAA game developer)
**Date:** 2026-12-02
**Scope:** Full read-only review of the repository at commit `6f87ac4` on `main` ("Jungle Ruins: lighter rain between storms (calm rain 40%)"). That is 37 commits after review 002 (`c8fd3b0`), including the new Electron desktop build in `deploy/`.

I changed no project files. `git status` was clean at the start and at the end, and `HEAD` is still `6f87ac4`. Paths are relative to the repository root, and line numbers refer to `6f87ac4`. I left out `.tmp/`, `node_modules/`, `deploy/node_modules/` and `deploy/dist/`.

---

## Contents

1. [Executive summary](#executive-summary)
2. [Progress since the last review](#progress-since-the-last-review)
3. [Architecture overview](#architecture-overview)
4. [Findings: Structure](#findings-structure)
5. [Findings: Performance](#findings-performance)
6. [Findings: Quality](#findings-quality)
7. [Prioritised roadmap](#prioritised-roadmap)
8. [Tooling and results](#tooling-and-results)

**Severity:** Critical / High / Medium / Low. **Effort:** S (small) / M (medium) / L (large).

---

## Executive summary

The codebase is healthy, and the 002 progress tracker is honest. I checked every "Done" claim against the code, and all but one hold. The exception is 002-Q2, which is only partly fixed. Since 002 the project has added:

- a three-pulse ambience cycle that drives the hazards
- per-world snake and rain settings
- a debug performance readout with GPU timing
- a tidied HUD
- a packaged Windows desktop build

None of this has eroded the simulation's discipline. Seeds still replay on a reused `World` in every shipped world, and the step is still allocation-light. The worst case is about 115 µs per step, in Jungle Ruins with roughly 10 balls.

There are three issues I would fix before anything else:

1. **The local gate is red.** `npm run verify` fails at lint: 7 `no-floating-promises` errors in `tools/world-store.check.mjs`. The cause is not the file itself. Type-aware lint started seeing Node's types once `deploy/node_modules` was installed, so the lint result now depends on which sibling packages happen to be installed (Q2). This project has no CI, so a red `verify` means nothing is gating commits. Four commits have landed on top of it.
2. **A level that ends mid-cycle carries its storm into the next level** (Q1, Confirmed and reproduced). Rain stays at storm strength, with repeat lightning, and fog keeps its bank. The simulation has meanwhile restarted the cycle in calm, and the snakes or wisps have gone.
3. **The desktop build seeds its world library once and never again** (Q3). The next release's world changes will never reach anyone who has run the first one.

Elsewhere, the structural debt has shifted rather than grown. The simulation core is free of hazard names, but hazard specifics are reappearing on the presentation side: `Game` names the wisps, the paddle view reads the snakes' venom colour, and all hazard sound sits in one `AudioDirector` method called `bindSnakes` (S1). By contrast, ambiences own their sound.

**Done well:**

- **Ambience → hazard cues.** `AmbienceClock` (`src/gameplay/ambience/AmbienceClock.ts`) calls `HazardTriggers.cue` directly before it announces each pulse for presentation, so a hazard that throws stops the step. Ranges are drawn from the ambience stream, and a range with equal ends draws nothing, so old fixed cycles replay exactly (`:106–108`). The cue vocabulary is a typed `satisfies` table (`src/gameplay/hazards/hazards.ts:52–57`) with a validator that upgrades older files.
- **Determinism held.** The new replay test (`tests/world.test.ts:360–379`) runs every shipped world twice on one `World` and once on a fresh one. It passes.
- **The 002 structural items are delivered.** `GameView` is 409 lines and is built from `HAZARD_VISUALS`, `FxKit` and `BrickFx`. `EditorModel` is extracted and tested (`tests/editorModel.test.ts`). `WorldContext` lists `hazardSystems`, and the ball physics calls `onPaddleBounce` (`src/gameplay/balls/BallPhysics.ts:394`).
- **Audio memory.** `AudioEngine.retain` keeps only the current world's clips. Loops are crossfaded in place with `loopStart`/`loopEnd` instead of a second buffer (`src/engine/audio/AudioEngine.ts:221–243`, `:391–414`). A clip released mid-fetch is dropped when it arrives, by request token.
- **The debug perf readout** (`src/app/debug/`). It exists only in debug mode, uses WebGL 2 timer queries with disjoint handling (`src/engine/render/Renderer.ts:187–249`), counts draw calls across every pass, and is documented as removable in four lines.
- **The desktop build is security-conscious.** It uses `sandbox`, `contextIsolation` and no `nodeIntegration`. It serves from a privileged custom scheme, refuses path traversal, and blocks navigation and new windows. It reuses the same `validateWorld` and world store as the editor. A CDP smoke test drives the packaged exe through menu, loadout, HUD, save and editor (`deploy/smoke.mjs`).
- **Tests and tooling.** Vitest grew from 318 to 384 tests (36 to 42 files). The world-store check dropped from 26–50 s to 2 s. Prettier and `tsc` are clean, and the build is clean.

---

## Progress since the last review

I started from `reviews/bobs-code-review-002-progress.md` (last updated 2026-11-29) and checked each row against the code and `git log`.

| 002 finding | Status | Evidence, and whether I agree with the tracker |
|---|---|---|
| S1 Hazard calls bypass `HazardSystem` | **Fixed in the simulation** | `1d78fa9`. `paddleSlope` and `paddleLeanTurn` are in `src/gameplay/paddle.ts`. `BallPhysics.ts:394` loops over `hazard.onPaddleBounce`, and `WorldContext.ts:61` exposes `hazardSystems`, not `scarabs`. Agree. Hazard names have since reappeared in the app and view layers, which is the new S1. |
| S2 Simulation logic on the event bus | **Fixed** | `f007d10`. `AmbienceClock.ts:88/97/112` calls `onCue` before emitting, and `World.ts:106` wires it to `HazardTriggers.cue`. Agree. The optional "rethrow in tests" mode was not added, which is fine. |
| S3 Editor is one module-level script | **Fixed** | `editor/src/EditorModel.ts` (184 lines) and `editor/src/session.ts`. `main.ts` is 708 lines. `tests/editorModel.test.ts` is green. Agree. |
| S4 `GameView` switchboard | **Fixed** | `src/app/GameView.ts` is 409 lines, built from `HAZARD_VISUALS` (`src/gameplay/hazards/hazardVisuals.ts:24`), `FxKit` and `BrickFx`. Its only hazard name is the wisp debug setter at `:170–172`. Agree. |
| P1 Decoded audio never released | **Fixed** | `5f0cd0a`, `c6e4224`. `retain` is at `AudioEngine.ts:221`, `release` at `:227`, nothing is fetched while muted (`:254`), and loops are blended in place (`:391`). Agree. Part 4 (mono or shorter beds) was closed by decision. |
| P2 Ten lights in every world | **Still open (deferred)** | The same ten lights exist (`Environment.ts:48–80`, `Dust.ts:342–343`, `Rain.ts:155`). The tracker's precondition, GPU time in the readout, is now met (`Renderer.ts:187`, `35bcda4`), but the tracker doesn't say so and the measurement hasn't been done. See P1. |
| P3 Refrakt rays allocate | **Fixed** | `3c04c19`. `RefraktFx.ts:8`, `:83`, `:369–373`. Agree. |
| P4 Expand width never settles | **Fixed** | `World.ts:329–331`, and a new game resets the width (`:245`). Agree. |
| P5 Corner sampling; background mipmaps | **Closed by decision, but the trend has continued** | The tracker's own trigger ("if segment counts keep growing") has fired. Jungle Ruins went from 1,276 to 1,406 segments (`05bc847`), and its multiball step went from 93 to 112–118 µs. See P2, which suggests a fix that does not move the walls. |
| Q1 Wisp clock; seeds don't replay | **Fixed** | `wisps.ts:174` resets the clock on load. The test at `tests/world.test.ts:360` passes. Agree. |
| Q2 `validateWorld` returns the raw copy | **Partly fixed** | Hazards and play areas are re-projected (`authoredWorlds.ts:97–111`, `:166`). The rest is still `structuredClone(data)` (`:147`). I confirmed that unknown keys at the top level, under `world` and in each level survive validation and would be saved. See Q4. |
| Q3 Editor outline differs from walls | **Fixed** | `editor/src/AreaEditor.ts:139–142` draws `areaContour`. Agree. |
| Q4 Helper servers watch `.tmp/` | **Fixed** | `watch: null` at `tools/world-store.check.mjs:15`, `tools/world-files-plugin.mjs:50` and `editor/browser-smoke.mjs:30`. The check now takes 2.0 s. Agree. |
| Q5 Event-bus re-entrancy | **Fixed** | `EventBus.on`/`off` are copy-on-write, and there is `tests/eventBus.test.ts`. Agree. |
| Q6 Template-arena assumptions | **Still open (deferred)** | The code is unchanged: `snakes.ts:204` shoves towards x = 0, and `AudioDirector.ts:27–29` pans by `FIELD.halfWidth`. The tracker's table is slightly stale: Jungle Ruins' ball area is now −16.7 to 16.8 (not −17.9). Its lane is unchanged, centre −0.44. |
| Q7 Developer readout ships to players | **Fixed in effect; the tracker is stale** | `35bcda4` made the readout debug-only (`Game.ts:96`; `launchOptions.ts:55`, on by default under `npm run dev`). The tracker still reads "Closed by decision: the user keeps the readout visible". Update the row to say which is intended. |
| Q8 Stale comments and dead code | **Fixed, with one new instance** | `48e22fe` removed everything listed. Since then a stacked doc comment has reappeared at `src/app/UI.ts:555–559` (see Q7). |
| Q9 Gaps in tests and verification | **Fixed, but the gate is now red** | `npm run verify` and `npm run smoke` exist (`package.json`). `verify` currently fails at lint (Q2). |

The tracker's follow-ups have moved on too. The HUD was tidied in `f2ef896`, and the readout now shows fps, worst frame and the busier of CPU and GPU. It also measures steps, resolution scale, draw calls and triangles, but none of those are displayed anywhere (Q7).

---

## Architecture overview

- **`src/engine`**: game-agnostic code. `FixedStepper`/`TimeFx`, `Pool`, `Random`, `EventBus` (copy-on-write), `Input`, `Renderer` (composer, bloom, screen FX, `ResolutionGovernor`, new `GpuTimer`), `ParticleSystem`, `AudioEngine` (buses, `want`/`retain`, in-place loop regions) and `paths`.
- **`src/content`**: `Campaign`/`WorldEntry`, `authoredWorlds.ts` (validation and upgrades), `fileWorlds.ts`, levels and music ids.
- **`src/gameplay`**:
  - **Simulation:** `World` coordinates `BallPhysics`, `BrickField`, `PowerUpSystem`, `AmbienceClock`, `HazardTriggers`, and four `HazardSystem`s (snakes, icicles, scarabs, wisps) through `WorldContext`.
  - **Per-element views and presentation:** `HAZARD_VISUALS` (one `*Visual` per hazard) on a shared `FxKit`, plus `BrickFx`, `RefraktFx`, `EntityViews` and four `Ambience` classes that also own their sound.
  - **Headless info files** (`*Info.ts`): settings schemas for snakes, wisps and each ambience.
- **`src/themes`**: still a single file (`scenery/Environment.ts`).
- **`src/app`**:
  - `main.ts` boots, and `Game` is the composition root and frame loop.
  - `GameFlow` holds the states.
  - `GameView` handles the per-frame view update and the generic effects.
  - Also here: `AudioDirector` (all synthesised SFX, hazard sounds included), `Music`, `UI` (HUD and menus), `Storage`, `BackdropCache`, `WispDebugPanel` and `debug/PerfReadout`.
- **`editor/src`**: `EditorModel` plus `main.ts` (DOM binding), path, area and hazard tools, `HazardChoice` (the shared hazard dialog) and `CycleTimeline`. It renders through a real `World`/`GameView` (`Scene.ts`).
- **`deploy/`** (new): an Electron 45 package with its own `package.json`. `build.mjs` builds the game with Vite, bundles the validator and world store for Node, and packages the app. `main.mjs` serves `refrakt://game/` and a world-file API from `userData`. `smoke.mjs` drives the packaged exe over CDP.
- **`tools/`**: the world store and dev-server plugin, and the PDF renderers.

**Data flow per frame:**

```
Game.frame (requestAnimationFrame)
  → Music.update                                  schedules 350 ms ahead
  → GameFlow.update → fsm.update
      simulate: TimeFx.apply → PaddleDriver.frame
                FixedStepper.advance → [PaddleDriver.input → World.step → afterStep] × N
                  World.step: time/levelTime, Refrakt, effects, paddle, respawn/launch, bricks, balls,
                              lasers, drops,
                              AmbienceClock.update ─ onCue → HazardTriggers.cue → HazardSystem.respond
                                                   └ then warning/action/exitPulse events (presentation)
                              hazards.update × 4 (score), checkCleared
                  (events → GameView/BrickFx/*Visual, AudioDirector, GameFlow)
                GameView.update(alpha): bricks, balls, paddle, drops, lasers, shield, HAZARD_VISUALS × 4,
                              pools, RefraktFx, ball light, ambience.update(frame)
      applyPendingState
  → Game.hearWisps → Renderer.setRefrakt → Renderer.render (GpuTimer when timing, governor)
  → PerfReadout.frame (debug only)
```

---

## Findings: Structure

### S1. Hazard specifics are creeping back into the app and view layers — Medium, effort M

**Evidence:**

- `src/app/Game.ts:66` keeps the wisp samples when `world.wisps.isForced`. `:97–104` builds the `WispDebugPanel`. `:187–200`, `hearWisps`, walks `world.wisps.items` every frame to drive `AudioDirector.setWisps`.
- `src/gameplay/entities/EntityViews.ts:544–549`: the paddle view reads `world.snakes.settings.venomColor`, and it treats any `paddle.shove !== 0` as "bitten by a snake". This arrived with the snake settings (`d4742ff`).
- `src/app/audio/AudioDirector.ts:330–571`: a single private method named `bindSnakes` binds every hazard's sounds (snakes, icicles, scarabs and the bite), about 240 lines.
- `src/app/audio/samples.ts:39–48`: `worldSamples` hard-codes which hazard kinds need which clips.
- Ambiences, by contrast, own their sound and declare `static samples` (`src/gameplay/ambience/Ambience.ts:117–145`, `ambienceTypes.ts`).

**Why it matters:** 002's S1 and S4 made the simulation and `GameView` generic, and a new hazard's look is now one `HAZARD_VISUALS` entry. Its sound, sample list, paddle tint and audio mixing still touch `Game`, `AudioDirector`, `samples.ts` and `EntityViews`. A new hazard therefore still costs about ten files, and the next hazard that shoves the paddle will glow snake-venom green.

**Fix:** Give hazards what ambiences already have:

```ts
// beside each hazard, e.g. hazards/wisps/WispSound.ts
export class WispSound implements HazardSound {
  static readonly samples = { wispWhispers };
  constructor(audio: AudioEngine, world: World, gate: Gate) { /* events.on(...) */ }
  frame(): void { /* what Game.hearWisps does today */ }
}
export const HAZARD_SOUNDS = { snakes: SnakeSound, icicles: IcicleSound, scarabs: ScarabSound, wisps: WispSound } as const;
```

Then:

- `worldSamples(entry)` becomes `Object.keys(HAZARD_SOUNDS[entry.hazard].samples)`.
- `AudioDirector` keeps only the core sounds and the gate.
- For the paddle, add an optional `HazardSystem.paddleTint?: string | null` (the snakes return their venom colour while a bite's shove plays out, and the scarabs their tint while clinging). `PaddleView` then names nothing.

### S2. Three hand-rolled settings schemas — Low, effort M

**Evidence:**

- `SNAKE_FIELDS` and `validateSnakeSettings` are at `src/gameplay/hazards/snakes/snakeInfo.ts:79`, `:128`.
- `WISP_FIELDS` and `validateWispSettings` are at `src/gameplay/hazards/wisps/wispInfo.ts:92`, `:138`. Both define `*NumberKey`/`*Field` types, the same `COLOUR` regex (`:122` and `:132`), and their own `min ≤ max` pair checks.
- The ambiences use a third mechanism, `AmbienceOption` with a generic `atMost` (`src/gameplay/ambience/ambiences.ts:47`, validated in `settings.ts:135`).

**Why it matters:** Per-world tuning is clearly where the game is heading (snakes, wisps, rain, fog). Every new tunable hazard currently copies about 80 lines of schema and validator, and the editor needs a dialog for each flavour.

**Fix:** Use one `SettingField` union (`number | colour | boolean | choice`, with optional `atMost` and `integer`), one `validateSettings(fields, raw, where)`, and one editor form builder. `AmbienceOption`, `SNAKE_FIELDS` and `WISP_FIELDS` then become data tables only.

### Type design and layering

The new code keeps to the house style: `as const satisfies` registries, discriminated hazard definitions and no `any`. `tests/architecture.test.ts` still enforces the layers and keeps the simulation and validator headless.

Two notes:

- `HazardSystem.cues` is a public mutable field that `HazardTriggers` overwrites, and the systems then re-derive booleans from it every step (see P3). A setter or `load`-time argument would make the data flow explicit.
- `GameFlow.stepsThisFrame` (`src/app/GameFlow.ts:251–252`) is a public writable field declared mid-class, purely for the debug readout. A read-only getter would do.

---

## Findings: Performance

Measured step costs are in Tooling. CPU per step is still not a concern: the worst case is about 0.24 ms per 60 Hz frame, at 2 steps.

### P1. The light-count question is now measurable but unmeasured — Low–Medium, effort M. *Likely; verify on a GPU.*

**Evidence:**

- The same ten lights are lit in every world, ambience lights included even when dark: `src/themes/scenery/Environment.ts:48–58`, `:80`, `src/gameplay/ambience/dust/Dust.ts:342–343` and `src/gameplay/ambience/rain/Rain.ts:155`.
- The tracker deferred this until GPU time was in the readout. That now exists (`src/engine/render/Renderer.ts:152–155`, `:187–249`).

**Why it matters:** Clearcoat glass bricks shade every light per fragment, and the backdrop and HUD blur add fill cost. This is the most likely GPU win left, and the tool to decide it is already built.

**Fix:**

1. With `?debug`, read the "GPU" figure in Pharoughs Tomb at a fixed resolution.
2. Compare all ten lights against the ambience lights' `visible = false`, measured after the one-time recompile settles.
3. Only if the difference is worth it, build the shared ambience light rig from 002.

Record the numbers in the tracker either way.

### P2. Wall segments keep growing; bucket them by x instead of resampling — Low, effort S–M

**Evidence:**

- Jungle Ruins now has 1,406 boundary segments, up from 1,276 when `05bc847` retraced the area.
- Multiball cost is 112.5 and 118.4 µs per step on two runs, against 93 µs in 002.
- Verdant Hollow went from 26.9 to 66 µs after `1c10e87` (70 → 782 segments).
- `PolygonBoundary.sweep` box-tests every segment on every bounce iteration (`src/gameplay/arena/boundary.ts`, the per-segment min/max arrays at `:44–46`).

**Why it matters:** This is not a frame problem today, but cost scales with segments × balls, and the authoring trend is towards more detailed areas. 002-P5's adaptive sampling was rightly declined because it would move the walls and break replays.

Every step, for every ball, `sweep` loops over the whole wall and box-tests each segment against how far the ball can reach that step. On Jungle Ruins that is 1,406 tests to find the two or so segments the ball can actually touch:

![Now: every segment of Jungle Ruins' wall is box-tested on every step](images/003-p2-now.svg)

**Fix:** Keep the geometry exactly as it is and index it. At load, build a uniform x-grid of about 1-unit buckets, each holding the segment indices whose x-range overlaps it. `sweep` then tests only the buckets the swept box overlaps. This changes no collision result, so seeds still replay, and on these shapes it should cut box tests 5–10×.

![Bob's fix: strips by x](images/003-p2-strips.svg)

**Amended 2026-12-03 (measured, after the review): use a 1×1 grid, not strips by x.** Drawing the strips on Jungle Ruins shows their weak spot. A side wall runs up and down, so its whole height lands in the same one or two strips, and that is exactly where bounces happen. A grid split by height as well as x keeps only the bit of wall beside the ball:

![Recommended: a 1×1 grid](images/003-p2-grid.svg)

Box tests per ball per step, averaged over random positions inside each ball area, from the shipped worlds' real walls (ball reach at top speed). "Against a wall" means positions where at least one segment passes the box test, i.e. a bounce is possible.

| World (segments) | Now | Strips by x: open / against a wall | 1×1 grid: open / against a wall |
|---|---|---|---|
| Jungle Ruins (1,406) | 1,406 | 76 / 143 | 7 / 35 |
| Verdant Hollow (782) | 782 | 51 / 85 | 4 / 22 |
| Outer Space (12) | 12 | 2.5 / 4.7 | 0.3 / 1.3 |

The grid is the same idea one step further. At load, each segment is listed in every 1×1 square its bounding box covers, and `sweep` gathers the segments from the squares its reach box overlaps. A segment in two of those squares must be tested once, not twice: mark it with a per-sweep stamp, which allocates nothing. The walls do not move and the same segments pass the box test, so every collision result, and every replay, is unchanged.

### P3. Per-step `Object.values` in hazards that promise no per-step allocation — Low, effort S

**Evidence:**

- `src/gameplay/hazards/scarabs/scarabs.ts:271`, through `cuedToSwarm` (`:378–380`).
- `src/gameplay/hazards/wisps/wisps.ts:315` and `:291`, through `cuedToAppear` and `heldUntilCue` (`:202–209`). `heldUntilCue` is evaluated once per active wisp per step.
- Each call allocates an array from `this.cues`.
- `World` says in its class comment (`World.ts:47–48`) that nothing allocates per step except event payloads.

**Fix:** Derive the flags once, when the cues are set:

```ts
private flags = { appear: false, dissolve: false };
set cues(c: CueResponses) { this._cues = c; const v = Object.values(c); this.flags = { appear: v.includes('appear'), dissolve: v.includes('dissolve') }; }
```

### P4. The readout's "CPU" time starts at the rAF timestamp — Low, effort S. *Likely.*

**Evidence:** `src/app/Game.ts:179` passes `performance.now() - now`. Here `now` is the `requestAnimationFrame` timestamp, which marks the start of the frame, not the start of this callback.

**Why it matters:** Anything that ran earlier in the frame (input handlers, other rAF callbacks, style work) counts as game CPU. The headline then picks "the busier of CPU and GPU" (`src/app/debug/frameStats.ts:33–41`), so it can blame the CPU wrongly. That is exactly the decision P1 depends on.

**Fix:** At the top of `frame`, take `const start = performance.now();`, and pass `performance.now() - start`.

---

## Findings: Quality

### Q1. A level that ends mid-cycle carries the storm or fog bank into the next level — Medium, effort S. *Confirmed (reproduced).*

**Evidence:**

- On a level load, `AmbienceClock.load` puts the cycle back into calm without announcing anything (`src/gameplay/ambience/AmbienceClock.ts:49–63`).
- `GameView.setAmbience` (`src/app/GameView.ts:199–204`) calls only `start(settings)` when the next level uses the same ambience, which is every level within a world. It calls `stop()` only when the kind changes (`:201`).
- `Ambience.start` then calls `onStart(false)` (`src/gameplay/ambience/Ambience.ts:137–145`). That path is meant for the editor's "new settings while running", and neither `Rain.onStart` (`rain/Rain.ts:230–251`) nor `Fog.onStart` (`fog/Fog.ts:532–555`) clears the cycle state: `stormTo`, `strikesFor`, `bankIn` and `warnedDir`.

**Reproduction:** A scratch test using the repository's `ambienceHarness`, with the shipped settings, did the following: start, warning, action (20 s), then `start()` again the way `levelLoaded` does, then 15 s of the new level's calm.

| Ambience | During the action | 15 s into the next level's calm |
|---|---|---|
| Rain (Jungle Ruins) | `storm` 1 | `storm` still 1; lightning lit 116 frames |
| Fog (Verdant Hollow) | `surge` 0.92 | `surge` still 0.92 |
| Snow, Dust | (no public state) | their `lasting` flag carries over, so a stray exit gust sounds later |

**Why it matters:** Warning plus action covers roughly 40–50% of play time in Verdant Hollow and Jungle Ruins (warning 4–6 s, action 16–30 s, calm 10–24 s), so many level clears happen mid-cycle. The next level then opens in a heavy storm with repeat lightning for up to 18.5 s (`strikesFor`), or under a full fog bank. Meanwhile the snakes have slid out of sight and the wisps are gone. That breaks exactly the "the storm means snakes" readability the cue system was built for. The same carry-over happens from the menu demo into a new run in the same world.

**Fix:** Announce the end of an interrupted cycle to presentation only. Don't send it to the hazards: they are being reloaded anyway, and this way nothing draws on a random stream, so replays are unchanged.

```ts
// AmbienceClock.load
load(settings, difficulty) {
  if (this.settings && this.phase !== 'calm') this.events.emit('exitPulse', { kind: this.settings.kind });
  ...
}
```

The view then eases out naturally (fog thins, rain eases back over `EASE_BACK`). Add an ambience test that loads a level mid-action and expects the storm and bank to fall back.

### Q2. Lint is red, and type-aware lint is not hermetic — Medium, effort S. *Confirmed (reproduced).*

**Evidence:**

- `npx oxlint --type-aware --deny-warnings` reports 7 `no-floating-promises` errors at `tools/world-store.check.mjs:39, 54, 73, 89, 112, 122, 156`. Those are the top-level `test(...)` calls, which return a Promise in Node's types.
- The file is unchanged since `0f212a4`, when lint was clean.
- The cause is `deploy/node_modules/@types/node`, installed on 2026-11-30 for the desktop build. The root package has no `@types/node`. The `.mjs` tools have no tsconfig, so tsgolint infers a program, and that program now picks up Node's types.
- Reproduction in scratch: the same file and `.oxlintrc.json` alone give 0 errors. Adding a copy of `deploy/node_modules/@types/node` reproduces the errors.

**Why it matters:**

- `npm run verify` stops at lint, and with no CI it is the project's only gate. Four commits (`971256f` onward) landed on a red gate.
- The same tree gives different results depending on whether `deploy/` dependencies happen to be installed, so "verify passed" is not reproducible.

**Fix:**

- Make the types deterministic. Add `@types/node` to the root devDependencies, or give `tools/` its own `tsconfig.json` with `"types": ["node"]` and `checkJs`.
- Fix the 7 calls with `void test(...)`, or `await test(...)`, which also makes the order explicit.
- Optionally add `deploy/**` to the oxlint `ignorePatterns`, and lint `deploy/` from its own package.

### Q3. The desktop build never updates its shipped worlds — Medium, effort S–M. *Confirmed by reading; it will bite on the second release.*

**Evidence:** `deploy/main.mjs:16–31`, `openWorldStore`, copies the bundled worlds into `userData/world-library/public/worlds` only when `index.json` is missing, and even then with `force: false`. The game and editor read only that copy (`:57–58`). Nothing compares versions: `package.json` `version` is still `1.0.0`, and nothing reads it.

**Why it matters:** After the first launch, every later build ships world fixes that players never see. Two examples from the last two days:

- Jungle Ruins' new background and ball area (`05bc847`).
- The 40% calm rain (`6f87ac4`).

New worlds never appear either. Players' own edits and the shipped worlds share one folder, so there is no safe place to put the update.

**Fix:**

- Keep the shipped worlds read-only in the app bundle and user-saved worlds in `userData`. Overlay them the way `buildCampaign(files, saved)` already merges file and browser worlds.
- At minimum, write a `seeded.json` holding the hash of each file as seeded. On launch, replace any profile copy whose hash still matches, because the user never edited it. Keep and log the edited ones.

Two smaller points in the same file:

- A missing static file comes back as `400` JSON (`:72–77`), not `404`.
- `/worlds/` parses and re-serialises each file of about 300 KB (`:58`). It could stream the text after validating it.

### Q4. `validateWorld` still keeps unknown keys outside hazards and areas — Low, effort S. *Confirmed.*

**Evidence:**

- `src/content/authoredWorlds.ts:147` starts the result from `structuredClone(data)`. A scratch run of `validateWorld` on `frozen-sanctuary.json`, with `junk` added at the top level, in `world` and in `levels[0]`, returned all three. The world store saves `validate(request.world)`, so stray keys reach disk.
- A related mismatch: `ambiences.ts:29–30` says an older file without a warning or action gets the ambience's defaults. But `settings.ts:122` falls back to `[0, 0]` for the warning, while `:123` uses `info.action`. A fog file without `warning` validated to `warning [0, 0]` and `action [18, 18]`.

**Fix:** Build the result from validated parts: `{ key, world: { name, music }, levels: levels.map(({ name, rows }) => ({ name, rows })), … }`. Make the warning fallback `info.warning ?? [0, 0]`, or correct the comment. Extend the 002-Q2 test to the top-level, world and level keys.

### Q5. The GPU timer is not rebuilt after a context restore — Low, effort S. *Hardening.*

**Evidence:**

- `GpuTimer.create` runs once (`src/engine/render/Renderer.ts:77`).
- `webglcontextrestored` only resets size (`:84–88`).
- After a restore, extensions must be re-enabled with `getExtension`, so `beginQuery(TIME_ELAPSED_EXT)` would raise `INVALID_ENUM` every frame while the readout is on.

**Fix:** Make `timer` non-readonly and recreate it in the restore handler. Also call `timer.forget()` if `composer.render` throws between `begin` and `end`.

### Q6. Template-arena assumptions — Low, effort S. *Hardening (carried over from 002-Q6, deferred).*

The code is unchanged:

- The bite shoves towards x = 0 (`src/gameplay/hazards/snakes/snakes.ts:204`). The shove distance is now a per-world setting, of up to 10 units.
- Pan scales by `FIELD.halfWidth` (`src/app/audio/AudioDirector.ts:27–29`).

With shove up to 10 units, an off-centre lane matters more than before. The tracker's plan (screenshots first, then decide) is still right. Update its table: Jungle Ruins' ball area is now x −16.7 to 16.8.

### Q7. Leftovers — Low, effort S

- **Stacked doc comments.** `src/app/UI.ts:555–559` has a stale "Frame-time readout…" doc comment on top of `get hud()`'s own. This is the 002-Q8 pattern again, left behind by `35bcda4`.
- **Misleading name.** `AudioDirector.bindSnakes` (`:330`) binds icicles and scarabs too. Rename it `bindHazards`, or better, do S1.
- **Collected but never shown.** `PerfReadout.latest` (`src/app/debug/PerfReadout.ts:24`, `:86`) is never read. The steps, scale, draw calls and triangles the meter averages are therefore never visible. Show them in an expanded row of the readout (the tracker's follow-up idea), or stop collecting them.
- **Inaccurate doc comment.** `hazardVisuals.ts` says "GameView names none of them", but `GameView.ts:170–172` names the wisps (for debug). Reword it.
- **Stale tracker.** `bobs-code-review-002-progress.md` was last updated on 2026-11-29. It doesn't record the debug-only readout (Q7 row), the GPU timer (P2 row), the 05bc847 segment count or the new lint failure.

### Q8. Gaps in tests and verification — Low, effort S

- **Ambience across level loads.** No test loads a level mid-cycle, which is why Q1 slipped through. The ambience tests drive pulses directly.
- **The desktop build is in no gate.** `deploy/` has a good smoke test, but nothing reminds you to run it, and `verify` doesn't cover `deploy/*.mjs` beyond lint. A `deploy` note in `verify`'s output, or an `npm run verify:desktop`, would help.
- **No DOM tests for the UI.** `UI` and the new HUD have only logic tests (`tests/hud.test.ts`: the clock, the level timer, the life cap).
- **Bundle headroom.** The shared chunk is 893.35 kB against `chunkSizeWarningLimit: 900` (`vite.config.ts:15`). The next dependency or large table will trip the warning. Decide now whether to raise the limit or split `three/addons` out.

### Checked and found correct

- **Level timer.** It counts game time, stops on `cleared` and resets per level (`World.ts:292`, `:256`). The HUD writes it only when the second changes (`UI.ts:628–632`).
- **Snake cues.** Cued to slide in, snakes start a level out of sight. A lost life keeps the cycle's state. `slideOut` waits for a strike under way. The first strike after a `strike` cue draws from the hazard stream, so it is deterministic.
- **Wisps held until the cue.** `dissolve()` sets `age` so the fade starts from the current presence. No wisp is left stuck at full presence.
- **Audio across worlds.** `GameView`'s `levelLoaded` handler runs before `Game`'s `retain`, so the new world's ambience clips are wanted first and kept. Released loops fade out rather than click.
- **Lives cap.** `maxLives` 5 is enforced in the power-up and shown as five slots.
- **Desktop navigation and paths.** Same-scheme navigation only, new windows denied, traversal and `:`/`\` rejected, POST body capped at 2 MB.
- **Replays.** Every shipped world replays a seed exactly on a reused `World`.

---

## Prioritised roadmap

| # | Change | Findings | Effort | Rationale |
|---|---|---|---|---|
| 1 | Make type-aware lint hermetic (`@types/node` at the root or a `tools/` tsconfig) and fix the 7 floating `test()` calls. | Q2 | S | The only gate is red; nothing else is trustworthy until it is green. |
| 2 | Emit a presentation-only `exitPulse` when a level loads mid-cycle, with a test. | Q1 | S | A visible play bug in the two cue-driven worlds. |
| 3 | Separate shipped and user worlds in the desktop build, or seed with hashes. | Q3 | S–M | Must land before a second desktop build goes out. |
| 4 | Build `validateWorld`'s result from validated parts; fix the warning fallback. | Q4 | S | Finishes 002-Q2; stops junk keys reaching disk. |
| 5 | Move hazard sound, samples and paddle tint beside each hazard (`HAZARD_SOUNDS`, `paddleTint`). | S1 | M | Keeps "a new hazard is one entry" true beyond the visuals. |
| 6 | Measure the lights with the GPU timer, using a correct CPU baseline. | P1, P4 | M | The likeliest GPU win, and the tooling is already built. |
| 7 | Cache cue flags; rebuild the GPU timer on restore. | P3, Q5 | S | Restores the "no per-step allocation" claim; hardens the debug tool. |
| 8 | Index boundary segments by x (no geometry change). | P2 | S–M | Stops step cost scaling with ever-finer drawn areas; replays unchanged. |
| 9 | One settings-schema mechanism for snakes, wisps and ambiences. | S2 | M | Per-world tuning is growing; avoid a fourth copy. |
| 10 | Tidy-up commit (stacked comment, `bindSnakes`, unread `latest`) and a refreshed tracker. Revisit Q6 with the new shove range. | Q7, Q8, Q6 | S | Hygiene, and keeps the next review's starting point accurate. |

---

## Tooling and results

| Command | Result |
|---|---|
| `git status --porcelain` (start and end) | Clean both times. `HEAD` is `6f87ac4`, and there are no stashes. |
| `npx prettier --check .` | Passed: "All matched files use Prettier code style!" 12.5 s cold, 5.1 s warm. |
| `npx oxlint --type-aware --deny-warnings` | **Failed: 7 errors**, all `typescript(no-floating-promises)`, in `tools/world-store.check.mjs` at lines 39, 54, 73, 89, 112, 122 and 156. 5.0 s. |
| Lint experiment (scratch `lint-a`, `lint-b`) | The same file and config, linted with the repository's oxlint and tsgolint. Alone: 0 errors. With a copy of `deploy/node_modules/@types/node` beside it: the errors are reproduced. |
| `npx tsc --noEmit` | Passed, 0 errors, 4.1 s. |
| `npx vitest run` | Passed: 42 files, 384 tests, 0 failures. 20.5 s (25.1 s wall). |
| `node --test tools/world-store.check.mjs` | Passed: 7/7 in 2.0 s. The slowest test, the Vite dev and preview server test, took 1.0 s. |
| `npx vite build --outDir <scratch>/build --emptyOutDir` | Passed in 290 ms (1.9 s wall). JS: shared chunk `authoredWorlds-*.js` 893.35 kB (250.93 kB gzip), game 57.41 kB, editor 75.04 kB. The largest assets are audio: fog drone 980 kB, winter storm 977 kB, whispers 961 kB. The project's `dist/` was not touched. |
| `npm run verify` | Not run as one command, because it would stop at lint. Every step was run separately above. |
| Not run | `npm run smoke` (the editor's headless browser) and `deploy` build and smoke (packaged Electron). Both start browsers or apps; I reviewed their code instead. |

**`World.step` benchmark** (scratch Vitest file `bench/review.bench.test.ts`, run with `npx vitest run --root <repo> --dir <scratch>/bench`). The method matches 002:

- Each world is played on its level 3 with the test-suite autopilot (follow the lowest ball, with a sine wobble).
- Each figure is the median of 3 seeds, each 6,000 steps after a 1,500-step warm-up.
- "Multiball" collects a Multiball every 400 steps while live.
- Events per step were counted by wrapping `emit`: 0.02–0.03 per step.

Two runs:

| World | Segments | One ball, µs/step | Multiball, µs/step | Average balls (multi) |
|---|---|---|---|---|
| Outer Space | 12 | 2.7 / 2.7 | 11.9 / 11.4 | 6.7 |
| Verdant Hollow | 782 | 13.1 / 13.1 | 66.3 / 66.7 | 12.3 |
| Pharoughs Tomb | 496 | 6.1 / 6.1 | 38.8 / 37.4 | 9.5 |
| Frozen Sanctuary | 795 | 8.9 / 8.9 | 61.3 / 59.9 | 10.0 |
| Sunken Citadel | 49 | 1.9 / 1.9 | 12.0 / 11.2 | 8.0 / 7.2 |
| Volcanic Forge | 600 | 5.5 / 5.7 | 42.7 / 38.6 | 8.2 |
| Jungle Ruins | 1,406 | 11.5 / 12.2 | 112.5 / 118.4 | 10.6 |

The worst case is Jungle Ruins with about 10 balls: around 0.24 ms per 60 Hz frame (2 steps), under 2% of the frame budget. Against 002: Jungle Ruins' multiball went from 93 to 112–118 µs, and Verdant Hollow's from 27 to 66 µs, both following their segment counts (P2).

**Other scratch checks:**

- `bench/lanes.bench.test.ts`: the ball-area and lane extents per world (Q6). Jungle Ruins' ball area is −16.7 to 16.8, its lane −12.1 to 11.2, centre −0.44. The other worlds are as in the tracker.
- `bench/validate.bench.test.ts`: unknown top-level, `world` and level keys survive `validateWorld`. A fog file without `warning` validates to `warning [0,0]`, `action [18,18]` (Q4).
- `bench/carryover.bench.test.ts`: the rain storm and fog bank carry over into the next level (Q1).

**Temporary files** were all kept outside the repository, in a session scratch folder (`bob-003\`):

- `bench\review.bench.test.ts`
- `bench\lanes.bench.test.ts`
- `bench\validate.bench.test.ts`
- `bench\carryover.bench.test.ts`
- `bench-step.txt` and `bench-step-run2.txt`
- `lanes.txt`
- `validate.txt`
- `carryover.txt`
- `checks.log` (Prettier, oxlint, tsc)
- `tests.log` (Vitest, world-store check, build)
- `lint-a\` and `lint-b\` (the lint experiment)
- `build\` (the build output)

The world-store check creates and removes its own `.tmp/world-store-test-*` folders, which are gitignored. `git status` was clean at the end, and the repository is still at `6f87ac4`.
