# Code Review #006: Refrakt

**Reviewer:** Bob (senior TypeScript / game engine) · **Date:** 2026-12-24 · **Commit reviewed:** `3dafa3e` ("Sunken Citadel: the kraken, a living sea and its own score")
**Focus:** standard scope, with extra weight on performance and maintainability (SOLID, duplication, sizes, naming) · **Line numbers:** from `3dafa3e`

40 commits have landed since review 005 (`e8041e4`): 186 files, +14,107/−4,757. I read every module under `src/` and `editor/src/`, plus `tools/` and `deploy/`. Tests and CSS I read selectively.

---

## 1. Executive summary

**The game is in very good shape.** The new features have not cost it its smoothness, and nearly all of 005 is fixed in the code. I found no Critical or High issue. There is one Confirmed bug a player can notice.

- **Frame pacing:** 11 levels at vsync, about 1,200 frames each. Interval p99 was 16.9–17.0 ms on every level, with at most a few frames over 20 ms. No shader linked in play.
- **GPU:** p50 2.9–4.8 ms per frame, including kraken attacks and the aurora.
- **Combo and loss moments:** no frame over 20 ms in any window I captured. In 005 every lost combo stuttered.
- **Simulation:** as fast as, or faster than, 005 at p50, p95 and p99 on almost every level.
- **Allocation:** 1.9 MB/s on Outer Space L1 (3.5–3.7 in 005), but 5.8 MB/s in the kraken world.

**Top five things to do**

1. **Q1 (Medium, S): the solar wind and undersea surge stop early after a lost life.** Confirmed by reproduction. The simulation holds the cycle until the ball is back in play; the effect keeps counting down. The wind died 1–21 s before its exit, while wormholes could still open.
2. **P1 (Medium, M): about 350 ms of the ~1.4 s start-up is painting three hazard skins.** Every start pays for it, whichever world is played.
3. **S1 (Medium, M): adding a hazard means editing about nine shared files.** Most of it is compiler-checked, but some of it fails silently, and three pieces are plain copies.
4. **P2 (Low, S): an idle kraken uploads 14.7 KB every frame in every world.** That is about three quarters of Outer Space L1's upload traffic. It is a one-line fix with a helper you already have.
5. **S2 (Medium, S): Stardust and Undersea are partly the same code, bug included.** Share it while fixing Q1.

**Finding counts**

| Area | Critical | High | Medium | Low |
|---|---|---|---|---|
| Structure | 0 | 0 | 3 | 5 |
| Performance | 0 | 0 | 1 | 4 |
| Quality | 0 | 0 | 1 | 9 |

### Done well

- **Layering is enforced.** `tests/architecture.test.ts` checks import direction, keeps `engine` free of game code, and keeps the simulation free of three.js.
- **Ambiences are open for extension.** A new one is its own folder plus one line each in `ambiences.ts` and `ambienceTypes.ts`. The editor needs nothing. The `Ambience` base class is a sound template method.
- **Settings tables** (`*_FIELDS` with `validateSettings` and `withSetting`) drive validation, defaults and the editor's controls from one place.
- **Cues are decoupled.** Hazards never know about ambiences, and the reverse. `HazardTriggers` is the only bridge.
- **The 005 splits held.** `UI.ts` is 394 lines, `AudioDirector.ts` 230, and the reward, flight and callout logic is headless and tested.
- **`EditorModel` has no DOM in it** and is tested.
- **Very little suppression or debt marking:** no `as any`, `@ts-ignore`, lint-disable, TODO or FIXME in source or tests.
- **World saving is careful:** atomic writes, a backup before every overwrite, revision checks, path validation and same-origin checks.
- **Comments usually say why**, often with the measurement behind the choice.

---

## 2. Progress since the last review

Checked against the code, not just the tracker. "Measured" means I re-measured it.

| 005 item | Status | Evidence |
|---|---|---|
| P1 lost-combo shards repaint | **Fixed, measured** | 0 frames over 20 ms in the 5 lost-combo windows captured (L5, L45); interval p99 16.9–17.0 ms |
| P2 materials drawn twice | **Fixed** | `forceSinglePass` present; allocation on L1 is about half of 005 |
| P3 forced layout from callouts | **Fixed** | `src/app/replay.ts`, used by the HUD |
| P4 prewarm cost | **Fixed** | `src/app/hud/prewarm.ts`; warm start ~1.37–1.44 s |
| P5 endless animations | **Fixed as far as checked** | 4–8 running animations across all 11 levels. I did not repeat the after-rewards probe |
| P6 synchronous first program query | **Fixed** | `checkShaderErrors = import.meta.env.DEV` in `Renderer.ts` |
| S1 `UI.ts` god object | **Fixed** | 394 lines; pieces under `hud/` and `screens/` |
| S2 scattered moment timings | **Fixed** | `src/gameplay/moments.ts` |
| S3 `AudioDirector` constructor | **Fixed** | Cues are functions in `audio/cues/`. The constructor is now 86 lines |
| S4 effects wiring | **Fixed** | `FxKit` |
| S5 duplicated easing | **Partly regressed** | The easing helpers are shared, but `lerp`/`clamp` have local copies again (S7) |
| Q1 stale comments | **Fixed**, new ones since | See Q7 |
| Q2 best-time rounding | **Fixed** | `withTime` rounds before comparing |
| Q3 perf readout | **Fixed** | Late and long frames in `src/app/debug/` |
| Q4 reflections after context loss | **Fixed in code** | Not re-tested with a forced context loss |
| Q5 `comboEnded`/`lifeLost` order | **Fixed** | `lifeLost` carries `missedCombo` (`World.ts:451`) |
| Q6 new game detected by score | **Fixed** | Explicit `resetRun()` |
| Q7 production warning | **Fixed** | Behind `import.meta.env.DEV` |
| Q8 untested re-tuned logic | **Fixed** | Tests for call curve, shards, flights, reward art, loss dim |
| 004-P3 DPR 2 with MSAA | **Fixed** | High is capped at 1.5 |
| 004-P4 governor uses fps only | **Fixed** | Steps by GPU time and refresh rate |
| 004-P5 whole-buffer uploads | **Partly regressed** | Old pools use `uploadFirst`. Newer code bypasses it (P2) |
| 004-P6 boot fetch | **Closed**, agreed | Files load from local disk in the desktop app |
| 004-Q3 ball escaping above the drain | **Fixed** | `tests/drainCorners.test.ts` passes |
| 003-Q6 template-arena assumptions | **Deferred** | Unchanged |

