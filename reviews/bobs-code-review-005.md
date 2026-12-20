# Code Review #005: Refrakt

**Reviewer:** Bob (senior TypeScript / game engine) · **Date:** 2026-12-19 · **Commit reviewed:** `e8041e4` ("Preserve combo progress on brick damage and refine banner feedback")
**Focus:** performance and maintainability · **Line numbers:** from HEAD `e8041e4`

HEAD is one commit past the `52c91af` named in the brief. `e8041e4` contains the edits that were uncommitted when the brief was written (Game.ts, GameFlow.ts, UI.ts, styles.css, World.ts, WorldContext.ts, BrickField.ts, config.ts, events.ts, AudioDirector.ts and tests). I reviewed and measured that commit. Since review 004 (`e0ce9e1`) there are 11 commits: 43 files changed under `src`, `editor`, `tools` and `tests`, +2,595/−929 lines. The editor has not changed.

---

## 1. Executive summary

The renderer work from 004 has held up. I measured 14 levels at vsync:
- **0 shaders linked during play.** 66 programs are linked at boot and none on world switches.
- **GPU frame p50 is 2.6–5.0 ms**, down from 7.0–10.3 ms in 004.
- **Uncapped median frame rate is 98–227 fps**, up from 98–136.
- **The worst vsync frame is 17–50 ms in 12 of 14 levels**, down from 668 ms. The exception is one 167 ms stall (see §4, Frame pacing).

The WebGL frame is no longer what limits smoothness. The new risk is the DOM layer, which has grown with the combo and lost-ball presentation. At its peak it now costs more than the 3D frame.

**Top five things to do:**

1. **P1: Every lost combo stutters.** The shattered score's 20–36 text shards are repainted on the CPU every frame. In all 8 measured windows the shard fall had 2–14 frames over 20 ms (p99 33–50 ms). The GPU process main thread was 96% busy during the 0.55 s fall. **One CSS line (`will-change: transform`) brought this to 0 late frames in 4 of 5 windows.** The fifth was a run where unrelated parts also stuttered. Effort S.
2. **P5: Animations keep running when nothing shows them.** The REFRAKT popup's `spectrum-sweep` and the rewards panel's three infinite WAAPI glints plus `rw-breathe` never stop. In a 4-minute session the running-animation count went from 4 to 28 after the first rewards screen and stayed there. The always-on top-bar glint is the only reason the page restyles 60 times a second during play. Effort S.
3. **P2: Several materials are drawn twice and re-derive their program every frame.** They are transparent, double-sided and lack `forceSinglePass`. The three `LightRays` pools do this every frame even when empty. This one cause is about 40% of all JS allocation in play (about 1.3 MB/s out of 3.5 MB/s). Effort S.
4. **S2: The combo and loss "moments" are spread out.** Their choreography is in 10 files and 4 clocks, there is no single timeline, and CSS and TypeScript each hold copies of the same durations. Most of the last 6 commits were re-tuning these timings. This is the main maintainability risk. Effort M.
5. **S1: UI.ts keeps growing.** It is now 1,376 lines (+28% since 004 S2) and has about 12 responsibilities. It has no unit tests, and the logic most often re-tuned lives there. I give a staged split plan. Effort M, done in stages.

Also still open from 004: Q2 (new best time compared against a rounded time), the 004 P3–P6 performance items, and the environment map lost after a context loss.

### Done well

- **004 P1 and P2 were fixed properly, not patched over.** Hidden keeper meshes ensure the prewarm sees every variant. `tools/game-smoke.mjs` fails if a link happens in play. The post chain is now one MSAA resolve and one screen pass.
- **004 Q1 was fixed properly.** The callouts, flights and countdown run on the HUD's own clock, so pausing freezes them and quitting clears them.
- **`UI.prewarm` works.** Without it I measured **24 compositor pipelines built during play, a 387 ms freeze at the first combo start and a 100 ms hitch at the payout**. With it, 3–4 are built in play, all asynchronously. Its doc comment describes the problem accurately.
- **`LightRays` was a good extraction.** RefraktFx went from 391 to 229 lines.
- **Small pure modules are tested.** `scoreFlights.ts`, `rewards.ts` and the delayed hit-stop in `TimeFx` all have tests, and the new combo rules in `World` are covered by `scoring.test.ts`.
- **Nothing leaks.** Across world switches and a 4-minute session, live GL objects, DOM nodes and listeners are flat.
- **All checks pass:** Prettier, oxlint (type-aware, warnings denied), tsc, vitest (53 files, 501 tests) and the production build. There are no `any`, `@ts-ignore` or lint-disable comments in `src` or `editor/src`.

---

## 2. Progress since the last review

This is based on `reviews/bobs-code-review-004.md` and `bobs-code-review-004-progress.md`, checked against the code and re-measured.

| # | Finding (004) | Status | Evidence |
|---|---|---|---|
| P1 | Prewarm compiled the wrong shader variants, so programs linked in play | **Fixed** | `Renderer.compile` binds the scene target before `compileAsync`. Keepers are in `SnakesView.addMesh`, the `ScarabView` constructor, `IcicleView` and the `BallsView` fire and Refrakt materials. Measured: 0 links in play in all 14 levels (004 had 4–8 per level), 66 at boot, 0 across 3 world-switch loops. Guard: `tools/game-smoke.mjs:50-52`. |
| P2 | Post chain did three MSAA resolves plus an MSAA effect pass | **Fixed** | GPU p50 is 2.6–5.0 ms (004: 7.0–10.3). Per pass: scene 0.85–2.76, bloom 0.98–1.44, resolve 0.61–0.86, screen 0.44–0.53 ms. Renderbuffers 3, framebuffers 52. |
| P3 | Default "High" renders at up to DPR 2 with MSAA ×4 | Open | `Storage.ts:26` defaults to `quality: 'high'`, and `Renderer.ts:17` sets `high: { pixelRatio: 2, msaa: 4 }`. Less pressing since P2. |
| P4 | Resolution governor reacts only to fps | Open | `ResolutionGovernor.ts:18-19`: `SLOW_FPS = 45`, `FAST_FPS = 57`, no frame-time or GPU-time input. |
| P5 | Unchanged GPU buffers re-uploaded whole every frame | Open | `ParticleSystem.ts:225-230` still calls `addUpdateRange(0, count*itemSize)`, even when `count` is 0. `DebrisSystem.ts:153-154` uploads everything. Measured uploads are 142–262 KB/frame (004: 170–257). |
| P6 | Boot fetches and validates all seven worlds, backdrops included | Open | `main.ts` awaits `loadFileWorlds` (all world JSON, about 1.72 MB) before `new Game`. |
| S1 | Hazard views build GPU resources lazily | Partly fixed (as the tracker says) | Shaders are built at boot through the keepers; meshes are still made lazily, which is cheap. Nothing new is needed here. |
| S2 | UI.ts and styles.css absorbing every new screen | **Open and worse** | UI.ts 1,075 → 1,376 lines; styles.css 1,855 → 1,828. See S1 below. |
| Q1 | Delayed "COMBO xN" callout used a wall-clock timer | **Fixed** | `UI.updateCombo` and `advanceCall` run on the HUD clock, and `setHudVisible(false)` calls `clearCombo`. |
| Q2 | New best time compared against a time rounded to 0.1 s | Open | `GameFlow.ts:559` `time < before`; `records.ts:41` `Math.round(seconds * 10) / 10`. |
| Q3 | Balls slip out through a side wall | Open | `BallPhysics.ts:131-132` still has `console.warn(...)` in production. |
| Q4 | Readout's CPU and GPU columns don't measure what they say | Open, **now more important** (see Q3 below) | The shard stutter shows a JS max of 4 ms while frames take 33–50 ms. |
| Q5 | `World` comment says there is no allocation per step | Open | `World.ts:47-48` |
| 003-Q6 | Template-arena assumptions | Deferred | Unchanged: `AudioDirector.ts:43-44` `panOf` uses the template `FIELD.halfWidth`. |
| Found along the way | Environment map lost after a WebGL context loss | Open | `Game.ts:124` only re-runs `onResize`. `Environment.ts:79-81` builds the PMREM once. |

