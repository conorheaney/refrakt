# Code Review #005: progress

How the findings of [`bobs-code-review-005.md`](bobs-code-review-005.md) have been handled since the review.
Keep this up to date as findings are worked on. The next review starts its "progress since the last review"
section from here.

**Last updated:** 2026-12-20 (every finding handled; 004 carry-overs done or closed)

File and line references in the review point at commit `e8041e4`. Where code has moved, the current location is
given below. The work is on the `review-005` branch, in the order of the review's roadmap.

---

## Status of every finding

| # | Finding | Status | Where |
|---|---|---|---|
| P1 | Lost-combo score shards repainted on the CPU every frame | **Done** | `df9638b`. `.combo-loss .loss-shard` has `will-change: transform` (`src/app/styles.css`), and two falling shards join `UI.prewarm`. Measured with Bob's driver (`moments`, vsync, L1 and L21): frames over 20 ms in the lost-combo window 2–14 → 0 in all 3 windows, p99 33–50 → 17.1–17.3 ms. Checked in a screenshot of the fall |
| P2 | Transparent double-sided materials draw twice and rebuild program parameters every frame | **Done** | `2c78619`. `forceSinglePass` on the additive double-sided materials: `LightRays`, `ShockwavePool` (`EntityViews.ts`), the paddle's power glows and rails (`PaddlePowers.ts`). The normal-blended ones (ball trail, scarab wing, wisp ribbons) keep two passes, where order matters. An empty `LightRays` pool is hidden. Bob's `progchange` probe (L1, 2 s): re-derivations by the three light-ray materials 240 each → 0 |
| P3 | Callouts and score flights force layout and restyle every frame | **Done** | `45d2589`, `85c5874`. `AnimationReplayer` (`src/app/replay.ts`, tested) restarts the banner, popups, score bump and score kick without the `offsetWidth` reflow; a flight measures the score once at lift-off; `drawCall` looks its parts up once per element (`callParts`); the callout's band, line and number have permanent layers (made at 1×, so the payout never rasterises small). Measured (`moments`, L1): combo start layout 29 → 12 ms/s, style 83 → 23 ms/s, recalcs 382 → 135/s; payout layout 30 → 21 ms/s, style 34 → 28 ms/s. Screenshots of the start and payout checked |
| P4 | `UI.prewarm` adds about 1 s to boot and misses a few pipelines | **Done** | `8b348d5`. The warm-up is `prewarmCallouts` (`src/app/hud/prewarm.ts`), cloned from the template, and starts at the top of `boot()` before the world fetch; `UI` inserts its template ahead of the layer. A lit, held slot and two falling shards (P1) are in it. `comboHeld`'s WAAPI filter animation is an opacity pulse on a pre-styled glow (`.combo-pips i.full.held::after`), restarted by the replayer, which can now rewind one named animation. Bob's `startup` driver: ready (warm) 1.86–1.95 → 1.37–1.46 s, cold 3.4 → 2.0 s, first WebGL frame 1.79–1.85 → 1.26–1.30 s. Trace (L1): 4 pipelines still built in play, all async and cheaper: combo start 2.3 + 10.8 ms → 0.8 + 0.2 and 0.4 + 0.3 ms, payout 4.4 + 29.9 → 1.9 + 15.4 ms, end of the shard fall 1.5 + 4.2 ms. Zoomed screenshots of the glow checked |
| P5 | Infinite animations outlive what they decorate; HUD glint restyles every frame | **Done** | `df9638b`. The REFRAKT popup's sweep runs twice; `showScreen` stops the rewards glint on leaving; the Continue button's breathing pauses while its screen is hidden; the HUD glint pauses while the HUD is hidden. Bob's `linger` probe: animations running 4 s after the rewards screen 8 → 3 (the HUD glint, which is a design choice in play); on the menu the glint is paused |
| P6 | First use of a boot-compiled program queries it synchronously | **Done** | `f91bac9`. `renderer.debug.checkShaderErrors = import.meta.env.DEV` (`Renderer.ts`). The optional 1×1 render at the end of the prewarm was not added: pools with nothing in them draw nothing, so it would not reach the programs that matter |
| S1 | `UI.ts` is a 1,376-line god object | **Done** | `216a337`. `UI.ts` 1,386 → 397 lines: the HUD and the screen router. Stage 1: `hud/comboCallCurve.ts` (`callPose`), `flightPose` and `FLIGHT_TRAIL` in `scoreFlights.ts`, `screens/rewardArt.ts` (outline, art, `rewardGlint` keyframes), `shardCuts` in `scoreShards.ts`, all tested. Stage 2: `hud/ComboCallouts.ts` (callout, countdown, flights, shards, held slots, the HUD clock). Stage 3: `screens/RewardsScreen.ts` (with `hide()`), `LoadoutPicker.ts`, `SettingsScreen.ts`; also `uiTemplate.ts`, `uiRefs.ts`, `format.ts`. Stage 4: `styles.css` split into `hud/hud.css`, `hud/callouts.css`, `screens/screens.css`, `screens/loadout.css`, `screens/rewards.css`; imported together in cascade order from `main.ts` rather than by each module, so the order cannot shift with the import graph. Only the menu's world-picker rules moved (ahead of the loadout's); the rest is identical. Stage 5: `architecture.test.ts` holds `src/app` files to 800 lines, allow-list `app/audio/Music.ts: 905`, which may only shrink. Screenshots of the start, payout, shard fall, rewards and loadout checked; smoke passes |
| S2 | Combo and loss moments choreographed across 10 files and 4 clocks | **Done** | `05d39dd`. Measured after it (`moments`, L1 and L21, 2 reps): no frame over 20 ms in any start, payout, lost-combo or loss window but one, a 351 ms frame at one of L21's two starts, which did not come back in 3 more (after S1). `src/gameplay/moments.ts` holds every shared duration (`COMBO_START`, `COMBO_PAYOUT`, `COMBO_LOSS`, `REFRAKT_START`, `LIFE_LOST`) and says which clock runs each part; `COMBO_COUNT_UP`, `COMBO_SHATTER_AT`, `COMBO_DROP_TIME` and `COMBO_START_HOLD` left `config.ts`. `tests/moments.test.ts` pins how they relate and that the stylesheet reads `--score-hit`, `--life-drain` and `--combo-break` (set from the moments in `UI`). `FrameTime` (`src/engine/core/Time.ts`) names the frame's clocks (real, sim, fx, present); `GameView`, `LossFx` and `ComboFx` take it. The audio clock is documented as not pausing (the music plays on under the pause screen) |
| S3 | `AudioDirector` constructor is ~360 lines of inline handlers | Done (`c62b4a8`) | Cues moved to `app/audio/cues/`; director 747 → 228 lines. Old and new directors recorded making the same 270 engine calls (307 with recordings unloaded) |
| S4 | Effects wiring inconsistent; `LightRays` duplicates texture and material | Done (`9d1b6a8`) | `FxKit.rays()`; one shared beam geometry, texture and material |
| S5 | Easing helpers duplicated | Done (`9a8e0b0`) | `smooth01`, `smoothstep`, `easeOutQuad` in `engine/core/math.ts` |
| Q1 | Comments that no longer match the code | **Done** | `216a337`. `REWARD_COLOURS` has one doc; the "Frame-time readout" and misplaced "DOM overlay" comments are gone (the class has its own); `World`'s class comment no longer claims no per-step allocation; the rewards glint uses `reducedMotion()` |
| Q2 | New best time compares raw time with a stored rounded time | **Done** | `41e2875`. `withTime` rounds (`roundTime`) before comparing; the level clear takes its new-best flag from whether `withTime` kept the time. `tests/records.test.ts` |
| Q3 | Perf readout blind to style, layout and raster cost | **Done** | `2114d0f`. The readout adds late frames a second (intervals over 1.5× the window's median) and the longest Long Animation Frame of the last 5 s with its style and layout share (Chromium only). Long Animation Frames start at 50 ms, so the 33–50 ms shard stutter shows only as late frames. `FrameMeter` tested; checked in a screenshot with a forced 150 ms frame ("late 2/s", "long 166 ms, 1 style") |
| Q4 | Reflections lost after a WebGL context loss | Done (`0e7f741`) | Checked with `WEBGL_lose_context`, with and without the rebake |
| Q5 | Ordering dependency between `comboEnded` and `lifeLost` | Done (`6e896c4`) | `lifeLost` carries `missedCombo` |
| Q6 | UI detects a new game by the score going down | Done (`7f31e4b`) | Explicit `resetRun()` |
| Q7 | Ball-escape warning ships in production | **Done** | `fac0fb7`. The warning is behind `import.meta.env.DEV` (`BallPhysics.ts`). The escape itself is 004-Q3 below |
| Q8 | The most re-tuned logic has no tests | **Done** | `216a337`, `ce3bfd5`. `tests/comboCallCurve.test.ts`, `tests/scoreShards.test.ts` (seeded cuts, tiling the whole box), `tests/rewardArt.test.ts`, flight path in `tests/scoreFlights.test.ts`; `lossDim` (`LossFx.ts`) in `tests/lossDim.test.ts`; the combo's sound cues pinned to `moments.ts` in `tests/audioDirector.test.ts` |
| 004-P3 | "High" (the default) renders at up to DPR 2 with MSAA ×4 | Done (`4fb652d`) | See below |
| 004-P4 | Resolution governor reacts only to fps | Done (`10fb249`) | See below |
| 004-P5 | Unchanged GPU buffers re-uploaded whole every frame | Done (`5090942`) | See below |
| 004-P6 | Boot fetches all seven worlds' backdrops before the first frame | Closed (measured) | See below |
| 004-Q3 | Balls occasionally slip out through a side wall above the drain | Done (`1814017`) | See below |
| — | Single 167 ms native stall seen once in Verdant Hollow L10 | Not reproduced | 7 more runs (6 × 12 s, 1 × 8 s) after all the fixes: worst frame 17–33 ms, none over 34 ms. The perf readout's long-frame column (Q3) names its cause if it returns |
| 003-Q6 | Template-arena assumptions (carried over) | Deferred | As in the 003 tracker |

---

## Found along the way

- **Lost combos of any size stay smooth with the shard layers (P1 re-check).** Forced losses of 1,250 and 12,500 points (six in a row): with `will-change`, 0–1 frames over 20 ms per loss (26–27 ms at worst); without it, 12–15 per loss at 33–67 ms.
- **A single 351 ms frame at an L21 combo start** (S2 measurement), not seen in 3 more runs. Watch with the new readout (Q3), alongside the 167 ms Verdant Hollow stall below.

## 004 carry-overs

- 004-P3, done (`4fb652d`): High stops at 1.5 pixels per CSS pixel. On an emulated 2x screen the GPU p50 dropped from 8.3 to 5.0 ms, and the edges stayed smooth.
- 004-P4, done (`10fb249`): the governor steps by GPU time (each window's lower quartile) and by the display's refresh (learnt, 50-60 Hz). CPU throttled 8x: held at 100% for 40 s in two runs, where a mean or median stepped it down. GPU-bound (3x with MSAA): 100 -> 85 -> 70%.
- 004-P5, done (`5090942`): `uploadFirst` uploads only the items drawn, and nothing when none are. On Outer Space L1 that was 227.8 KB a frame before and 5.8 KB after.
- 004-P6, measured and closed: in the shipped desktop app the worlds load from local disk. The fetch span is 24-29 ms, JSON parsing about 1 ms and the backdrop check 6-7 ms, about 35 ms of boot. Splitting the backdrops out would change the editor's portable world format and the app's profile sync for little gain. Reopen if the game is ever served over the web, where the 1.68 MB download would matter.
- 004-Q3, done (`1814017`): `tests/drainCorners.test.ts` makes 504 corner drops on Bob's two escape levels, with no escape. A 288,000-step multiball hunt on the same levels also found none, so the escape no longer reproduces.
- `npm run verify` (64 files, 581 tests, build) and `npm run smoke` (editor and game) pass on the finished branch.