---

## 3. Architecture overview

```
engine/    generic: core maths, events, input, audio graph, renderer, light rig, particles
content/   worlds, campaign, validation, lighting, accents   } one tier; they import each other
gameplay/  World (rules) + hazards, ambience, bricks, views  }
themes/    scenery every world shares
app/       Game, GameFlow, GameView, UI, AudioDirector, Music, entry point
editor/    separate page: EditorModel + panels, reusing GameView through EditorScene
tools/, deploy/   world store, smoke tests, Electron shell
```

**One frame**

1. `Game` advances the clocks (`FrameTime`: real, simulation, effects, presentation).
2. `PaddleDriver` turns pointer, keyboard or autopilot into a `StepInput`.
3. `World.step` runs at a fixed 120 Hz: timers, paddle, launch, bricks, balls, lasers, drops, `AmbienceClock`, then each `HazardSystem`.
4. Events go out on the `EventBus` to the view, the sound and the HUD.
5. `GameView.update` interpolates the views and updates the hazard visuals and the ambience.
6. `Renderer` draws the scene (MSAA), then bloom, then the screen pass. `ResolutionGovernor` watches the GPU time.

Hazard chain: `hazards.ts` (types, validation) → `*System` (rules) → `HAZARD_VISUALS` and `HAZARD_SOUNDS` (presentation) → editor `HazardChoice`.

---

## 4. Findings

Tags are severity / effort. Bugs are marked **Confirmed**, **Likely** or **Hardening**. Everything else is judgement.

### What it costs to add something

| To add… | Shared files that must change | Safety net |
|---|---|---|
| **Ambience** | 2 (`ambiences.ts`, `ambienceTypes.ts`) | Compiler. **Good** |
| **Power-up** | `types.ts`, `powerUps.ts` (table), `icons.ts`; `PaddlePowers.ts` if it shows on the paddle | Compiler, except the icon (Q3) |
| **Brick type** | `types.ts`, `config.ts` (HP, points), `content/levels.ts` (symbol), `BrickField.ts` (rule), `BrickView.ts` (look), editor `main.ts` (two parallel arrays) and `style.css` | Partial: the editor arrays and CSS are unchecked |
| **Hazard** | `hazards.ts` (~8 places), `World.ts`, `hazardVisuals.ts`, `hazardSounds.ts`, `AudioDirector.ts`, `events.ts`, `HazardChoice.ts`, `CycleTimeline.ts`, `authoredWorlds.ts`. If it grips or moves the paddle: also `types.ts`, `World.updatePaddle`, `EntityViews.ts` | Mixed (S1) |

Evidence: `e3b91dd` (wormholes) and `3dafa3e` (kraken) each touched all nine of the shared files in the hazard row.

### Size table

Class and function lengths come from a syntax-tree scan, so they include comments and blank lines. There are 117 classes and 2,346 functions; 21 functions are 100 lines or more.

**Modules**

| Module | Lines | Responsibilities | Verdict |
|---|---|---|---|
| `gameplay/entities/EntityViews.ts` | 1,197 | 8 unrelated views and pools | **Split** (S3) |
| `gameplay/hazards/scarabs/scarabs.ts` | 1,182 | One state machine | Cohesive. Break up one method (S8) |
| `gameplay/hazards/wisps/WispView.ts` | 973 | One effect and its shaders | Cohesive. Leave |
| `gameplay/ambience/dust/Dust.ts` | 940 | One ambience: drawing and synthesised sound | Mostly cohesive. Sound could move out when next touched |
| `gameplay/ambience/fog/Fog.ts` | 834 | One ambience and its noise volume | Leave |
| `editor/src/main.ts` | 816 | ~9 page concerns in one script | **Split** (S5) |
| `editor/src/PathTool.ts` | 798 | One interaction tool | Cohesive. Leave |
| `app/audio/Music.ts` | 701 | Sequencer plus 4 of the 6 tracks | **Finish the split** (S4) |
| `engine/audio/AudioEngine.ts` | 679 | Graph, samples, loops, synth voices | Borderline. Leave for now |
| `app/GameFlow.ts` | 670 | Screens and run lifecycle | Cohesive. Leave |
| `gameplay/hazards/snakes/SnakeView.ts` | 662 | Snake model, skin and view | Leave |
| `gameplay/hazards/wisps/wisps.ts` | 607 | One system | Leave |
| `gameplay/World.ts` | 602 | Coordinator | Healthy for its role |