---

## 3. Architecture overview

**Layers.** These are enforced by `tests/architecture.test.ts`.
- `engine/`: renderer, post chain, audio engine, input, core.
- `gameplay/`: `World` simulation, config, balls, bricks, combo, hazards, entity views, ambience.
- `content/`, `themes/`: worlds, scenery.
- `app/`: `Game`, `GameFlow`, `GameView`, `UI`, `audio/AudioDirector`, rewards, score flights and shards.
- `editor/`.

**Per frame** (`Game.ts:185-208`):

```
rAF → Game.frame(now)
  music.update()
  flow.update(realDt)                                   GameFlow FSM
    TimeFx: hit-stop (now + delayed slot) / slow-mo → simDt
    FixedStepper: 0..12 × World.step(1/120)             deterministic sim
      EventBus.emit(...)  ──► GameFlow handlers  (timeFx.hitStop/slowMo, ui.comboStarted/…/lifeLost)
                          ──► AudioDirector      (cues scheduled on AudioContext time)
                          ──► BrickFx / hazard visuals / ComboFx / LossFx (fx pools)
    view.update(realDt, simDt, alpha, frozen ? realDt : simDt)   GameView: meshes, fx, LossFx dim
    ui.update(dt, world, best)                           HUD clock: callouts, countdown, flights, shards
  director.frame(world)
  renderer.setRefrakt / setColorSplit / setDim(view.lossDim)
  renderer.render(): scene → MSAA half-float target → resolve → bloom → SCREEN_FX pass → canvas
  perf?.frame()                                          debug readout
── then the browser: style → layout → paint (DOM HUD/callouts) → raster → compositor (Skia Graphite/Dawn) → present
```

**One combo, end to end.** `World` emits `comboStarted`. Then:
- **GameFlow:** `hitStop(COMBO_START_HOLD)` and `slowMo(0.45, 0.3)` (`GameFlow.ts:579-580`).
- **UI:** the callout on the HUD clock.
- **AudioDirector:** about 75 nodes scheduled on audio time.
- **ComboFx:** rays on the fx clock.
- **BallsView:** the ring closes over `COMBO_RING_CLOSE`.

The payout (`comboCompleted`) triggers a delayed hit-stop, the count-up, score flights (`PAYOUT_READ`, `FLIGHT_TIME`) and a CSS `hud-hit` on landing. On a loss, `comboEnded{lost}` stores `missedPoints`, then `lifeLost` triggers slow-mo, the shards (`COMBO_DROP_TIME`), the LossFx dim and the loss tune. The last bottom layer (DOM paint and compositor) is where the new costs are.

---

## 4. Findings

Severity is Critical, High, Medium or Low. Effort is S, M or L. Bugs are marked *Confirmed*, *Likely* or *Hardening*. Opinions are labelled.

### Findings: Performance

#### P1. Lost-combo score shards are repainted on the CPU every frame and stutter every time — Medium, effort S. *Confirmed.*

**Evidence.**
- `scoreShards.ts:7-49` makes `ceil(len × 1.35) × 4` absolutely positioned `<b class="cc-mult loss-shard">` elements. Each one holds the whole typeset number with its gradient `background-clip: text`, plus a polygon `clip-path`. That is 20 shards for "250", 28 for "1,250" and 36 for "12,500".
- `fallShards` (`scoreShards.ts:52-57`) writes `translate… rotate… rotateY(...)` to every shard every frame.
- `.loss-shard` (`styles.css:807-812`) has no `will-change`, so the shards are not promoted to compositor layers. Every frame each shard is re-rastered.

**Measurements** (vsync, 3.5 s window from `lifeLost` with a combo running; `moments-*.json`):

| Variant | Windows | Frames > 20 ms per window | p99 / max |
|---|---|---|---|
| HEAD | 8 (L1 ×5, L21 ×3) | 14, 7, 9, 7, 7, 6, 2, 5 | 33.4–50.1 / 50.1 ms |
| `+ .loss-shard { will-change: transform }` | 4 | 15*, 0, 0, 0 | 17.0 / 17.2 ms |
| `+` will-change on the shards and the callout parts | 5 | 0, 0, 0, 0, 0 | 17.0–17.3 / 17.4 ms |

\* That rep was noisy throughout: its payout window also had 20 late frames, with JS max 48 ms.

- **JS is not the cause.** JS max in the shard windows was 4–10 ms.
- **The trace shows where the time goes.** In the 0.55 s shard fall:
  - Renderer raster workers: 923 ms/s, 922 tasks.
  - GPU process main thread busy 957 ms/s, of which `RendererRasterWorker` is 607 ms/s.
  - Presents dropped to 41.8/s.
  - Compare the baseline: raster 2 ms/s, GPU main thread 382 ms/s.
- **A compositor pipeline is also compiled at the end of the fall.** `createGraphicsPipeline` runs for 1.47 ms synchronously on VizCompositorThread. `UI.prewarm` (`UI.ts:1045-1100`) warms `.combo-loss.show` but not a shard (clip-path plus a 3D transform).

**Why it matters.** Losing your last ball with a combo running is the game's biggest "oh no" moment. The camera dims and slows, the audio plays the loss tune, and the picture drops to 30–40 fps for half a second. It happens on every lost combo on a mid-range iGPU, and it will be worse on low-end laptops and at DPR 1.5–2.

**Fix.**

```css
/* styles.css, .combo-loss .loss-shard */
.combo-loss .loss-shard {
  position: absolute;
  inset: 0;
  filter: none;
  white-space: nowrap;
  will-change: transform; /* each shard rasters once, then only moves on the compositor */
}
```

