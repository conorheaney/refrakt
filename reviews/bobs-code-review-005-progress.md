# Code Review #005: progress

How the findings of [`bobs-code-review-005.md`](bobs-code-review-005.md) have been handled since the review.
Keep this up to date as findings are worked on. The next review starts its "progress since the last review"
section from here.

**Last updated:** 2026-12-20 (P1, P2, P3, P5, S2, Q2, Q7)

File and line references in the review point at commit `e8041e4`. Where code has moved, the current location is
given below. The work is on the `review-005` branch, in the order of the review's roadmap.

---

## Status of every finding

| # | Finding | Status | Where |
|---|---|---|---|
| P1 | Lost-combo score shards repainted on the CPU every frame | **Done** | `df9638b`. `.combo-loss .loss-shard` has `will-change: transform` (`src/app/styles.css`), and two falling shards join `UI.prewarm`. Measured with Bob's driver (`moments`, vsync, L1 and L21): frames over 20 ms in the lost-combo window 2–14 → 0 in all 3 windows, p99 33–50 → 17.1–17.3 ms. Checked in a screenshot of the fall |
| P2 | Transparent double-sided materials draw twice and rebuild program parameters every frame | **Done** | `2c78619`. `forceSinglePass` on the additive double-sided materials: `LightRays`, `ShockwavePool` (`EntityViews.ts`), the paddle's power glows and rails (`PaddlePowers.ts`). The normal-blended ones (ball trail, scarab wing, wisp ribbons) keep two passes, where order matters. An empty `LightRays` pool is hidden. Bob's `progchange` probe (L1, 2 s): re-derivations by the three light-ray materials 240 each → 0 |
| P3 | Callouts and score flights force layout and restyle every frame | **Done** | `45d2589`, `85c5874`. `AnimationReplayer` (`src/app/replay.ts`, tested) restarts the banner, popups, score bump and score kick without the `offsetWidth` reflow; a flight measures the score once at lift-off; `drawCall` looks its parts up once per element (`callParts`); the callout's band, line and number have permanent layers (made at 1×, so the payout never rasterises small). Measured (`moments`, L1): combo start layout 29 → 12 ms/s, style 83 → 23 ms/s, recalcs 382 → 135/s; payout layout 30 → 21 ms/s, style 34 → 28 ms/s. Screenshots of the start and payout checked |
| P4 | `UI.prewarm` adds about 1 s to boot and misses a few pipelines | Open | |
| P5 | Infinite animations outlive what they decorate; HUD glint restyles every frame | **Done** | `df9638b`. The REFRAKT popup's sweep runs twice; `showScreen` stops the rewards glint on leaving; the Continue button's breathing pauses while its screen is hidden; the HUD glint pauses while the HUD is hidden. Bob's `linger` probe: animations running 4 s after the rewards screen 8 → 3 (the HUD glint, which is a design choice in play); on the menu the glint is paused |
| P6 | First use of a boot-compiled program queries it synchronously | Open | |
| S1 | `UI.ts` is a 1,376-line god object | Open | |
| S2 | Combo and loss moments choreographed across 10 files and 4 clocks | **Done** | `05d39dd`. `src/gameplay/moments.ts` holds every shared duration (`COMBO_START`, `COMBO_PAYOUT`, `COMBO_LOSS`, `REFRAKT_START`, `LIFE_LOST`) and says which clock runs each part; `COMBO_COUNT_UP`, `COMBO_SHATTER_AT`, `COMBO_DROP_TIME` and `COMBO_START_HOLD` left `config.ts`. `tests/moments.test.ts` pins how they relate and that the stylesheet reads `--score-hit`, `--life-drain` and `--combo-break` (set from the moments in `UI`). `FrameTime` (`src/engine/core/Time.ts`) names the frame's clocks (real, sim, fx, present); `GameView`, `LossFx` and `ComboFx` take it. The audio clock is documented as not pausing (the music plays on under the pause screen) |
| S3 | `AudioDirector` constructor is ~360 lines of inline handlers | Open | |
| S4 | Effects wiring inconsistent; `LightRays` duplicates texture and material | Open | |
| S5 | Easing helpers duplicated | Open | |
| Q1 | Comments that no longer match the code | Open | |
| Q2 | New best time compares raw time with a stored rounded time | **Done** | `41e2875`. `withTime` rounds (`roundTime`) before comparing; the level clear takes its new-best flag from whether `withTime` kept the time. `tests/records.test.ts` |
| Q3 | Perf readout blind to style, layout and raster cost | Open | |
| Q4 | Reflections lost after a WebGL context loss | Open | |
| Q5 | Ordering dependency between `comboEnded` and `lifeLost` | Open | |
| Q6 | UI detects a new game by the score going down | Open | |
| Q7 | Ball-escape warning ships in production | **Done** | `fac0fb7`. The warning is behind `import.meta.env.DEV` (`BallPhysics.ts`). The escape itself is 004-Q3 below |
| Q8 | The most re-tuned logic has no tests | Open | |
| 004-P3 | "High" (the default) renders at up to DPR 2 with MSAA ×4 | Open | |
| 004-P4 | Resolution governor reacts only to fps | Open | |
| 004-P5 | Unchanged GPU buffers re-uploaded whole every frame | Open | |
| 004-P6 | Boot fetches all seven worlds' backdrops before the first frame | Open | |
| 004-Q3 | Balls occasionally slip out through a side wall above the drain | Open | |
| — | Single 167 ms native stall seen once in Verdant Hollow L10 | Open | |
| 003-Q6 | Template-arena assumptions (carried over) | Deferred | As in the 003 tracker |

---

## Found along the way

(none yet)