**Classes**

| Class | Lines | Methods | Verdict |
|---|---|---|---|
| `ScarabSystem` | 1,046 | 54 | One job, many states. See S8 |
| `PathTool` | 675 | 30 | One job |
| `Dust` | 628 | 18 | Drawing plus sound |
| `WispView` | 590 | 13 | One job, dense |
| `AudioEngine` | 585 | 29 | Three related jobs |
| `World` | 544 | 37 | Coordinator; rules are delegated |
| `GameFlow` | 541 | 28 | One job |
| `WispSystem` | 519 | 30 | One job |
| `GameView` | 452 | 14 | Composition root. `bindEvents` is long but flat |

**Functions**

| Function | Lines | Verdict |
|---|---|---|
| `ScarabSystem.moveScarabs` (`scarabs.ts:531`) | 181 | **Too many states in one body** (S8) |
| `ScarabView.place` (`ScarabView.ts:294`) | 177 | Same shape, view side. Split with it |
| `BallPhysics.moveBall` (`BallPhysics.ts:208`) | 161 | Order-sensitive physics, well tested. **Leave** |
| `drawCycleTimeline` (`CycleTimeline.ts:44`) | 158 | Linear drawing code. Leave |
| `GameFlow.registerStates` (`GameFlow.ts:315`) | 154 | A table of states. Leave |
| `GameView.bindEvents` (`GameView.ts:290`) | 139 | Flat list of handlers. Leave |
| `scheduleAbyss` (`abyssTrack.ts:154`) | 137 | A score written as code. Leave |
| `applySurfaceFx` (`shaders.ts:158`) | 129 | Mostly GLSL. Leave |
| `ScarabSound` constructor (`ScarabSound.ts:13`) | 127 | Inline handlers; the pattern 005-S3 removed elsewhere. Extract when next touched |
| `AreaEditor` constructor (`AreaEditor.ts:133`) | 117 | Hides untested logic (Q9) |

---

### Findings: Structure

#### S1. A hazard is spread over nine shared files, some of them unchecked — Medium / M

**Open/closed and single responsibility.** `gameplay/hazards/hazards.ts` holds the registry, cue schema, icicle geometry and every kind's validation. Kinds are listed in `HazardKind` (`:18`), `WORLD_HAZARDS` (`:24`), `PLACELESS_HAZARDS` (`:27`), `CUEABLE_HAZARDS` (`:45`), `HAZARD_RESPONSES` (`:61`) and the `HazardDef` union.

The concrete costs:

- **Four copies of one rule.** "A world has one set of … settings" is pasted for wisps, wormholes, kraken and snakes in `validateHazards` (`hazards.ts:330–349`).
- **A registry that is then bypassed.** `AudioDirector.ts:162–169` builds each hazard's sound by hand, although `HAZARD_SOUNDS` already lists them. `GameView` does the same job with a loop over `HAZARD_VISUALS`.
- **A silent default.** `hazardOf` (`hazards.ts:35–39`) returns `'icicles'` for anything it does not recognise, so a new placed kind would be treated as icicles.
- **An editor gap the compiler cannot see.** `HAZARDS`, `RESPONSE_LABELS` and `SHORT_NAMES` (`CycleTimeline.ts:26`) are checked records. `TunedHazard` (`HazardChoice.ts:60`) is a hand-written union, so a forgotten hazard just has no settings dialog.
- **A comment that undersells it.** `HazardSystem`'s doc says a new enemy is "one more system there (plus its definition and validation here)".

**Fix.** Do the cheap parts, not a plugin framework:

```ts
// hazards.ts: the kinds that are only a settings entry
const SETTINGS_HAZARDS = {
  snakes: validateSnakeSettings,
  wisps: validateWispSettings,
  wormholes: validateWormholeSettings,
  kraken: validateKrakenSettings,
} as const;

if (isSettingsHazard(h.kind)) {
  if (value.slice(0, i).some((o) => o?.kind === h.kind))
    throw new Error(`Hazard ${i + 1}: a world has one set of ${h.kind} settings.`);
  return { kind: h.kind, ...SETTINGS_HAZARDS[h.kind](h, `Hazard ${i + 1}`) } as HazardDef;
}

// AudioDirector: every hazard sound takes (kit, events); wisps ignores the second
this.hazards = Object.fromEntries(
  Object.entries(HAZARD_SOUNDS).map(([kind, Sound]) => [kind, new Sound(kit, events)]),
) as typeof this.hazards;
```

Also move icicle geometry and validation into `icicles/icicleInfo.ts`, as the newer hazards already do with their own `*Info.ts`, and make `hazardOf` exhaustive.

**Not worth it:** generating `World`'s hazard fields from a registry. The typed fields (`world.kraken`) are used widely, and the system order is part of the simulation's determinism.

#### S2. Stardust and Undersea share about 45 lines of copied code — Medium / S