Also:
- Add one shard to `UI.prewarm`, e.g. `scoreShards('1,250', 1).slice(0, 2)` appended under `loss` with a `rotateY` transform. Then its pipeline is built at boot.
- Optional: use 2D-only motion (drop `rotateY`, fake the tumble with `scaleX(cos θ)`), which keeps every shard on the same pipeline. Cap columns at about 8.
- If 36 layers become a memory concern at DPR 2, bake the number once into an offscreen canvas and draw the shards as `drawImage` clips. That is one layer.

#### P2. Transparent double-sided materials draw in two passes and rebuild their program parameters every frame — Low–Medium, effort S. *Confirmed.*

**Evidence.**
- three.js renders a material with `transparent: true` and `side: DoubleSide` (without `forceSinglePass`) as a back pass and then a front pass. Each pass sets `material.needsUpdate = true`, which forces `getProgram → getParameters → getProgramCacheKey` (`node_modules/three/src/renderers/WebGLRenderer.js`, `renderObject`).
- `LightRays.ts:93-101` is such a material, and three instances are always in the scene: `RefraktFx.ts:53`, `ComboFx.ts:36` and `LossFx.ts:35`. They are `frustumCulled = false` and stay in the scene with `count = 0` when idle (`LightRays.ts:107,145,193`).
- **Probe result** (`progwhy.json`, `progchange.json`, L1 play): the three LightRays materials (ids 155, 180, 181) re-derived program parameters 240 times in 2 s, twice per frame each. Their `material.version` had reached 524 a few seconds into play. A control instanced material with the same flags but single-sided stayed at version 0.
- **Allocation profile** (`alloc-L1.json`): `getParameters` 1.13 MB/s and `getProgramCacheKeyParameters` 0.19 MB/s, against 3.5 MB/s of JS allocation in total. That makes it the largest allocator in the game. The 0.29 MB/s `join` line is probably the cache key too (*Likely*).
- **CPU profile:** `getParameters` takes 108 ms of self time per 12 s at vsync (L20), about 0.15 ms per frame before the extra `setProgram` work.
- The same path is taken by every visible pooled shockwave (`EntityViews.ts:1072-1078`, up to 24 during a Refrakt cascade) and by the paddle power glows (`PaddlePowers.ts:128-136`). Both are additive with `depthWrite: false`, so the two passes produce the same pixels as one pass.
- *Likely:* the six empty instanced draws per frame (3 meshes × 2 passes, `instanceCount = 0`) still count as draw calls. That is about 6 of the 33 draws at L1.

**Why it matters.** The cost is small per frame but steady. It is the biggest single source of GC pressure, and it grows with the number of shockwaves exactly when Refrakt is busiest. The fix costs nothing.

**Fix.**

```ts
// LightRays.ts:93; EntityViews.ts:1072; PaddlePowers.ts:128 — additive, depthWrite:false: pass order is irrelevant
const mat = new THREE.MeshBasicMaterial({ /* …as now… */ side: THREE.DoubleSide, forceSinglePass: true });

// LightRays: don't submit an empty pool at all
this.mesh.visible = this.mesh.count > 0; // at the end of the per-frame flush and in clear()
```

Leave the normal-blended double-sided materials alone (the scarab wing at `scarabModel.ts:466`, and probably the ball trail at `EntityViews.ts:321-329`). For them the back-then-front ordering is the point. Check each one by eye.

#### P3. Callout and score flights force layout and restyle every frame — Low–Medium, effort S–M. *Confirmed* (cost); impact on slower CPUs *Likely*.

**Evidence.**
- **Per flight, per frame:** `updateCombo` calls `this.placeOf(this.ref('score'))` (`UI.ts:1185`) right after writing the previous flight's `style.transform`. That is two `getBoundingClientRect` calls on a dirty tree, so a forced synchronous layout.
- **At launch:** `launch` reads `getComputedStyle(from).fontSize` (`UI.ts:1211`).
- **Per frame:** `drawCall` (`UI.ts:997-1039`) runs three `querySelector` calls and builds new transform strings.
- **Restarts:** score bump, hit, popups and banner restart animations with `remove` / `void el.offsetWidth` / `add` (`UI.ts:1200, 1243, 1303` and others). Each is a forced reflow.

Measured (vsync, `moments-*.json`):

| Window | Layouts/s | Layout ms/s | Style recalcs/s | Style ms/s | Late frames |
|---|---|---|---|---|---|
| Baseline play | 4–5 | 2 | 60 | 8 | 0 |
| Combo start (2 s) | 34–147 | 17–80 | 250–720 | 55–204 | 0 |
| Payout (2.5 s) | 54–58 | 26–30 | 94–95 | 33–41 | 0 |

- **Payout trace:** 428 paints in 1.5 s and 420 ms/s of raster work. The big filtered `.cc-mult` (`styles.css:742-759`, gradient text with three drop-shadows) is re-rastered whenever its JS-driven `scale` changes, because it has no layer of its own.

**Why it matters.** This machine has headroom, so no frames were late. On a CPU 3–4× slower (a Chromebook or an older laptop), up to 80 ms/s of layout plus 200 ms/s of style recalculation during the combo start is 5–8 ms per frame. That lands exactly while the player reads the callout and finds the ball.

The CSS comment at `styles.css:645-648` ("moves by transform and opacity alone") is true. But "transform only" is only cheap when the element has its own compositor layer.

**Fix.**
- Cache the score's target point. Compute it in `launch` and in a `ResizeObserver` on the HUD, not per flight per frame:

```ts
private scoreAt: { x: number; y: number } | null = null; // invalidated by ResizeObserver(hud) and setHudVisible
private scoreTarget() { return (this.scoreAt ??= this.placeOf(this.ref('score'))); }
```

- Cache `band`, `line` and `mult` per callout element once, for example in a `WeakMap<HTMLElement, CallParts>`.
- Give `.combo-call .cc-band`, `.cc-line` and `.cc-mult` `will-change: transform` while a callout is live. Add a class in `comboStarted`/`comboCompleted` and remove it in `clearCombo`. The all-will-change variant kept 0 late frames in every window, start and payout included.
- Replace the `offsetWidth` restarts with `el.getAnimations().forEach(a => a.cancel()); el.animate(KEYFRAMES, OPTS)`, or with `animation-name` toggling across two keyframe names. Neither forces layout.

#### P4. `UI.prewarm` earns its keep but adds about 1 s to boot and misses a few pipelines — Low, effort S. *Confirmed.*

**Evidence** (`startup-*.json`, `trace-*-pipelines.txt`; time to "ready" measured from navigation start):

