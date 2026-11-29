# Refrakt — Code Review #002

**Reviewer:** Bob (senior TypeScript / AAA game developer)
**Date:** 2026-11-29
**Scope:** Full read-only review of the repository at commit `c8fd3b0` on `main` ("Frozen Sanctuary: drain back on the floor; Jungle Ruins: area and snakes tweaked"), 48 commits after review 001 (`b71285a`).

I changed no project files. `git status` was clean at the start and the end. Paths are relative to the repository root, and line numbers refer to `c8fd3b0`.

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

The codebase is in clearly better shape than it was at review 001, and the improvement is real, not cosmetic. Every structural finding from 001 has been dealt with:

- The god objects are split.
- The global registries are replaced by an immutable `Campaign`.
- One allocation-free polygon boundary serves every world.
- The game flow can be tested without a browser.
- Formatting and lint are enforced.

The simulation is now cheap everywhere. The worst case I measured is 93 µs per step, in Jungle Ruins with multiball. Everything passes: 318 Vitest tests, 7 world-store checks, type-check, lint, Prettier and the build.

I found no Critical or High issues. The new findings are mostly second-order:

- **Determinism.** One hidden clock (the wisps' clock) breaks seed replay.
- **Validation.** Validation checks hazards but then keeps the unnormalised copy.
- **Memory.** Decoded audio is loaded per world but never released.
- **Coupling.** A few hazard-specific reach-ins remain in the core.
- **Tooling.** A watcher misconfiguration costs about 20–30 s on every `npm test`.

**Done well:**

- **The simulation.** It is headless (enforced by `tests/architecture.test.ts`), runs on a fixed 120 Hz step and draws from separate seeded streams for drops, hazards and ambience. `World.ts` is down to 423 lines and coordinates small systems through `WorldContext`.
- **Power-ups are data.** One table (`src/gameplay/powerups/powerUps.ts`) holds modifiers and `onCollect`/`onExpire` hooks. The kind count is derived from the enum (`src/gameplay/types.ts:25`).
- **`PolygonBoundary`** (`src/gameplay/arena/boundary.ts`). Flat typed arrays, a bounding-box reject per segment, no allocation per step, plus an escape guard and anti-trap handling.
- **`GameFlow` and `PaddleDriver`.** They are thin, injectable and tested (`tests/gameFlow.test.ts`, `tests/paddleDriver.test.ts`). Queued state changes removed the re-entrancy trap.
- **Lifecycle details.** Context-loss handling, tab-hidden audio suspension, a `ResolutionGovernor` that can recover resolution, `BackdropCache`, and undo snapshots that share the background image.
- **Ambience and hazard decoupling.** It goes through `ambiencePulse` and `HazardTriggers`. A new ambience is one class, one info file and two table lines.
- **The world store** (`tools/world-store.mjs`). It is still a model of defensive local I/O: serial queue, atomic writes, backups before writes, revision checks, and localhost and same-origin checks.
- **Tooling discipline.** Strict TypeScript, no `any` in `src/` or `editor/src/`, Prettier, and oxlint with type-aware promise rules, all clean.

---

## Progress since the last review

I checked each claim in `reviews/bobs-code-review-001-progress.md` against the code.

| 001 finding | Status | Evidence, and whether I agree with the tracker |
|---|---|---|
| 001-S1 Mutable global registries | **Fixed** | `src/content/campaign.ts:74` is an immutable `Campaign`, injected in `src/app/main.ts:43–46`. No `export let` remains. `World.setCampaign` (`src/gameplay/World.ts:186`) exists only for the editor's preview. Agree. |
| 001-S2 `World.ts` god object; power-ups scattered | **Fixed (World), open (GameView)** | `World.ts` is 423 lines, with `BallPhysics`, `BrickField` and `PowerUpSystem` behind `WorldContext`, and power-ups in one table. The 001 roadmap's companion item, splitting `GameView`, has not happened: `src/app/GameView.ts` is 705 lines (720 before). See S4. |
| 001-S3 No hazard interface | **Fixed, with leaks** | `HazardSystem` is at `src/gameplay/hazards/hazards.ts:68` and `World.hazardSystems` at `World.ts:104`. Hazard-specific calls still bypass the interface. See S1. |
| 001-S4 Two polygon paths | **Fixed** | One `PolygonBoundary` serves every world. Agree. |
| 001-S5 `Game` mixes root and game feel | **Fixed** | `src/app/Game.ts` is a 222-line composition root. `GameFlow` and `PaddleDriver`/`PointerDriver` are tested. Agree. |
| 001-S6 Ad-hoc view-to-audio callbacks | **Fixed (superseded)** | `ViewEvents` (`8adaaac`) was later deleted in `8bab2fe`. Ambiences now play their own sound through `AmbienceContext.audio` (`src/gameplay/ambience/Ambience.ts`). The tracker still points to `src/app/viewEvents.ts`, which no longer exists, so the tracker is stale. |
| 001-S7 Launch options | **Fixed** | `src/app/launchOptions.ts`, parsed once in `main.ts:26`. |
| 001-S8 Per-world settings ignored | **Fixed by removal** | The per-world `field` and `grid` were dropped (`src/content/authoredWorlds.ts:148–160` strips the legacy keys). The template `FIELD` is still used for audio pan and the snake shove (Q6). The tracker's follow-up table still lists `src/themes/scenery/*` and `CameraRig` reading `world.field`; neither does any more. |
| 001-P1 Drawn ball area slow | **Fixed** | Measured: 2.7–14.6 µs per step with one ball (see Tooling). |
| 001-P2 Paddle spans every step | **Mostly fixed** | Spans are cached, but the Expand animation never settles exactly, so they are rebuilt on about 626 steps per Expand. See P4. |
| 001-P3 Scarab routes | **Fixed** | The route is cached on the nest at load (`src/gameplay/hazards/scarabs/scarabs.ts:205`). |
| 001-P4 Small per-frame allocations | **Closed by measurement; I agree** | The remaining allocations (`riders()` objects, `.some` closures, `{x,y}` in `GameView.ts:698`) are trivial. The `matchMedia` call is now cached (`src/engine/reducedMotion.ts`). The one exception is `RefraktFx` rays (P3). |
| 001-P5 Resolution never recovers | **Fixed** | `src/engine/render/ResolutionGovernor.ts`, tested. |
| 001-P6 Everything loaded at boot | **Loading fixed; memory open** | Samples and backgrounds are now loaded on demand. Decoded samples are never released, though, so the memory ceiling for a player who visits every world is as high as before, or higher because of the loop copies. See P1. |
| 001-P7 Reflector re-renders the scene | **Closed: code removed** | The Space and Forest scenery and the `Reflector` were deleted (`680d825`). Nothing to do. |
| 001-P8 Brute-force bricks | **Closed by measurement; I agree** | Bricks are a small share of a step that costs at most 93 µs. |
| 001-P9 No dispose or context loss | **Partly fixed; I agree with the decision** | Context loss is handled (`src/engine/render/Renderer.ts:69–77`). Listener cleanup was skipped on purpose (one game per page). `WispView.dispose()` exists but is never called (Q8). |
| 001-Q1 `TrapGuard` never reset | **Fixed** | `World.ts:394`. |
| 001-Q2 How-to text about Prism | **Fixed** | `src/app/UI.ts:104`. |
| 001-Q3 Multiball with Magnet | **Fixed** | `src/gameplay/balls/BallPhysics.ts:82–94`. |
| 001-Q4 Icicle push with pointer | **Fixed** | `src/gameplay/PointerDriver.ts:181–189`. |
| 001-Q5 Escaped ball | **Fixed** | `BallPhysics.ts:128–137`. |
| 001-Q6 Transitions inside a step | **Fixed** | `src/app/GameFlow.ts:256–265`. |
| 001-Q7 Pause and visibility gaps | **Fixed** | `Game.ts:96–100`, `GameFlow.ts:235`, `LOOKAHEAD = 0.35` (`src/app/audio/Music.ts:35`). |
| 001-Q8 Hit-stop comment | **Fixed** | `GameFlow.ts:460–461`. |
| 001-Q9 No formatter or linter | **Tooling fixed; the cited items are still open** | Prettier and oxlint are clean. But the specific readability items 001 listed are still there: the orphaned doc comment at `GameView.ts:189`, the doubled doc comment at `UI.ts:488–489`, `UI.setLevel(_name)` at `UI.ts:459`, and `BrickView.colorOf(_time)` at `src/gameplay/bricks/BrickView.ts:180`. See Q8. |
| 001-Q10 `Game`, `UI`, `AudioDirector` untested | **Fixed except `UI`** | Agree. `GameView` and the editor's `main.ts` have no tests either. |
| 001-Q11 No CI, unchecked indexing, slow tests | **Closed by decision; partly agree** | Dropping `noUncheckedIndexedAccess` is the right call (1,004 `!`s in bounded loops buys nothing). Deferring CI is acceptable for a one-person repository. However, about half of `npm test`'s wall time is a misconfigured watcher (Q4), and there is no single `verify` script. |
| 001-Q12 Editor undo memory | **Fixed** | `editor/src/undoSnapshot.ts`. |

---

## Architecture overview

- **`src/engine`**: game-agnostic code. `FixedStepper`/`TimeFx`, `Pool`, `Random`, `EventBus`, `StateMachine`, `Input`, `Renderer` (composer, bloom, screen effects, governor), `ParticleSystem`, `AudioEngine` (buses, on-demand samples, crossfaded loops) and `reducedMotion`.
- **`src/content`**: `Campaign`/`WorldEntry`, world validation (`authoredWorlds.ts`), file loading (`fileWorlds.ts`), levels and music ids.
- **`src/gameplay`**:
  - The simulation: `World` with `BallPhysics`, `BrickField`, `PowerUpSystem`, `AmbienceClock`, `HazardTriggers`, and four `HazardSystem`s (snakes, icicles, scarabs, wisps).
  - The arena: `arena/boundary.ts` and `arena/playAreas.ts`.
  - Input mapping: `PaddleDriver` and `PointerDriver`.
  - Each element's three.js view lives beside it (17 files import three). The ambiences (rain, snow, dust, fog) are view-side classes that also play their own sound.
- **`src/themes`**: now a single file, `scenery/Environment.ts` (lights and the PMREM studio).
- **`src/app`**:
  - `main.ts` boots.
  - `Game` is the composition root and frame loop.
  - `GameFlow` holds the states.
  - `GameView` holds every effect's event handlers and the per-frame view updates.
  - Also here: `AudioDirector`, `Music`, `UI`, `Storage`, `BackdropCache` and `WispDebugPanel`.
- **`editor/src`**: a module-level script (`main.ts`, 783 lines) plus tool classes (`PathTool`, `AreaEditor`, the hazard and ambience editors). They render through a real `World` and `GameView` (`Scene.ts`).
- **`tools/`**: the world store and dev-server plugin, the wisp SFX generator and the PDF renderers.

**Data flow per frame:**

```
Game.frame (requestAnimationFrame)
  → Music.update                          schedules 350 ms ahead
  → GameFlow.update → fsm.update
      simulate: TimeFx.apply → PaddleDriver.frame
                FixedStepper.advance → [PaddleDriver.input → World.step → afterStep] × N
                    World.step: refrakt, effects, paddle, bricks, balls, lasers, drops,
                                AmbienceClock (→ ambiencePulse → HazardTriggers), hazards, checkCleared
                    (events → GameView, AudioDirector, GameFlow, HazardTriggers)
                GameView.update(alpha)    interpolated views, particles, ambience.onFrame
      applyPendingState
  → hearWisps → Renderer.setRefrakt → Renderer.render (+ governor) → frame stats
```

---

## Findings: Structure

### S1. Hazard-specific calls still bypass `HazardSystem` — Medium, effort M

**Evidence:**

- `src/gameplay/balls/BallPhysics.ts:6` imports `paddleSlope` from the scarab module. `:394` calls `world.scarabs.crush(ball.x)` on every paddle bounce.
- `src/gameplay/WorldContext.ts:500` exposes `scarabs` to every system.
- `src/gameplay/entities/EntityViews.ts:536` reads `world.scarabs.clinging`.
- `src/app/GameView.ts:199` and `:617–622` iterate `world.icicles.items` and `world.scarabs.nests` directly.
- `World.ts:92–99` keeps a named field for each hazard.

**Why it matters:** The interface makes loading and stepping generic, but the ball physics (the heart of the game) knows about scarabs. Any new hazard that reacts to a bounce, or tilts the paddle, will add another special case in `BallPhysics`.

A new hazard currently touches about ten files:

- `hazards.ts` (kind, `WORLD_HAZARDS`, `hazardOf`, validation)
- the system
- `World` (its field and the list)
- the view, plus `GameView` (its field, update call and handlers)
- `AudioDirector`
- `samples.ts`
- the editor's `HazardChoice` and layer list, plus its tool

**Fix:** Move "paddle lean" onto the `Paddle`: `paddleSlope(p)` reads only `p.lean`, so it belongs in `types.ts` or a paddle helper. Add optional hooks to the interface:

```ts
interface HazardSystem {
  onPaddleBounce?(x: number): void;
  readonly paddleLoad?: number; // e.g. clinging riders, for the view's tint
}
// BallPhysics.paddleBounce:
for (const h of world.hazardSystems) h.onPaddleBounce?.(ball.x);
```

Then remove `scarabs` from `WorldContext`. On the view side, give each hazard view an `onEvent`/`update` pair, registered in a list the way `AMBIENCE_TYPES` is, so `GameView` stops naming hazards.

### S2. Simulation logic hangs off the public event bus, which swallows exceptions — Low–Medium, effort S

**Evidence:** `src/gameplay/hazards/HazardTriggers.ts:409` subscribes to `ambiencePulse` on `World.events`, the same bus the view and audio use. `src/engine/core/EventBus.ts:30–36` catches and logs every listener's exception.

**Why it matters:** When a cued hazard throws inside `trigger()`, the bus logs it and the step carries on with a half-applied pulse. The simulation then diverges silently instead of failing a test. The order in which the view, audio and simulation listeners run also becomes part of the simulation.

**Fix:** Inside the step, call the triggers directly, then emit the event for presentation:

```ts
if (this.ambience.update(dt, live)) this.hazardTriggers.cue('pulse'); // returns true on a pulse
```

Keep the bus for observers only, and consider rethrowing in tests (`EventBus` constructed with `{ isolate: false }`).

### S3. The editor is one module-level script — Low, effort M

**Evidence:** `editor/src/main.ts:35–61` holds 20-odd mutable `let`s, and its DOM wiring runs at import (`:282–783`). Tool classes communicate through callbacks into these globals.

**Why it matters:** The editor can only be tested through `editor/browser-smoke.mjs`, which needs a fresh `dist/` (it serves `dist`, at `:40`). Undo, dirty tracking, the session and the library logic cannot be unit-tested, and they are where editor bugs have been: the reload race, drain splitting, the session restore.

**Fix:** Extract an `EditorModel` (data, selected level, undo and redo, dirty flag, session) with plain methods (`snapshot`, `history`, `replace`, `commitArea`, …) and test it with Vitest. `main.ts` then only binds the DOM.

### S4. `GameView` is still a 705-line event switchboard — Low, effort M

**Evidence:** `src/app/GameView.ts:294–629` is a single `bindEvents` with about 35 handlers covering bricks, balls, Refrakt, power-ups, the shield, snakes, icicles (`:472–528`) and scarabs (`:530–623`).

**Why it matters:** This is where every new hazard or power-up effect lands. Splitting it is what 001's roadmap item 9 asked for, and `RefraktFx` shows the pattern works.

**Fix:** Create `IcicleFx`, `ScarabFx` and `BrickFx` modules, each with `bind(events, particles, …)`, owned by their views (see S1).

### Type design and layering

Type design is good: discriminated unions for hazards, `satisfies` records, `as const` tuples and no `any`.

Two small notes:

- `HazardKind` mixes `'snake'`/`'icicle'`/`'icicles'` with world hazards `'snakes'`/`'icicles'` (`hazards.ts:14–30`). It is workable, but it confuses readers.
- `src/themes` now contains one file. Either fold it into `app` or `engine/render`, or keep it deliberately as the home for future shared scenery. The four-tier layer table is otherwise carrying an empty layer.

---

## Findings: Performance

Measured step costs are in Tooling. In short, CPU per step is no longer a concern anywhere.

### P1. Decoded audio is never released; loops keep a second full copy — Medium, effort S–M

**Evidence:**

- `src/engine/audio/AudioEngine.ts:95` (`samples`) and `:97` (`loopBuffers`) are only ever added to. There is no release path.
- `want()` is called for each world's hazards on every `levelLoaded`, the menu demo included (`src/app/Game.ts:58`). Each ambience also calls it on `start` (`src/gameplay/ambience/Ambience.ts:143`), whether or not sound is on.
- `loopBuffer()` (`AudioEngine.ts:325–348`) builds a second full-length buffer for every looped clip.

**Size:** I computed decoded sizes from the clip durations (`ffprobe`) as 48 kHz float32. These are estimates, not browser measurements.

| Clips | Decoded size |
|---|---|
| Fog (`fog-drone` 61 s stereo, `whispers` 60 s stereo, bell, horns) | ≈ 55 MB, plus about 22 MB for the drone's loop copy |
| Snow (`winter-storm` 61 s stereo) | ≈ 23 MB |
| Rain (`rain-heavy` 26.5 s, three thunders) | ≈ 20 MB, plus about 10 MB of loop copy |
| Wisps (including the hover loop and its copy) | ≈ 17 MB |

A player who clicks through the menu's world picker ends up holding about 150 MB of PCM for the rest of the session, most of it for worlds they are not playing. That is a real risk on phones and low-memory tabs.

**Fix:**

- Track the samples each world wants, and release the others (`samples.delete`, `loopBuffers.delete`, `requested.delete`) when a different world's level loads.
- Defer ambience `want()` until `soundOn()` first becomes true, so the menu demo never downloads or decodes anything.
- Downmix the ambience beds to mono, or shorten them to about 20 s seamless loops, which halves or thirds the cost.
- For loops, consider `src.loopStart`/`loopEnd` on a buffer that has the crossfade baked in at encode time, instead of a second buffer at runtime.

### P2. All four ambiences, and their 10 lights, live in the scene for good — Low–Medium, effort M. *Likely; verify in play.*

**Evidence:**

- `src/app/GameView.ts:69–70` and `:120–124` construct every ambience at boot.
- `Ambience.addLight` (`src/gameplay/ambience/Ambience.ts:205`) never removes a light.
- The lights are: the dust torches (`src/gameplay/ambience/dust/Dust.ts:342–343`), the rain lightning (`src/gameplay/ambience/rain/Rain.ts:112`), and the environment's hemisphere, three directional and three point lights (`src/themes/scenery/Environment.ts:48–58`, `:80`).

**Why it matters:** That is 1 hemisphere, 4 directional and 5 point lights in every fragment of every lit material, in every world, even with the torches at intensity 0. Physical clearcoat glass bricks are the fill-heavy surface here. Keeping the count constant was chosen deliberately to avoid recompiles, which is right in principle. But the count could be constant and smaller. I could not time the GPU headlessly.

**Fix:** Keep a fixed "ambience light rig" (for example two point lights and one directional) that the active ambience borrows: positions, colours and intensities set in `onStart`, zeroed in `onStop`. Measure the cost first with `EXT_disjoint_timer_query` or Spector on Pharoughs Tomb.

### P3. Refrakt rays allocate per ray and use `shift`/`splice` — Low, effort S

**Evidence:** `src/gameplay/refrakt/RefraktFx.ts:345–346` creates an object literal and calls `color.clone()` for every ray (11 per shattered brick, 12 per ball at the end). It evicts with `rays.shift()`, and `update` removes rays with `splice` (`:258–262`).

**Why it matters:** This is the one effect that is not pooled, and it runs at the game's busiest moment: Refrakt, often with multiball. It is not a frame-time problem today, but it is out of step with the rest of the view code.

**Fix:** Use a fixed ring of `RAY_CAPACITY` ray structs with preallocated colours, and swap-remove dead rays as `ParticleSystem` does.

### P4. Expand's width never reaches its target, so lane spans keep rebuilding — Low, effort S. *Confirmed.*

**Evidence:**

- `src/gameplay/World.ts:322` eases the width exponentially.
- `:355–364` rebuilds the spans (`paddleIntervals`: `flatMap`/`filter`) whenever `width !== spansWidth`.
- Measured: after one Expand, the width changed on 626 of 2,400 steps (about 5 s of rebuilds at its start and end). It ended at `4.2000000017904595`, never exactly `PADDLE.width`.

**Fix:**

```ts
p.width += (targetWidth - p.width) * Math.min(1, dt * 10);
if (Math.abs(targetWidth - p.width) < 1e-3) p.width = targetWidth;
```

Optionally quantise the width used for spans to about 0.01.

### P5. Dense corner sampling, and backgrounds with mipmaps — Low, effort S

**Evidence:**

- `src/gameplay/arena/playAreas.ts:80` always takes 12 samples per rounded corner. Jungle Ruins (100 points, radius 0.5) becomes 1,276 segments and Frozen Sanctuary 717. `PolygonBoundary.sweep` box-tests every segment on every bounce iteration (`boundary.ts:130–132`), so Jungle Ruins is the slowest world with multiball (93 µs per step).
- `src/app/backdrops.ts:16–20` loads screen-aligned 1600×900 backgrounds with mipmaps enabled by default. That costs about a third more GPU memory and a mip build each time a world is shown again.

**Fix:**

- Choose the number of samples per corner from the turn angle and the trim length (for example a 0.02-unit chord error). For small radii that is 3–4 samples.
- If segment counts keep growing, bucket segments by x.
- For backgrounds, set `texture.generateMipmaps = false` and `texture.minFilter = THREE.LinearFilter`.

---

## Findings: Quality

### Q1. Wisps keep a clock that is never reset, so seeded runs don't replay — Medium, effort S. *Confirmed.*

**Evidence:** `src/gameplay/hazards/wisps/wisps.ts:141` declares `private time = 0`. Line `:253` increments it in every `update`, the menu demo included. Nothing resets it: `load`, `reset` and `World.newGame` all leave it alone. `drift()` steers each wisp from `this.time` (`:379` onward), and the wisps bend the ball's path.

**Reproduction:** I ran the same seed twice on the same `World` in Verdant Hollow, level 3, 20,000 steps each:

| Run | Fingerprint |
|---|---|
| First run | `167377009:7250:2:3` |
| Second run, same `World` | `591878878:6600:5:3` (different) |
| Fresh `World` | `167377009:7250:2:3` |
| Control (Outer Space, no wisps), both runs | identical |

**Why it matters:** The class claims "deterministic for a given seed", and replay, bug repro by seed and the `?autopilot` captures all depend on that. The existing determinism test uses fresh `World`s, so it can't catch this.

**Fix:** Use `World.time`, which is passed in or reset in `load(…, firstOfLevel)`, or at least reset `this.time` in `reset(true)`. Add a regression test that runs the same seed twice on one `World`, for every shipped world.

### Q2. `validateWorld` checks hazards but returns the raw copy — Medium, effort S. *Confirmed.*

**Evidence:** `src/content/authoredWorlds.ts:96` builds normalised `defs` with `validateHazards`, which renames the legacy `flameColor` to `bodyColor`, lower-cases colours and drops unknown keys. But `:131` returns `structuredClone(data)`, so `result.hazards` is the original input. The only use of `defs` is the "wisps without settings" default at `:140`.

**Reproduction:** `validateWorld({...createWorld('w'), hazard: 'wisps', hazards: [{ kind: 'wisps', flameColor: '#CCFCFF', junk: 1 }]}).hazards` returns `[{"kind":"wisps","flameColor":"#CCFCFF","junk":1}]`.

**Why it matters:**

- The upgrade path in `tests/wisps.test.ts:73–79` exists only at the `validateHazards` level. A browser-saved world from before `fa50f32` loses its wisp colour in play.
- The world store saves the output of `validate(request.world)` (`tools/world-store.mjs:121`), so junk keys get written to disk.
- `validateArea` similarly returns its input unchanged, extra keys included.

**Fix:** Build the result from validated parts: `result.hazards = defs`, and areas and levels re-projected the same way. Add a test at the `validateWorld` level for the `flameColor` upgrade.

### Q3. The editor draws the ball area differently from the walls the ball hits — Low, effort S. *Confirmed.*

**Evidence:**

- `editor/src/PathTool.ts:676` draws every outline with `roundedPath` (`src/engine/core/paths.ts:48–78`), which rounds all corners.
- Collision uses `areaSegments` (`src/gameplay/arena/playAreas.ts:57–90`), which keeps both drain corners sharp and hard-codes 12 steps instead of `CORNER_STEPS`.
- The comment at `paths.ts:8–9` says the two round play areas "the same way".
- `AreaEditor.drawDrain` (`editor/src/AreaEditor.ts:326`) uses `areaSegments`, so the amber drain line and the cyan outline disagree at the corners.

**Measured gap between the editor outline and the collision contour:** 0.18 units in Frozen Sanctuary (radius 2.5), 0.10 in Pharoughs Tomb and Jungle Ruins, and 0 in the worlds with radius 0.

**Fix:** Have one function, `roundedPath(points, closed, radius, { sharp: [i, j] })`. Make `areaSegments` wrap it, and have the editor pass the drain's corners.

### Q4. The Vite validator servers watch `.tmp/`, adding about 20–30 s to `npm test` — Medium, effort S. *Confirmed.*

**Evidence:**

- `5a541ea` added `server.watch.ignored: ['**/.tmp/**']` to `vite.config.ts`.
- The helper servers use `configFile: false` and so don't get it: `tools/world-store.check.mjs:12`, `editor/browser-smoke.mjs:23` and `tools/world-files-plugin.mjs:258` (`npm run preview` startup).
- The local `.tmp/` holds about 8,700 files (1 GB).

**Measured:** `ssrLoadModule('/src/content/authoredWorlds.ts')` took 19,598 ms as configured and 530 ms with `.tmp` ignored. The world-store check's first test took 36.8 s and 31.6 s on two runs. The other tests take about 0.2–0.5 s each, and the whole check takes 41–50 s.

**Fix:** These throwaway servers need no watcher at all: `server: { middlewareMode: true, ws: false, watch: null }`. Alternatively, export one shared `WATCH_IGNORED` constant.

### Q5. Event-bus re-entrancy — Low, effort S. *Hardening.*

**Evidence:** `EventBus.emit` (`src/engine/core/EventBus.ts:27–37`) iterates the live handler array. `off` splices it (`:24`), so a listener that unsubscribes during dispatch makes the next listener be skipped.

**Why it matters:** No listener does this today. The unsubscribe function returned by `on()` invites it, though, and in a simulation-adjacent bus the failure would be silent.

**Fix:** Snapshot the array when dispatching (`const list = this.handlers.get(type)?.slice()`), or have `off` mark handlers dead and compact them after dispatch.

### Q6. Template-arena assumptions remain — Low, effort S. *Hardening.*

**Evidence:**

- The snake bite shoves "towards the centre" at x = 0 (`src/gameplay/hazards/snakes/snakes.ts:129`).
- Stereo pan scales by `FIELD.halfWidth` (`src/app/audio/AudioDirector.ts:77–79`).
- Wisp bounds default to ±14 until `load` runs (`src/gameplay/hazards/wisps/wisps.ts`).

All shipped areas are roughly centred, so nothing fails today. A world with an off-centre lane would have its bite push the paddle towards a wall.

**Fix:** Pass the lane's centre (`(paddleSpan[0] + paddleSpan[1]) / 2`) to the hazards in `load`, and pan by `boundary.bounds`.

### Q7. Developer-facing UI ships to players — Low, effort S

**Evidence:** The HUD template always includes the "Frame ms / cpu" readout (`src/app/UI.ts:64`), and `Game.recordFrame` updates it twice a second (`src/app/Game.ts:191–203`).

**Fix:** Put it behind a `?stats` launch option, which fits the existing `LaunchOptions` pattern.

### Q8. Leftovers: stale comments and dead code — Low, effort S

**Evidence:**

- The orphaned doc comment at `GameView.ts:189`, and two stacked doc comments at `UI.ts:488–489`.
- Unused parameters: `UI.setLevel(_name)` (`UI.ts:459`) and `BrickView.colorOf(_time)` (`BrickView.ts:180`). Both were flagged in 001-Q9.
- Dead code: `Music.beat` and the kick ring that feeds it (`src/app/audio/Music.ts:858–891`, no readers), `WispView.dispose()` (never called), `heartSvg` (`src/gameplay/powerups/icons.ts:98`) and `setSurfaceGlow` (`src/engine/render/shaders.ts:254`) are exported with no users.
- `editor/src/main.ts:49` has an `eslint-disable` comment in a repository that uses oxlint.
- The progress tracker cites `src/app/viewEvents.ts` and the scenery templates, both of which have been deleted.

**Fix:** One tidy-up commit. oxlint can catch unused exports and parameters in future, for example with `unicorn/no-unused-properties` or an occasional `knip` run.

### Q9. Gaps in tests and verification — Low, effort S

**Evidence:**

- There are no tests for `UI`, `GameView` or the editor model (S3).
- The browser smoke test needs `npm run build` into the real `dist/` (`editor/browser-smoke.mjs:40`), so it cannot run without touching build output.
- There is no single script that runs the whole local gate the project relies on in place of CI.

**Fix:**

- Let `browser-smoke.mjs` build into `.tmp/smoke-dist` (`vite build --outDir`).
- Add `"verify": "prettier --check . && oxlint --type-aware --deny-warnings && tsc --noEmit && npm test && vite build --outDir .tmp/verify-dist"`.
- Add the Q1 replay test and the Q2 `validateWorld` test.

### Checked and found correct

- **Pause during a level transition.** It resumes the countdown (`GameFlow.ts:342–349`).
- **Level cleared and life lost in the same step.** `checkCleared` respects `over`, and a life lost during `cleared` is ignored (`BallPhysics.ts:139`).
- **Power-up warnings and expiry.** Magnet's `onExpire` releases a held ball.
- **Lasers.** They only fire while live.
- **Drops.** None spawn after the clear.
- **Pointer versus keyboard handover.** It goes through `POINTER_TAKEOVER_PX`, and `Input.reset` runs after menus.
- **Hidden tab.** It pauses, suspends the audio context, and `realDt` is clamped to 0.1 s on return.
- **Context loss.** The game pauses and redraws on restore.
- **Backdrop races.** `BackdropCache` disposes a texture that loads after the world has changed.
- **World switching in the menu.** The loading backdrop is set synchronously, so no disposed texture is ever drawn.
- **Drain line.** Every shipped ball area's drain is its bottom edge: 0% of the interior lies below the drain line, which `PolygonBoundary.depenetrate` relies on (`boundary.ts:260`).

---

## Prioritised roadmap

| # | Change | Findings | Effort | Rationale |
|---|---|---|---|---|
| 1 | Reset or derive the wisp clock, and add a test that runs the same seed twice on one `World` for every world. | Q1 | S | Restores the determinism guarantee everything else relies on. |
| 2 | Return the validated hazards and areas from `validateWorld`, with a test at that level. | Q2 | S | Data correctness; stops junk keys reaching disk. |
| 3 | `watch: null` on the helper Vite servers, plus an `npm run verify` script. | Q4, Q9 | S | Saves about 20–30 s on every test run; makes the local CI substitute a single command. |
| 4 | Release audio per world, defer ambience loading until sound is on, and slim the loops. | P1 | S–M | The largest memory risk left, up to about 150 MB of PCM. |
| 5 | Move hazard hooks onto the interface (`onPaddleBounce`, paddle lean) and drop `scarabs` from `WorldContext`. | S1 | M | Keeps the core physics free of hazard knowledge. |
| 6 | Call `HazardTriggers` directly from the step, and snapshot handlers in `EventBus.emit`. | S2, Q5 | S | Simulation errors should surface, not be logged and skipped. |
| 7 | One corner-rounding routine with sharp-corner support, shared by the editor and collision; adaptive corner samples. | Q3, P5 | S | What you draw is what the ball hits; cuts the segment count 3–4×. |
| 8 | Snap the Expand width; pool Refrakt rays; disable background mipmaps. | P4, P3, P5 | S | Small, cheap, and consistent with the pooling elsewhere. |
| 9 | Measure the light cost, then a shared ambience light rig. | P2 | M | Possibly the cheapest GPU win; measure before changing anything. |
| 10 | Split `GameView`'s handlers into per-element FX modules; extract an `EditorModel`. | S4, S3 | M | Lowers the cost of adding hazards and effects; makes the editor testable. |
| 11 | Tidy-up commit (dead code, stale comments, `?stats`), and refresh the progress tracker. | Q8, Q7, Q6 | S | Hygiene. |

---

## Tooling and results

| Command | Result |
|---|---|
| `npx tsc --noEmit` | Passed, 0 errors. |
| `npx oxlint --type-aware --deny-warnings` | Passed, 0 warnings. |
| `npx prettier --check .` | Passed: "All matched files use Prettier code style!" |
| `npx vitest run` | Passed: 36 files, 318 tests, 0 failures, 24.35 s (tests 63%). |
| `node --test tools/world-store.check.mjs` | Passed: 7/7, in 50.3 s and 41.5 s on two runs. The first test alone took 36.8 s and 31.6 s (see Q4). |
| `npx vite build --outDir <scratch>/build --emptyOutDir` | Passed in 0.7 s. JS: shared chunk 880 kB (247 kB gzip), game 52 kB, editor 67 kB. The largest assets are audio up to 980 kB (fog drone, winter storm, whispers). The project's `dist/` was not touched. |
| Scratch: Vite SSR load timing (`ws-timing.mjs`) | `ssrLoadModule(authoredWorlds)` took 19,598 ms as configured and 530 ms with `.tmp` ignored. `validateWorld` takes 4–15 ms per shipped world. |
| `ffprobe` on every recorded sound | The durations used for the P1 estimates. |

**`World.step` benchmark** (scratch Vitest file). Each world was played on level 3 with a simple autopilot. Each figure is the median of 3 runs of 6,000 steps after a 1,500-step warm-up. "Multi" collects a Multiball every 400 steps while live.

| World | One ball, µs/step | Multiball, µs/step |
|---|---|---|
| Outer Space | 2.7 | 14.5 |
| Verdant Hollow | 10.4 | 26.9 |
| Pharoughs Tomb | 8.1 | 35.7 |
| Frozen Sanctuary | 9.7 | 61.8 |
| Sunken Citadel | 3.0 | 14.7 |
| Volcanic Forge | 4.5 | 19.3 |
| Jungle Ruins | 14.6 | 93.4 |

The same scratch suite also produced:

- the wisp determinism fingerprints (Q1)
- the `validateWorld` output (Q2)
- the drain-line interior check: 0% in every world
- the Expand settling count: 626 of 2,400 steps (P4)
- the gaps between the editor outline and the collision contour (Q3)

**Temporary files** are all outside the repository, under `C:\Users\conor\AppData\Local\Temp\claude\4024bdf407e702f6\aeff433b-6682-4c16-aa76-ec7fdcf23089\scratchpad\bob-002\`:

- `bench\review.bench.test.ts`
- `bench\outline.bench.test.ts`
- `ws-timing.mjs`
- `checks.log`
- `worldstore2.log`
- `build\` (the build output)

The world-store check creates and removes its own `.tmp/world-store-test-*` folders, which are gitignored. `git status` was clean after every command, and the repository is still at `c8fd3b0`.