**DRY.** The largest clones in the project:

- Speck shader: `Stardust.ts:78` and `Undersea.ts:52` (18 matching lines)
- Placing specks on the paths: `Stardust.ts:336` and `Undersea.ts:268` (15 lines; `Snow.ts:237` shares 10 of them)
- Speck buffers: `Stardust.ts:205` and `Undersea.ts:164` (10 lines)
- The rise, hold and fall state: `Stardust.ts:414–422` and `Undersea.ts:357–365`

The last one carries the same bug in both (Q1). That is the real cost.

**Fix.** Extract two things into `gameplay/ambience/`: a `Swell` class (sketch in Q1) and a `DriftSpecks` helper that owns the geometry, `fill(paths)` and the shared GLSL.

**Leave alone:** Rain and Snow. They look alike, but their fall and landing behaviour differs enough that one abstraction would need many flags.

#### S3. `EntityViews.ts` is eight views in one file — Low / S

`Trail` (`:45`), `BallsView` (`:244`), `PaddleView` (`:546`), `DropsView` (`:695`), `LasersView` (`:778`), `ShieldView` (`:952`), `ShockwavePool` (`:1070`) and `ImpactFlashPool` (`:1135`).

They share almost nothing. The cost is coupling: Rain and Snow import this module for `PADDLE_HALF_D`, `KrakenVisual` for `heldRoll`, and `ScarabView` for `paddleRoll`. Most work on balls, paddle or effects lands in the same file.

**Fix.** A mechanical move with no logic change: `BallsView.ts` (with `Trail`), `PaddleView.ts`, `DropsView.ts`, `LasersView.ts`, `ShieldView.ts`, `fx/impactPools.ts` and `entities/paddlePose.ts` for the shared helpers.

#### S4. The music split is half done — Low / S

`desertTrack.ts`, `abyssTrack.ts` and `trackKit.ts` are separate. `Music.ts` still holds Space (`:30`), Forest (`:105`), Jungle (`:254`) and Crystal (`:380`) beside the sequencer class (`:634`).

**Fix.** Move the other four out the same way, leaving the sequencer and the `TRACKS` table. It is mechanical, and `tests/music.test.ts` covers it.

#### S5. The editor's `main.ts` is an 816-line script — Medium / M

**Single responsibility.** It handles the brick grid and palette, music preview and recording, background import, the world library, undo keys, dialogs, the design menu, layer wiring and start-up. State lives in more than 20 module-level variables. Panels are declared early as possibly undefined and assigned at the end (`:89–97`), which is why calls are written `areas?.refresh()`.

`EditorModel` already took the hard part out. What is left is separable.

**Fix, in this order:**

1. `MusicPreview.ts` from `:406–488`. It only needs the current track.
2. `backgroundImage.ts` from `:490–531`: a function from `File` to data URL.
3. `BrickGrid.ts`: cells, palette, painting and layout, with one `symbols` table in place of the parallel arrays at `:34–35`.

Leave the wiring in `main.ts`. Do not add a UI framework.

#### S6. The line budget guards only the app layer — Low / S

`tests/architecture.test.ts` caps files at 800 lines, but only under `app/`. The four largest modules are all in `gameplay/`, and `editor/` is not scanned.

**Fix.** Apply the same ratchet to `gameplay/`, listing today's five over-budget files at their current size. The mechanism (`OVER_BUDGET`) already exists and is empty.

#### S7. Small repeated helpers — Low / S

Overall duplication is low: 396 matched lines in clone pairs across about 25,900 code lines, roughly 1.5%. What is worth removing:

- **`lerp`/`clamp` re-declared** in `scarabs.ts:121`, `snakes.ts:51`, `icicles.ts:32–33` and `Fog.ts:788`. They exist in `engine/core/math.ts`.
- **GLSL `hash`/`noise`** pasted in `Stardust.ts:155`, `SeaBedRift.ts:10`, `WormholeView.ts:15` and `WispView.ts:97`. Export one `NOISE_GLSL` string.
- **The `cues` getter and setter** is the same block in `scarabs.ts`, `snakes.ts`, `wisps.ts`, `wormholes.ts` and `kraken.ts`. A small `CueSet` object held by each system would do; a base class would not be better.
- **Editor DOM lookups** (`el`, `button`, `input`) declared in eight files and `round` in five. Note `ScarabEditor` rounds to 3 decimals and the rest to 2.

#### S8. `moveScarabs` handles every scarab state in one 181-line body — Low / M

`scarabs.ts:531–711`. The class is long but cohesive, and it has the largest test file (904 lines). Splitting the class would spread shared state around for little gain.

**Fix, only when next working on scarabs:** one private method per state (`walk`, `cling`, `fall`…) dispatched by a `switch`, with matching pieces in `ScarabView.place`. Do not do it for its own sake.

#### SOLID in brief

| Principle | State |
|---|---|
| Single responsibility | Good in the simulation. Weak in `EntityViews.ts`, editor `main.ts` and `hazards.ts` |
| Open/closed | Very good for ambiences and power-ups. Mixed for hazards (S1) |
| Liskov | No violations found. Hazard and ambience implementations are interchangeable |
| Interface segregation | `HazardVisual` classes take the whole `World` though each reads one system and the paddle. Harmless today; not worth changing |
| Dependency inversion | Enforced by the layer test. `EditorModel` imports the type `HazardParts` from the UI panel `HazardChoice`: the wrong way round, though type-only. Move the type to the model |