| Build | Ready, warm runs | Ready, first (cold) run | First WebGL frame | Pipelines built in play | Worst gap at first combo start |
|---|---|---|---|---|---|
| HEAD | 1.86–1.95 s | 3.39 s | 1.79–1.85 s | 3–4, all async | none attributable |
| `ui.prewarm()` removed | 0.82–0.83 s | 1.35 s | 0.67 s | **24** | **387 ms**; payout up to 100 ms |

- The extra second is not the fixed `PREWARM_TIME` timer (`UI.ts:389`, 1.2 s). In warm runs, ready lands about 10 ms after the last WebGL link, which is itself about 1.1 s later. The likely reason is that the prewarm layer's raster and Graphite pipeline compiles run on the same GPU process main thread as WebGL's command stream.
- **Not covered:**
  - the shards (P1);
  - the `comboHeld` pip animation (`UI.ts:926-938`). This is a WAAPI animation of `filter: brightness() drop-shadow()`, the kind of animated filter the comment at `styles.css:646-648` says to avoid;
  - mid-flight scaled flights.
- In the HEAD trace the in-play pipelines were built at the combo start (2.3 ms synchronous plus 10.8 ms async), at the payout (4.4 ms synchronous plus 29.9 ms async) and at the end of the shard fall.

**Why it matters.** Boot time is the first impression. A cold 3.4 s to the title is fine, but a second of it is avoidable contention.

**Fix.**
- Start the CSS warm-up before the 1.72 MB world fetch rather than alongside the WebGL compile. Make the warm-up independent of `campaign`, for example a static `UI.prewarmCallouts(root)` called at the top of `boot()`. Then the compositor work overlaps network and JSON parsing.
- Add a shard and a lit pip to the warm-up layer.
- Replace the `comboHeld` filter animation with an opacity pulse on a pre-styled glow pseudo-element.
- There is no cheap automated guard: Graphite pipelines are invisible to `game-smoke`. Keep the trace check as a manual checklist item before releases.

#### P5. Infinite animations outlive what they decorate, and the HUD glint restyles the page every frame — Low, effort S. *Confirmed.*

**Evidence** (`linger.json`, `session.json`, `hudcost-*.json`):
- **REFRAKT popup:** `.popups span.grand.show` runs `spectrum-sweep 0.8s linear infinite` (`styles.css:579` at HEAD). The popup fades out after 1.45 s, but 3 s later `spectrum-sweep on .grand` was still running. It keeps running until that pooled `<span>` is reused.
- **Rewards panel:** `startRewardGlint` (`UI.ts:435-468`) creates three WAAPI animations with `iterations: Infinity`. `stopRewardGlint` is called only from `showRewards` and `renderRewards`, never when the screen is left. `showScreen` (`UI.ts:782-785`) only toggles classes. Four seconds after moving to the loadout screen, `rw-breathe`, `rw-glint` and the two other WAAPI glints were still running. Hidden screens use `opacity` and `visibility` (`styles.css:860-883`), so their animations keep ticking.
- **4-minute session:** the running-animation count went from 4 to 28 after the first rewards screen and stayed there.
- **Top-bar glint** (`styles.css:123-155`): an `infinite` SVG `stroke-dashoffset` animation, which runs on the main thread. It is the reason for the steady 60 style recalcs per second in play. With the glint disabled, style-recalc time at L1 fell from about 13 to 1.4 ms/s (vsync) and from about 21 to 4 ms/s (uncapped).
- I could not measure any frame-rate effect from `backdrop-filter` (`styles.css:113, 901, 1456`) on this machine. Differences were within run-to-run noise.

**Why it matters.** Each case is cheap alone. Together they mean the page is never idle, which matters for laptop battery and for the low-end CPUs that P3 is about. They also accumulate state that nobody owns.

**Fix.**

```ts
showScreen(id: ScreenId | null): void {
  if (this.current === 'rewards' && id !== 'rewards') this.stopRewardGlint();
  this.current = id;
  this.screens.forEach((el, key) => el.classList.toggle('visible', key === id));
}
```

```css
.popups span.grand.show { animation: popup-grand 1.45s … forwards, spectrum-sweep 0.8s linear 2; } /* finite */
```

For the HUD glint (opinion): either accept the cost as a design choice and pause it while a combo or loss moment is on screen, or animate a masked gradient by `transform` so it runs on the compositor.

#### P6. Programs are compiled at boot but first used in play, and three.js then queries them synchronously — Low, effort S. *Hardening.*

**Evidence.**
- `compileAsync` compiles and links, but the first draw of each program still runs three.js's `onFirstUse` → `getProgramInfoLog` + `getUniforms`. These are synchronous GL queries. I instrumented them (`worlds-*-waits.json`).
- **At vsync:** waits in play were 4.7 ms (L10, 0.3 s in) and 6.7 ms (L1).
- **Uncapped, with a saturated GPU queue:** 75 ms at 0.3 s and **799 ms at 7.5 s into play** (Verdant Hollow L10). The second was for a program linked at boot (1.7 s) and first drawn 10 s later.
- These waits account for the uncapped interval maxima of 15–1,121 ms in `worlds-uncapped.json`.

**Why it matters.** At 60 Hz this is harmless. On 120/144 Hz displays, where the GPU queue runs fuller, it is a possible source of rare long hitches.

**Fix.** Set `renderer.debug.checkShaderErrors = import.meta.env.DEV` in `Renderer`. Optionally, end the prewarm with one `render` of the warm scene into a 1×1 target, so first use happens at boot.

#### Carried over from 004 (re-measured)

- **004 P3 (DPR 2 + MSAA ×4 default):** still open, and still the cheapest insurance for weak GPUs. Consider `high` = DPR ≤ 1.5 by default.
- **004 P4 (governor reacts to fps only):** still open.
- **004 P5 (whole-buffer uploads):** still open. 142–262 KB/frame. `LightRays` adds full instance-matrix uploads whenever it draws (`LightRays.ts:185-187`).
- **004 P6 (boot fetch):** still open. It interacts with P4 above.

### What is fast enough. Do not optimise these

| Area | Measured (005) | 004 | Verdict |
|---|---|---|---|
| `World.step` (Node, 12,000 steps after 1,500 warm-up, L1/L5/L10 of every world) | p50 2.5–7.0 µs, p95 3.3–26, p99 5.6–80; one cold max of 4.1 ms | p50 3–11, p95 6–34, p99 8–68 | Unchanged. Under 0.2 ms per frame |
| WebGL GPU per frame | p50 2.6–5.0 ms, p95 4.9–11.6 | 7.0–10.3 | Halved. Fine |
| Main-thread JS per frame | mean 1.8–6.0 ms; the same level read 1.8–5.1 ms across runs today | 1.5–3.4 | Noise is too high to call a regression. P2 is the only waste the CPU profile shows |
| JS allocation | 3.5–3.7 MB/s in baseline, combo and loss alike; `fallShards` 85 KB/s | 2.5–5.7 MB/s | Fine. P2 removes about 40% |
| Audio node churn | about 32–37 nodes/s baseline; a combo start schedules about 75 at once; 14,679 created in 4 min with no growth | n/a | Fine. Worth knowing if a cue is added per brick |
| Draws / programs | 33–63 draws; 60 live programs (004: 78–90) | | Fine |
| GL objects across world switches (3 loops) | tex 29–30, buf 146, fb 52, rb 3, prog 60, vao 50, shader 36; DOM 1,047–1,206; listeners 22 | tex 28, prog 86, rb 6 | No leak |
| 4-minute session | Heap 10.8 → 12.2 MB after the level change (about +0.45 MB/min, same as 004); DOM 1,227 → 1,357 after rewards, then flat; GL flat | same | No leak. Animations are the exception (P5) |

### Frame pacing

- **14-level vsync baseline** (12 s autopilot per level, per-pass GPU timers):
  - Interval p50 16.7 ms everywhere; p95 16.8–16.9; p99 16.9–17.2.
  - Max 17.1–17.6 ms in 9 levels, and 30–50 ms in Outer Space L10, Verdant Hollow L10, Pharoughs Tomb L10 and Sunken Citadel L10 (1–2 frames each).
- **Open observation:** in one of two Verdant Hollow L10 runs there was a single 167 ms frame. The CPU profile shows it as native `(program)` time: not JS, not a shader link and not a first-use wait. I could not attribute it in the time available. It needs a full trace on that level.

| Level | Interval p50/p95/p99/max | JS mean/p95/max | GPU p50 (004) | Draws | Upload KB/frame | Uncapped fps (004) | Live programs (004) |
|---|---|---|---|---|---|---|---|
| Outer Space L1 | 16.7/16.9/17.2/17.5 | 1.76/2.4/4.4 | 3.62 (8.3) | 33 | 262 | 217 (113) | 60 (81) |
| Outer Space L10 | 16.7/16.8/17.2/50.1 | 4.91/6.5/13.1 | 3.95 (8.7) | 45 | 147 | 159 (105) | 60 (78) |
| Verdant Hollow L1 | 16.7/16.8/16.9/17.1 | 4.14/5.5/13.3 | 3.51 (7.6) | 33 | 230 | 169 (105) | 60 (90) |
| Verdant Hollow L10 | 16.7/16.8/16.9/33.5 | 6.02/8.0/27.2 | 4.75 (8.4) | 61 | 200 | 98 (98) | 60 (89) |
| Pharoughs Tomb L1 | 16.7/16.9/17.0/17.5 | 5.27/7.8/18.2 | 3.59 (8.0) | 50 | 156 | 196 (132) | 60 (88) |
| Pharoughs Tomb L10 | 16.7/16.8/16.9/33.5 | 4.71/6.5/21.8 | 4.00 (8.4) | 55 | 154 | 227 (112) | 60 (85) |
| Frozen Sanctuary L1 | 16.7/16.9/17.1/17.3 | 4.80/6.1/9.4 | 2.60 (7.4) | 50 | 170 | 217 (136) | 60 (84) |
| Frozen Sanctuary L10 | 16.7/16.8/16.9/17.2 | 5.05/6.4/9.4 | 3.54 (9.1) | 59 | 142 | 164 (102) | 60 (85) |
| Sunken Citadel L1 | 16.7/16.8/16.9/17.5 | 4.31/5.3/9.2 | 2.78 (7.1) | 34 | 176 | 200 (106) | 60 (84) |
| Sunken Citadel L10 | 16.7/16.8/17.1/49.9 | 4.50/5.4/8.5 | 2.76 (7.0) | 38 | 208 | 172 (101) | 60 (82) |
| Volcanic Forge L1 | 16.7/16.9/17.2/17.4 | 3.88/5.6/8.7 | 3.11 (7.2) | 36 | 157 | 175 (131) | 60 (81) |
| Volcanic Forge L10 | 16.7/16.8/17.0/17.3 | 4.03/5.7/23.3 | 3.32 (8.8) | 45 | 173 | 185 (125) | 60 (78) |
| Jungle Ruins L1 | 16.7/16.8/16.9/17.4 | 5.54/7.5/16.0 | 4.50 (9.2) | 63 | 227 | 152 (113) | 60 (87) |
| Jungle Ruins L10 | 16.7/16.8/16.9/17.6 | 5.38/6.7/10.3 | 4.96 (10.3) | 57 | 182 | 122 (105) | 60 (82) |

Uncapped fps is 1000 / interval p50. Shaders linked in play: 0 in every level.

### Findings: Structure

#### S1. UI.ts is a 1,376-line god object, and the most-tuned code in the game lives in it untested — Medium, effort M (staged)

**Evidence.**
- UI.ts went from 1,075 to 1,376 lines since 004 S2.
- Its responsibilities:
  - HUD template and SVG;
  - menus and settings;
  - the loadout picker and its keyboard handling;
  - the rewards screen (SVG outline geometry, WAAPI glint, `ResizeObserver`);
  - banner and popup pool;
  - combo callouts (`drawCall`) and countdown;
  - loss shards;
  - score flights;
  - prewarm;
  - debug hooks.
- 78 `this.ref(...)` lookups.
- Its only test coverage is through fakes in `gameFlow.test.ts`.
- The last six commits re-tuned combo and loss presentation, and most of those edits landed here.

**Why it matters.**
- Each tweak to a callout curve means reading a file that also builds the settings screen.
- Nothing pins the curve, so a regression is only seen by playing.
- Merge conflicts concentrate here.

**Staged plan** (each stage shippable, no behaviour change):
1. **Pure maths out, with tests.**
   - Move `drawCall`'s curves (`UI.ts:997-1039`) to `app/hud/comboCallCurve.ts`: `(age, pay) => { opacity, bandScale, lineY, multScale }`.
   - Move the flight path (`UI.ts:1186-1194`) to `scoreFlights.ts`.
   - Move `HUD_GLINT` and the reward outline geometry to `app/screens/rewardArt.ts`.
   - Unit-test the curves: monotone open, ends at 0, `pay` holds for `PAYOUT_READ`.
2. **`app/hud/ComboCallouts.ts`.** It owns its refs and the callout, countdown, flights, shards, held pips and the HUD-clock `update(dt)`. `UI` delegates to it. This also fixes P3: cache refs and the score target here.
3. **`app/screens/RewardsScreen.ts`, `LoadoutPicker.ts`, `SettingsScreen.ts`.** Each has `show()`/`hide()`; `hide()` stops its animations, which fixes P5 structurally.
4. **Split the CSS to match** (`hud.css`, `callouts.css`, `rewards.css`, `menus.css`), each imported by its module.
5. **Guard:** extend `tests/architecture.test.ts` with a line budget for `src/app/*.ts` (say 800), starting with an allow-list that may only shrink.