---

### Findings: Performance

#### P1. Three hazard skins are painted on the main thread at every start — Medium / M

**Measured** (timing wrappers in a scratch build, three starts):

| Function | Time |
|---|---|
| `createShellTextures`, scarabs (`scarabModel.ts:223`) | 168–173 ms |
| `createTentacleSkin`, kraken (`tentacleSkin.ts:33`), **new** | 121–130 ms |
| `createSnakeSkin`, snakes (`SnakeView.ts:31`) | 55–64 ms |
| **Total** | **~345–367 ms** |

The first frame appears about 1.30 s after a warm start, so this is roughly a quarter of the wait. It is paid even in worlds that show none of these hazards, and it grows with each textured hazard.

**Fix.** Shader compilation depends on a texture being present, not on its pixels. So give the materials small placeholders and paint later:

```ts
// KrakenVisual: placeholders at build, real skin when a kraken world is chosen or the page is idle
this.skin = placeholderSkin();
prepare(): void { if (!this.painted) this.paint(); }
```

Call `prepare()` behind the level transition for that world, and from `requestIdleCallback` on the menu for the rest. Keep the texture format and presence identical so no shader variant changes; `tools/game-smoke.mjs` will catch it if one does. Alternatives are baking the skins to WebP at build time, or painting in a worker. Try the deferral first.

`KrakenVisual.paint` and `SnakesView.update` also repaint when a world has its own colours, costing the same 55–130 ms. I found no shipped kraken world with custom colours, so that is an editor and custom-world cost today.

#### P2. New pools bypass `uploadFirst`; the idle kraken uploads in every world — Low / S

**Measured** by hiding the kraken's bubble points, with no kraken in the world and nothing to draw:

| Level | Visible | Hidden |
|---|---|---|
| Outer Space L1 | 20.4 / 19.8 KB per frame | 5.7 / 5.1 |
| Volcanic Forge L1 | 20.4 / 19.1 KB per frame | 5.7 / 4.3 |

`BubbleSprites.commit` (`BubbleSprites.ts:154–157`) marks three 420-bubble buffers for upload even when the count is 0, and `KrakenVisual.update` (`:199`) calls it whether or not a kraken exists.

**Fix.**

```ts
commit(count: number): void {
  this.geometry.setDrawRange(0, count);
  for (const a of [this.position, this.shape, this.look]) uploadFirst(a, count);
}
```

The same helper suits `FishSchools.ts:351–354` (which also re-sends colours that only change when a fish arrives) and `WispView.ts:612–621` (Verdant Hollow uploads 45 KB a frame). None of this threatens the frame rate. It is cheap, and it is the regression of 004-P5.

#### P3. The kraken world allocates three times as much — Low / S

**Measured:** 5.8 MB/s baseline on L45 against 1.9 MB/s on Outer Space L1. One 8 s sample each, so treat them as indicative. Largest new sources:

| Source | KB/s | Cause |
|---|---|---|
| `FishSchools.steer` (`:369`) | 1,128 | Inner loop over neighbours, number boxing |
| `TentacleMesh.rings` (`:358`) | 568–1,152 | `[cos, sin]` arrays and `getComponent` per vertex (`:385–390`) |
| `FishSchools.place` (`:435`) | 403 | Per-fish matrices and colours |

I saw no frame-time effect: garbage collection was about 48 ms in a 20 s profile on L5, and L45's frame intervals were clean.

**Fix.** In `rings`, read `b` and `n` into six local numbers per ring and precompute the 21 sine and cosine pairs once. Set fish colours only on arrival. `WispView.writeRibbon` (`:767–773`) creates four array literals per ribbon point; write by index instead.

#### P4. Placing a wormhole's exit can use most of a simulation step — Low / S

**Measured** over 10 simulated minutes per level: `openExit` (`wormholes.ts:322`) p50 0.14–0.18 ms, p95 1.2–1.7 ms, max 3.1–6.4 ms. It explains the step maximum in Outer Space. The step budget is 8.3 ms, and it runs about 5 times a minute.

It makes up to 120 tries, each walking a path against all 156 bricks. This machine is fast enough; a slower CPU could drop a frame.

**Fix.** Work out `miss` before `clearDown` and skip any try that cannot beat the best so far. It needs only arithmetic, whereas `clearDown` is the expensive part. The random draws stay in the same order, so seeded runs are unchanged.

#### P5. Fog builds its noise volume when a fog level first starts — Low / S

**Measured once:** 82 ms (`Fog.ts:535`, `makeNoise` at `:768`), at the first Verdant Hollow level. It happens behind the level transition, so it is at worst one late frame there. Fold it into P1's idle preparation.

### Measurements

**In play** (autopilot, 20 s per level, 1584×805, integrated Radeon GPU, DPR 1, vsync). Milliseconds.