#### S2. The combo and loss moments are choreographed across 10 files and 4 clocks with no single timeline — Medium, effort M

**Evidence.** One moment's numbers are scattered:

| Where | Timing it holds |
|---|---|
| `gameplay/config.ts:101-136` | `lossTime`, `COMBO_COUNT_UP`, `COMBO_SHATTER_AT`, `COMBO_DROP_TIME`, `COMBO_START_HOLD`. These are presentation timings in gameplay config; `World` uses none of them |
| `app/GameFlow.ts:99-107, 579-621` | `PAYOUT_IMPACT`, `LIFE_LOST_SLOW`, literal `slowMo(0.45, 0.3)` and `(0.45, 0.5)` |
| `app/UI.ts:388-411` | `PAYOUT_READ`, `CALL_IN`, `CALL_TIMES`, `PUNCH_TIME`, `SCORE_HIT_TIME` |
| `app/styles.css` | `hud-hit 0.55s` (duplicates `SCORE_HIT_TIME`), `combo-pip-drain 0.42s`, `popup-grand 1.45s` |
| `app/scoreFlights.ts` | `FLIGHT_TIME` |
| `app/audio/AudioDirector.ts:146-245` | `STAB_DELAY`, `COMBO_START_HOLD - (2 - i) * 0.07`, `land = t + COMBO_COUNT_UP`, `lossTime(0.57)` |
| `gameplay/combo/ComboFx.ts` | `COMBO_START_HOLD - 0.08` |
| `gameplay/balls/LossFx.ts:80-92` | `DIM_IN`, `RELIGHT`, `FORM_BALL`, literal `lossTime(1.4)`, inline smoothstep |
| `gameplay/entities/EntityViews.ts` | `COMBO_RING_FROM = 7`, `COMBO_RING_CLOSE = 0.45`. Must close before `COMBO_START_HOLD = 0.5`, but nothing links them |

These run on four clocks:
- the sim clock (TimeFx-scaled);
- the fx clock: `frozen ? realDt : simDt` in `GameFlow.ts:294`, then `fxDt > 0 ? realDt : 0` in `GameView.ts:441` and `if (fxDt > 0) this.dimAge += realDt` in `LossFx.ts:87`;
- the HUD clock (pause-aware);
- AudioContext time, which is not pause-aware. A pause during the 0.34 s count-up lets the audio land while the visuals wait.

**Why it matters.** The re-tuning commits show the cost. Changing "how long the payout reads" means editing three files and a stylesheet and hoping the relationships hold. Constraints like "the ring has closed before play resumes", "the game-over screen waits for the shards" (`GameFlow.ts:604`) and "the CSS pip drain matches `lossTime(0.42)`" are enforced only by memory.

**Fix.** Create one timeline module per moment in the lowest layer that needs it (`gameplay/moments.ts`), feed the CSS from it, and pin the relationships in tests.

```ts
// gameplay/moments.ts — every duration of the combo and loss moments, in seconds, and which clock runs it
export const COMBO_START = { hold: 0.5, ringClose: 0.45, slowMo: { scale: 0.45, seconds: 0.3 }, glintLead: 0.08 } as const;
export const COMBO_PAYOUT = { countUp: 0.34, impact: 0.07, read: 1.1, flight: 0.42, scoreHit: 0.55 } as const;
export const COMBO_LOSS = { shatterAt: lossTime(0.56), drop: lossTime(1.24), pipDrain: lossTime(0.42) } as const;

// app: one place that hands durations to CSS (extends what --life-drain / --combo-break already do, UI.ts:532-533)
export function applyMomentCss(root: HTMLElement): void {
  root.style.setProperty('--score-hit', `${COMBO_PAYOUT.scoreHit}s`);
  root.style.setProperty('--pip-drain', `${COMBO_LOSS.pipDrain}s`);
}
```

```ts
// tests/moments.test.ts
it('the ring has closed before play resumes', () => expect(COMBO_START.ringClose).toBeLessThanOrEqual(COMBO_START.hold));
it('the flight lands inside the read', () => expect(COMBO_PAYOUT.flight).toBeLessThan(COMBO_PAYOUT.read));
it('stylesheet durations come from moments', () => expect(css).not.toMatch(/hud-hit\s+0\.\d+s/));
```

Also name the clocks: give each update a typed `{ sim, fx, hud }` argument instead of re-deriving `fxDt > 0 ? realDt : 0` in each view. The audio clock should either pause or be documented as not pausing.

#### S3. AudioDirector's constructor is about 360 lines of inline handlers with literal sound design — Low–Medium, effort M

**Evidence.**
- 746 lines (004: 589).
- 26 `events.on(...)` handlers inline in the constructor (`AudioDirector.ts:120-483`), with frequencies, volumes, filter sweeps and delays as literals. `comboStarted` alone is 30 lines and about 75 nodes.
- The hazard sounds were already moved into a table (`HAZARD_SOUNDS`), which proves the pattern works.

**Why it matters.** Opinion: sound cues get tuned as often as visuals. A flat constructor makes it hard to find the payout and impossible to test "a combo start schedules about 75 nodes" without the whole director.

**Fix.** Move cues into modules of plain functions, `app/audio/cues/combo.ts`, `loss.ts`, `refrakt.ts`:

```ts
export function comboStartCue(a: CueKit, t: number, x: number): void { /* stab, thud, swells, glass */ }
```

Register them from a table. Test them with a recording fake `AudioEngine` (`tests/audioDirector.test.ts` already has the shape): assert the node counts and the payout landing at `COMBO_PAYOUT.countUp`.

#### S4. Effects wiring is inconsistent, and each LightRays instance duplicates its texture and material — Low, effort S

**Evidence.**
- Hazards and BrickFx receive an `FxKit` (`GameView.ts:148-160`). RefraktFx, ComboFx and LossFx take 5–6 positional pools (`GameView.ts:169-171`).
- Each `LightRays` builds its own identical beam `DataTexture` (`LightRays.ts:10-31`) and material (`LightRays.ts:93-101`): three copies.

**Fix.** Pass `FxKit`, extended with `rays`, to all three. Share one module-level beam texture. Opinion: a single shared `LightRays` pool with per-owner budgets would also make P2's `visible` toggle trivial.

#### S5. Easing helpers are duplicated — Low, effort S

**Evidence.**
- `smoothstep` is defined separately in `Ambience.ts:100`, `Fog.ts:836`, `BrickView.ts:36`, `scarabModel.ts:173`, `ScarabView.ts:68`, `snakes.ts:51`, `SnakeView.ts:19` and `wisps.ts:75`, and inlined in `LossFx.ts:91`, `IcicleView` and `BackdropAccents`.
- `easeOutCubic` exists in `math.ts` but is re-implemented in `rewards.ts:102`, `UI.ts:1009` and `LightRays.ts:162`.

**Fix.** Export `smoothstep`, `easeOutCubic` and `easeInQuad` from `engine/core/math.ts` and replace the copies. This is mechanical and covered by existing tests.

### Findings: Quality

#### Q1. Comments that no longer match the code — Low, effort S. *Confirmed.*

- **`UI.ts:270-271`:** two JSDoc blocks stacked on `REWARD_COLOURS`; the first is orphaned.
- **`UI.ts:1258-1261`:** "Frame-time readout…" sits above `get hud()`, which it does not describe. The readout moved to `app/debug/`.
- **`World.ts:47-48`:** "no allocation happens per step apart from event payloads". This is 004 Q5, still open.
- **`UI.ts:437`:** `startRewardGlint` calls `matchMedia(...)` directly instead of the shared `reducedMotion()` (`engine/reducedMotion.ts:10`), so it won't follow the test override.

#### Q2. New best time compares the raw time with a stored rounded time (004 Q2) — Low, effort S. *Confirmed.*

`GameFlow.ts:559` (`time < before`) against `records.ts:41` (`Math.round(seconds * 10) / 10`). For example, a clear in 42.04 s against a stored 42.0 s shows no "new best". A clear in 41.96 s stores 42.0 and still shows "new best". Compare `round1(time) < before`, using the same rounding function the records use.

#### Q3. The perf readout is blind to the cost that now matters — Low–Medium, effort S

During the shard stutter, the readout's "CPU" (rAF callback time) showed at most 4–10 ms while frames took 33–50 ms. All the cost is in style, layout, paint and raster (004 Q4, now more important).

Add two numbers:
- **late frames per second:** intervals over 1.5× the median;
- **Long Animation Frames:** `new PerformanceObserver(cb).observe({ type: 'long-animation-frame', buffered: true })`, reporting `styleAndLayoutStart`-based durations.

Then P1-type regressions show up while playing.

#### Q4. Reflections are lost after a WebGL context loss (004, found along the way) — Low, effort S. *Confirmed by code.*

`Game.ts:124` `onContextRestored = () => this.onResize()`; `Environment.ts:79-81` builds `pmrem.fromScene(...)` once. Rebuild the environment in `onContextRestored`.

#### Q5. Ordering dependency between `comboEnded` and `lifeLost` — Low, effort S. *Hardening.*

- `GameFlow.ts:535-608` keeps a closure variable `missedPoints`, set by `comboEnded` and read by `lifeLost`.
- This works because `ballLost(remaining = 0)` emits `comboEnded` (`World.ts:201-203`, `loseCombo`) inside the same step, before `loseLife` (`BallPhysics.ts:138`).
- Any future path that ends a combo without a life loss, or a life loss without a ball, leaves a stale value for the next `lifeLost`.

Carry the value in the event instead: emit `lifeLost: { lives, missedCombo }` from `World.loseLife`, which can read the pending combo before `resetCombo`.

#### Q6. UI detects a new game by the score going down — Low, effort S. *Hardening.*

`UI.ts:1291`: `if (world.score < this.lastScore) this.clearCombo(); // a new game`. Today `setHudVisible(false)` covers the real paths. But a new game started from a score of 0 never triggers it, and the intent is hidden. Add an explicit `ui.resetRun()` called from `GameFlow`'s new-game path.

#### Q7. The ball-escape warning still ships (004 Q3) — Low, effort S

`BallPhysics.ts:131-132` `console.warn(...)` in production builds. Guard it with `import.meta.env.DEV` or route it through the debug channel. The root cause (004 Q3) is still worth a test with a seeded escape case.

#### Q8. The most re-tuned logic has no tests — Medium, effort M

Untested:
- `UI.drawCall` curves, flight placement and shards (`scoreShards.ts` is pure and seedable apart from `createElement`);
- the `LossFx` dim curve (`LossFx.ts:78-93`);
- AudioDirector's combo and loss cues.

S1 stage 1 and S2 make all of these pure functions and give each a natural test. Opinion: a seed-fixed `scoreShards` test (piece count, polygons covering 100% of the width) and a `comboCallCurve` table test would have caught most of the recent tuning regressions before play-testing.

---

## 5. Prioritised roadmap

| # | Do | Findings | Effort | Why now |
|---|---|---|---|---|
| 1 | `will-change: transform` on `.loss-shard`, and a shard in the prewarm | P1, P4 | S | Visible stutter on every lost combo; one line, verified |
| 2 | Stop rewards and popup animations when hidden; finite `spectrum-sweep` | P5 | S | Unbounded running animations across a session |
| 3 | `forceSinglePass: true` on additive double-sided materials; hide empty `LightRays` | P2 | S | About 40% of JS allocation and 6 empty draws per frame, for free |
| 4 | Fix the best-time comparison | Q2 | S | Player-visible correctness bug, open since 004 |
| 5 | Cache the score target and callout parts; layer the callout while live; drop the `offsetWidth` restarts | P3 | S–M | Removes forced layout during the combo; insurance for slow CPUs |
| 6 | `gameplay/moments.ts` timeline, CSS from TS, invariant tests | S2, Q8 | M | Stops tuning from breaking relationships; makes the moments testable |
| 7 | UI.ts split stages 1–2 (pure curves + `ComboCallouts`) | S1, Q8, P3 | M | Biggest maintainability return; also the place to do item 5 |
| 8 | Readout: late frames and long-animation-frame breakdown | Q3 | S | Makes DOM and compositor regressions visible in play |
| 9 | Start the CSS prewarm before the world fetch; production `checkShaderErrors = false` | P4, P6 | S | About 1 s off boot; removes rare first-use stalls at high refresh rates |
| 10 | AudioDirector cue modules; carry the combo loss in `lifeLost`; explicit `resetRun()`; shared easing | S3, Q5, Q6, S5 | M | Cleanup that makes the next round of tuning cheap |

Also worth doing soon: 004 P3 (default DPR ≤ 1.5) and Q4 (rebuild the environment map on context restore), both effort S.

---

## 6. Tooling and results

**Environment.**
- Windows 11, Radeon 680M iGPU, Node 24.18.0.
- Headless Chrome 159.0.8154.112 with `--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist`. Renderer: "ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001681) Direct3D11 vs_5_0 ps_5_0, D3D11)". Timer query available.
- DPR 1, viewport 1584×805, stage 1431×805. The compositor is Skia Graphite on Dawn D3D11.
- Uncapped runs add `--disable-gpu-vsync --disable-frame-rate-limit`.
- CPU timing on this machine was noisy: JS mean for the same level varied 1.8–5.1 ms between runs. I report ranges and repeat counts and don't call small CPU differences.

**Static checks and tests.** The first run was on a clean tree at HEAD; timings for it were lost because `bc` is missing. The timed re-run at the end included the user's later uncommitted edits (see the working-tree note below).