| Level | JS mean / p95 / max | GPU p50 / p95 / max | Interval p99 / max | Draws | Upload KB/frame |
|---|---|---|---|---|---|
| 1 Outer Space | 4.0 / 5.5 / 11.5 | 4.0 / 5.3 / 13.5 | 17.0 / 17.6 | 36 | 20 |
| 5 | 3.8 / 4.8 / 11.7 | 4.0 / 5.6 / 25.9 | 16.9 / 17.2 | 45 | 27 |
| 10 | 3.7 / 4.6 / 10.5 | 4.1 / 6.4 / 11.0 | 16.9 / 17.5 | 49 | 32 |
| 11 Verdant Hollow | 4.0 / 5.0 / 9.9 | 3.6 / 5.6 / 10.7 | 16.9 / 17.3 | 37 | 45 |
| 21 Pharoughs Tomb | 4.2 / 5.8 / 12.0 | 3.3 / 5.7 / 30.1 | 16.9 / 33.3 | 45 | 20 |
| 31 Frozen Sanctuary | 4.1 / 5.3 / 9.1 | 2.9 / 5.0 / 11.6 | 16.9 / 17.2 | 51 | 22 |
| 41 Sunken Citadel | 4.6 / 6.2 / 11.6 | 4.3 / 5.8 / 18.9 | 16.9 / 17.5 | 47 | 57 |
| 45 | 4.5 / 5.8 / 11.9 | 4.4 / 6.6 / 20.1 | 16.9 / 33.6 | 47 | 58 |
| 50 | 5.0 / 6.4 / 10.6 | 4.5 / 6.3 / 20.9 | 16.9 / 18.0 | 53 | 64 |
| 51 Volcanic Forge | 3.2 / 4.1 / 6.5 | 4.0 / 6.8 / 9.2 | 16.9 / 50.3 | 32 | 20 |
| 61 Jungle Ruins | 4.8 / 7.0 / 11.5 | 4.8 / 6.6 / 13.1 | 16.9 / 17.7 | 60 | 55 |

Links in play: 0 everywhere. Live programs: 75 (60 in 005). Compared with 005: GPU p50 was 2.6–5.0 ms, uploads 142–262 KB per frame.

**New effects on the GPU** (each switched off in turn, in 24-frame blocks, over 100 s; mean scene-pass difference). Differences under about 0.3 ms are within the noise.

| Effect | Cost |
|---|---|
| Aurora during the solar wind | ~0.45 ms |
| Kraken deep shadow, while stirring or attacking | ~0.45–0.65 ms |
| Water current, sun shafts, fish, tentacles | at or below the noise |

**Simulation step** (Node, autopilot, 12,000 steps after warm-up, 2 runs, µs). The budget is 8,333 µs.

| World | p50 | p95 | p99 | 005 p50 / p99 (L1) |
|---|---|---|---|---|
| Outer Space | 2.0–3.0 | 5.6–13.4 | 21–48 | 4.2 / 56.6 |
| Verdant Hollow | 2.9–4.1 | 5.4–18 | 8–42 | 7.0 / 68.8 |
| Pharoughs Tomb | 3.0–3.9 | 8–14 | 24–36 | 6.2 / 79.8 |
| Frozen Sanctuary | 1.9–2.3 | 3.3–6.4 | 7–18 | 4.7 / 40.9 |
| Sunken Citadel | 1.6–2.3 | 3.0–6.9 | 4.7–19.8 | 2.8 / 11.2 |
| Volcanic Forge | 1.4–1.6 | 2.3–3.0 | 3.2–5.1 | — |
| Jungle Ruins | 1.6–1.8 | 2.7–4.8 | 4.5–9.3 | — |

**Start-up** (4 runs): ready in ~2.1 s the first time, then 1.37–1.44 s. 81 links at boot (66 in 005). **World switching:** live textures, buffers and programs level off after the first loop, so nothing leaks.

### What is fast enough: leave it

- The simulation, apart from P4.
- The aurora and the deep shadow at today's sizes. They scale with pixels, and the governor covers slow GPUs.
- Hidden models' matrix updates: 512 scene nodes, about 50 visible. Skipping the hidden ones saves under 0.05 ms.
- Per-step closures in `kraken.ts` (`find`, `some`): too small to matter.

---

### Findings: Quality

#### Q1. The solar wind and undersea surge end before the cycle does after a lost life — Medium / S — **Confirmed bug**

`AmbienceClock.update` counts only while the ball is in play (`World.ts:367–368`). `Stardust.onFrame` (`Stardust.ts:418–419`) and `Undersea.onFrame` (`Undersea.ts:361–362`) count their hold on `simDt`, which keeps running while the ball sits on the paddle.

I reproduced it in Node with the real `World` and ambience classes, losing a life about 1.2 s into the action:

| World | Wait before launching | Effect gone | Exit pulse |
|---|---|---|---|
| Outer Space L1 | 5 s | 32.9 s | 33.9 s |
| Outer Space L1 | 25 s | 32.9 s | 53.9 s |
| Sunken Citadel L1 | 10 s | 24.1 s | 31.1 s |

**Why it matters.** The wind is the sign that wormholes may open, and the surge accompanies the kraken's attack. Players tend to die during that phase, so the hazard carries on in calm air. It also contradicts the stated design: `SOLAR_WIND`'s comment says the wind "holds until its exit". Fog and Rain already do this correctly, through `onExit`.

**Fix.** Hold until told otherwise, once for both (S2):