| Command | Result | Time |
|---|---|---|
| `npx prettier --check .` | PASS ("All matched files use Prettier code style!") | 8.2 s |
| `npx oxlint --type-aware --deny-warnings` | PASS, 0 warnings | 2.1 s |
| `npx tsc --noEmit` | PASS | 2.9 s |
| `npx vitest run` | PASS: 53 files, 501 tests | 15.7 s (reported), 18.5 s wall |
| `npx vite build --outDir <scratch>/build --emptyOutDir` | PASS | 377 ms |

Build sizes: three 598.20 kB (148.57 kB gz), authoredWorlds 324.67 / 112.73, game 89.36 / 28.53, editor 82.41 / 27.00, game CSS 26.52 / 7.00.

Other builds, all with output in scratch:
- Unminified profiling build: `build-prof`, 349 ms.
- Probe builds: `build-probe` exposes `window.__game` via an in-memory transform of `Game.ts`; `build-probe-noui` also replaces `this.ui.prewarm()` with `Promise.resolve()`.
- `World.step` benchmark: a Vite SSR bundle of `bench/step.bench.ts`, run as `node bench/out/step.mjs 12000`.

**Browser runs** (driver `browser/driver.mjs`, page instrumentation `browser/instrument.js`):

| Command | Output | Key result |
|---|---|---|
| `worlds --levels=1,10,11,20,21,30,31,40,41,50,51,60,61,70 --secs=12 --pass` | `worlds-vsync.json`/`.log` | 14-level table in §4; 0 links in play |
| same, `--uncapped --secs=10` | `worlds-uncapped.json`/`.log` | 98–227 fps (p50); maxima from first-use waits (P6) |
| `worlds --levels=10,20,30 --uncapped --light` | `worlds-uncapped-light.json` | Same stalls without GL instrumentation |
| `worlds --levels=10,20 --uncapped` with first-use waits | `worlds-uncapped-waits.json` | 75 ms and 799 ms first-use waits in play |
| `worlds --levels=10,20,50,1 --secs=12 --waitMs=4` | `worlds-vsync-waits.json` | In-play waits 4.7 and 6.7 ms only; one 167 ms native stall at L20 |
| `cpu` (L10 uncapped, L20 vsync) | `cpu-L10-uncapped.json`/`.cpuprofile`, `cpu-L20-vsync.json`, `cpu-L20.cpuprofile` | `getParameters` via `setProgram`; `getProgramInfoLog` stall stacks |
| `startup --reps=3` (vsync, uncapped, `build-probe-noui`) | `startup-vsync.json`, `startup-uncapped.json`, `startup-noui.json` | Ready 1.86–1.95 s vs 0.82–0.83 s without UI prewarm |
| `moments --levels=1,21 --reps=3`; repeated at L1; `--cssFile=v-shard-wc.css` ×2; `--cssFile=v-all-wc.css` ×2 | `moments-default.json`, `moments-default-b.json`, `moments-shard-wc.json`, `moments-shard-wc-b.json`, `moments-all-wc.json`, `moments-all-wc-b.json`, earlier `try-moments.json` | P1 and P3 tables |
| `worlds --levels=1,21 --secs=10 --light` (± `--uncapped`) × CSS variants none / no-backdrop / no-glint / no-hud | `hudcost-*.json` | Glint drives the 60 recalcs/s; backdrop-filter not measurable |
| `trace --levels=1` (default, full; plus `build-probe-noui`; plus default `--slim`) | `trace-meta-L1.json`, `trace-meta-noui.json`, `trace-meta-L1b.json`, `trace-noui-pipelines.txt`, `trace-default-pipelines.txt` | 24 vs 3–4 in-play pipelines; 387 ms freeze without prewarm; shard raster load |
| `eval` with `linger.js`, `progchange.js`, `progwhy.js` | `linger.json`, `progchange.json`, `progwhy.json` | Lingering animations; LightRays re-derivation (version 524) |
| `switch --loops=3`, `alloc --levels=1`, `session --minutes=4` | `switch.json`, `alloc-L1.json`, `session.json` | No leaks; 3.5 MB/s allocation; animations 4 → 28 |
| `node bench/out/step.mjs 12000` | `bench/step-bench.txt` | `World.step` p50 2.5–7 µs |

**Trace files.**
- The first full default trace (about 530 MB) and the full no-prewarm trace were analysed with `analyze-trace.mjs`, `analyze2.mjs`, `analyze3.mjs` and `analyze4.mjs`, then deleted.
- One default re-trace failed to save ("RangeError: Invalid string length"). I fixed the driver to stream its output and added `--slim`, which keeps only pipeline, cache and swap events, and re-ran it.

**Temporary files.** Everything is under `C:\Users\conor\AppData\Local\Temp\claude\s\153569820119\scratchpad\bob-005\` (44 MB in total):
- `checks.log`, `status-start.txt` (empty: clean tree at start), `stash-start.txt`, `UI.head.ts` (HEAD copy for line checks).
- `vite.probe.config.mjs`, `vite.probe-noui.config.mjs`.
- `build\`, `build-prof\`, `build-probe\`, `build-probe-noui\`.
- `bench\`: `step.bench.ts`, `vite.bench.config.mjs`, `out\step.mjs`, `step-bench.txt`.
- `browser\`:
  - scripts: `driver.mjs`, `instrument.js`, `summ.mjs`, `analyze-trace.mjs`, `analyze2.mjs`, `analyze3.mjs`, `analyze4.mjs`, `linger.js`, `progchange.js`, `progwhy.js`, `queue1.sh`, `queue2.sh`, `queue3.sh` and their `.log` files;
  - CSS variants: `v-shard-wc.css`, `v-all-wc.css`, `v-no-backdrop.css`, `v-no-glint.css`, `v-no-hud.css`;
  - every `.json`/`.cpuprofile`/`.txt` output listed above.
- `profiles\` is empty; every throwaway browser profile was deleted.

**Cleanup and repository state.**
- Every Chrome and Node process I started was closed by its own process id. A final process scan found no `chrome.exe` or `node.exe` with `bob-005` in its command line. I did not touch any other process.
- `git status --porcelain` was **clean at the start**, and the stash list was empty at the start and the end.
- **At the end, five files show as modified:** `editor/src/style.css`, `src/app/UI.ts`, `src/app/styles.css`, `src/engine/render/shaders.ts`, `src/gameplay/bricks/BrickView.ts`. These are not mine. I made no writes inside the repository, and every build used a scratch `outDir`. The edits appeared at 23:50–23:52 while the review was running, and their content is unrelated work: the armoured-brick legend in UI.ts and styles.css, plus shader and BrickView edits.
- All measurements used builds made earlier from the clean HEAD, so they reflect `e8041e4`. The user's later edits shift `styles.css` line numbers after line 1213 by +5; every line number above is from HEAD.
- No commits, branches, stashes or pushes were made.