```ts
/** Rises, holds until released, dies away. */
export class Swell {
  private age = -1;
  private released = -1;
  constructor(private readonly rise: number, private readonly fall: number) {}
  start(): void { this.age = 0; this.released = -1; }
  /** The exit pulse. */
  release(): void { if (this.age >= 0 && this.released < 0) this.released = Math.max(this.age, this.rise); }
  advance(dt: number): number { /* rise, 1 until released, then fall; age = -1 at the end */ }
}
```

Call `release()` from `onExit` in both. Add a test that loses a life mid-action. The existing Stardust tests call `action(seconds)` without an exit, so they will need one.

#### Q2. `Campaign.withWorldPartsAt` drops lighting and accents, and nothing calls it — Low / S — **Confirmed bug, unreachable**

`campaign.ts:149–167` copies hazards, background, ambience and cues, but not `lighting` or `accents`, though its parameter type accepts them. I confirmed it on a world with accents: they were gone after an empty change. No code or test calls the method.

**Fix.** Delete it. While there, declare `WorldEntry` as extending `WorldExtras`, so the six optional fields are written once instead of twice.

#### Q3. A new power-up would silently get the heart icon — Low / S

`icons.ts:87–88` ends with `case PowerUpKind.Life: default:`. The doc in `powerUps.ts:25–27` promises the compiler will ask for the icon. The `default` stops it.

**Fix.** Remove `default:`. With a declared return type, a missing case is then a compile error.

#### Q4. Most hazards ignore a ball inside a wormhole — Low / S — **Hardening**

`Ball.away` marks a swallowed ball. Wisps (`wisps.ts:344`, `WispView.ts:858`), scarabs (`scarabs.ts:502`, `:886`) and icicles (`icicles.ts:176`) check only `active` and `stuck`. A world has one hazard, so today this needs `?debugWisps` in Outer Space.

**Fix.** Add `inPlay(ball)` beside the `Ball` type (`active && !stuck && !away`) and use it in all of them.

#### Q5. Multiball's flash can appear at the closed wormhole — Low / S — **Likely**

`BallPhysics.splitAll` launches an away ball's copies from the paddle, but emits `ballsSplit` at `sources[0].x/y` (`:100`), where the ball was swallowed. The shockwave (`GameView.ts:374`) and pan follow that. Found by reading, not reproduced.

**Fix.** Emit the first launch position, which the loop already works out.

#### Q6. An icicle drag survives a cancelled pointer — Low / S — **Likely**

`IcicleEditor.ts:131–133` listens for down, move and up, but not `pointercancel`. After a cancelled touch or pen drag, `slide` stays set and the icicle follows the next movement. `PathTool` and `LightingEditor` both handle it. Not reproduced.

**Fix.** On `pointercancel`, clear `slide`, revert the preview and refresh.

#### Q7. Naming and comments that have drifted — Low / S

The naming is good on the whole: plain words, consistent suffixes. The exceptions:

- **Two `backdropAccents`:** `content/backdropAccents.ts` (data) and `themes/scenery/BackdropAccents.ts` (drawing). Only the case differs.
- **Tuning lives in two places.** `ICICLE`, `SNAKE` and `SCARAB` are in `config.ts`; newer hazards use `*Info.ts`. Within those, `KRAKEN` is one object and wisps and wormholes use prefixed constants. Settle on the object form in `*Info.ts` as each is touched.
- **`WispDebugPanel.ts`** sits in `app/`, while the other debug tools are in `app/debug/`.
- **A class comment is attached to the wrong thing:** `ScarabSystem`'s doc is above `CLINGING_TINT` (`scarabs.ts:134–135`).
- **Two unwrapped edits:** `Ambience.ts:14` and `:21`, `wormholes.ts:271`, `stardustInfo.ts:10`. Prettier does not wrap comments.
- **The editor guide is out of date** (`editor/README.md:17`): it lists ambiences and hazards without stardust, undersea, wormholes or the kraken in places. It is also one paragraph of about 1,000 words. Break it up by panel.

#### Q8. Dead code — Low / S

| Item | Where |
|---|---|
| `withWorldPartsAt` | `campaign.ts:149` (Q2) |
| `World.brickAt` | `World.ts:282` |
| `lightColor` getter | `EntityViews.ts:650` |
| `SCARAB_SHAPE` toggles, always true | `scarabModel.ts:66`, `:131`, `:154` |
| `editable = true` constant and its false branches | `PathTool.ts:664` |
| `WORMHOLE_CHALLENGE.fling` of `[1, 1]` | `wormholeInfo.ts:113` (no effect) |
| Used only by tests | `saveWorld`, `roundedCorners`, `sweepCircleCircle`, `pointInPolygon`, `DEFAULT_LAUNCH_OPTIONS` |

About 60 more exports are used only in their own file, most of them types. They are harmless; not worth a clean-up pass.

#### Q9. Test upkeep, and one untested piece of editor logic — Low / S

- **Six test files each build a full `Paddle` by hand** (icicles, pointerDriver, scarabs, snakes, wisps, wormholes). The kraken's four new paddle fields had to be added to every one. Add `tests/support/paddle.ts` with `testPaddle(overrides)`.
- **The drain-edge renumbering** when points are added or removed (`AreaEditor.ts:156–180`) is subtle, sits inside a constructor and has no unit test. A mistake moves where the ball is lost. Extract two pure functions and test them.

Otherwise the tests are a strength: 646, fast, mostly about behaviour, with shared helpers for ambiences, audio and worlds.

#### Q10. Long positional parameter lists — Low / S

`ParticleSystem.emit` takes 13 parameters, `DebrisSystem.spawn` 10, `LightRays.add` 9. Call sites such as `debris.spawn(x, y, c, 5, 5, 0.45, 0.2, 0, 1, 0.7)` (`GameView.ts:371`) cannot be read without the signature.

**Fix.** Use an options object for `debris.spawn` and `LightRays.add`, which run per event. **Keep `particles.emit` positional**: it runs in tight loops. The same goes for the collision functions.

---

### Not worth changing

- Splitting `World`, `GameFlow`, `PathTool`, `WispView` or `BallPhysics.moveBall`. They are long but cohesive, and the physics order matters.
- Merging Rain and Snow, or building a hazard plugin system.
- Extracting a sample bank from `AudioEngine` now. Reconsider if another voice or loading policy is added.
- The mutual imports between `content/` and `gameplay/`. They are documented and tested as one tier.
- Numeric emblem codes in `shaders.ts`: local, and tied to GLSL.
- The lazy getters in `GameView`'s effects kit (`GameView.ts:151–163`). Odd, but explained and correct.

---

## 5. Prioritised roadmap

| # | Item | Findings | Effort | Why here |
|---|---|---|---|---|
| 1 | Hold the wind and surge until the exit pulse, through one shared `Swell` | Q1, S2 | S | The only bug players can notice, and it removes the copy that caused it twice |
| 2 | Use `uploadFirst` in `BubbleSprites`, then fish and wisps | P2 | S | Minutes of work; helps every world |
| 3 | Defer hazard skins and the fog noise | P1, P5 | M | Up to ~350 ms off every start, and stops the cost growing |
| 4 | Remove the `default` icon, the dead campaign method and other dead code | Q2, Q3, Q8 | S | Restores a compiler guarantee; low risk |
| 5 | Hazard registration: settings table, sound loop, exhaustive `hazardOf` | S1 | M | Do it before the next hazard |
| 6 | Reorder the checks in `openExit` | P4 | S | Removes the largest simulation spike |
| 7 | Split `EntityViews.ts`, finish the music split | S3, S4 | S | Mechanical and tested |
| 8 | Shared `testPaddle`, `inPlay`; test the drain renumbering | Q4, Q5, Q9 | S | Cheaper changes from here on |
| 9 | Take music preview, background import and brick grid out of the editor's `main.ts` | S5 | M | Do it with the next editor feature |
| 10 | Extend the line budget to `gameplay/`; share maths, GLSL noise and cue helpers | S6, S7 | S | Stops the slow drift back |

P3, S8, Q6, Q7 and Q10 are best done when those files are next open.

---

## 6. Tooling and results

**Environment:** Windows 11, Node 24.18, headless Chrome 159 with `--use-angle=d3d11`, integrated AMD Radeon GPU.

| Check | Result |
|---|---|
| `npx prettier --check .` | Pass |
| `npx oxlint --type-aware --deny-warnings` | Pass |
| `npx tsc --noEmit` | Pass |
| Vitest, all | **68 files, 646 tests passed**, 17.2 s (581 at the end of the 005 tracker) |
| `node --test tools/world-store.check.mjs deploy/worlds.check.mjs` | **13 passed** (run in a scratch export) |
| Production build | Pass. three 598.2 kB, authoredWorlds 419.3 (324.7 in 005), game 96.3 (89.4), editor 83.7 |
| `npm run smoke`, packaged app smoke test | **Not run** |

**Method**

- Vitest ran from a scratch config with its caches off. The build, the Node checks and the probes ran on a `git archive` export of HEAD in the scratch folder.
- Browser figures use the driver from review 005, updated, on an unminified build that exposes the game object. Each run used its own temporary profile.
- **Difference from 005:** the game now runs its own GPU timer, which clashes with mine. For GPU figures I hid the timer from the game, so its resolution governor used frame rate only.
- The in-play table is one run per level. Maxima are single frames and vary between runs.
- Skin timings: three starts. Uploads: two on/off pairs per level.
- The computer slept during one set of browser runs. I threw away the affected Sunken Citadel moments and CPU profile and ran them again.
- Moments: L5 and L45, three attempts each. A few start, countdown and payout windows, and one lost-combo window on L5, were missed because the event did not come in time.

**Not measured or verified**

- Uncapped frame rate, so there is no comparison with 005's 98–227 fps.
- Long sessions, other GPUs, high-DPI screens and real touch or pen input.
- Sound by ear. I reviewed the audio code only.
- Q5 and Q6, which come from reading.

**Temporary files:** all in `C:\Users\conor\AppData\Local\Temp\claude\s\903430050137\scratchpad\bob-006`. **Take care when deleting it:** `repo\node_modules` holds directory junctions into the project's real `node_modules`. Remove those links first with `cmd /c rmdir`, never with a recursive delete that follows links.

**Repository state at the end:** `git status --porcelain` empty, no stashes, still `main` at `3dafa3e`. All 397 tracked files match the checksums I took at the start, and `dist/` and `.tmp/` are unchanged. Every process I started has exited.
