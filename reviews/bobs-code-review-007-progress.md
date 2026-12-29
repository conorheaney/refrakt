# Code Review #007: progress

How the findings of [`bobs-code-review-007.md`](bobs-code-review-007.md) have been handled since the review.
Keep this up to date as findings are worked on. The next review starts its "progress since the last review"
section from here.

**Last updated:** 2026-12-29 (closed: P1, P3, P4, P7, P8 and P10 done; P2 put off; P5, P6 and P9 left as they are)

| # | Finding | Status | Where |
|---|---|---|---|
| P1 | The scene and bloom use 64-bit colour | **Done** | `HDR_FORMAT` (`src/engine/render/hdrFormat.ts`), used by the scene's target (`Renderer.attach`) and all 11 bloom targets (`Bloom`'s constructor). `tests/hdrFormat.test.ts` |
| P2 | The backdrop is painted twice | **Revisit later** | Saves about 0.3 ms of GPU time a render, not noticeable at 60 fps. Worth doing for weaker hardware (a Steam Deck, say) or if heavier effects are added |
| P3 | Looped sounds stall the main thread when first used | **Done** | The blend is stepped by rotation (`AudioEngine.crossfade`), and a clip already asked for as a loop is prepared as it loads (`AudioEngine.load`). `tests/audioEngine.test.ts` |
| P4 | Frames missed just after Play, and on some first effects | **Done**, without delaying the level | The warm-up now covers the power-up console and the combo pips filling (`src/app/hud/prewarm.ts`). The audio context is made while the game loads (`AudioEngine.prepare`), silent until the first press. `tests/audioEngine.test.ts` |
| P5 | 4× MSAA still costs 0.8 ms after P1 | **Closed, left as it is** | The smooth edges are worth more than the time: the game holds 60 fps with room to spare |
| P6 | The clearcoat layer costs 0.5 ms | **Closed, left as it is** | It gives the glass its look; as P5 |
| P7 | Bloom clears targets it is about to overwrite | **Done** | The 12 clears a frame are gone from `Bloom.renderBloom`. Frames with and without them are identical to the pixel (levels 15, 20, 50 and 60, as Refrakt starts). No speed is claimed: the review found it too small to measure |
| P8 | Matrices updated for hundreds of hidden objects | **Done**, more simply than advised | `StageScene` (`src/engine/render/StageScene.ts`) skips hidden objects put straight into the scene, whatever they are; nothing is taken out of it. `tests/stageScene.test.ts`. Measured below |
| P9 | The HUD's glass and glint | **Closed, left as it is** | At most about 0.2 ms of CPU time a frame, not noticeable at 60 fps |
| P10 | Small per-frame waste | **Done** | `Stardust` hides its meteors, and sends nothing, while none are crossing (`tests/stardust.test.ts`). `GpuTimer` uses its queries again: none made or deleted in 8 s of play, one of each a frame before |

---

## Measurements

**P1, speed.** Level 15 at 1920×1080, GPU kept busy, GPU ms per render, two runs of each build in turn (each the
median of three): **4.62 and 4.61 before, 2.84 and 2.79 after** (−39%).

**P1, picture.** One frozen frame a world, drawn in both formats. Largest difference in any colour value, out of 255,
and the share of values within 1:

| Level | World | Largest | Within 1 |
|---|---|---|---|
| 5 | Outer Space | 9 | 94.2% |
| 20 | Verdant Hollow | 6 | 86.3% |
| 30 | Pharaoh's Tomb | 5 | 97.3% |
| 40 | Frozen Sanctuary | 7 | 94.9% |
| 50 | Sunken Citadel | 9 | 87.7% |
| 60 | Volcanic Forge | 6 | 97.3% |
| 70 | Jungle Ruins | 7 | 95.4% |

A smooth patch of each frame, side by side with its contrast raised five times, showed no banding the old format did not
have. Electron: see below.

**P3.** Milliseconds to prepare each loop in the game, on levels 7, 20, 50 and 70 (before: one run; after: two):

| Loop | Before | After |
|---|---|---|
| `refraktHum` | 3.2-9.8, as Refrakt starts | 0.8-1.8, as the level starts |
| `solarWind` | 9.3 | 0.3-1.5 |
| `fogDrone` | 7.2 | 0.2-1.0 |
| `underseaBed` | 10.0 | 0.8-0.9 |
| `currentRush` | 6.5 | 0.2-0.7 |
| `rainHeavy` | 9.3 | 0.4-0.5 |
| `wormholeHum` | 6-8 (in the review) | 0.8-1.3, as the level starts |
| `wispWhispers` | not measured | 0.2-0.4, as the level starts |

The blend matches the old one to within 2^-23 of full scale, so the loops sound the same. `currentRush` is still prepared
when first heard.

**P4.** Frames lost in the first 1.5 s after a real mouse press on Play, 1920x1080. "First run" is a new browser profile
with nothing cached. Old and new builds alternated, one browser each; runs that overlapped another job are left out.

| | Before | After |
|---|---|---|
| First run, to the power-up picker | 7, 9, 8 | 0, 0 (and 0, 0, 0, 1 in an earlier set) |
| First run, autopilot (no picker) | 4, 4 | 0, 0 (and 0, 0, 1 in an earlier set) |

On a busier machine earlier the same day the old build lost 15-18 frames on a first run, with one freeze of up to 167 ms.
Later starts lost 0-5 frames then, but none or one when the machine was quiet, old build or new, so no gain is claimed
for them.

What the stalls were:

- **The picker:** its glass, faded and part way up, needs a GPU program of its own (75-120 ms). The review missed this, as
  its autopilot skips the picker.
- **The first score:** a combo pip filling (`gained`) animates a brightness filter (two programs, 20-100 ms).
- **The press on Play:** creating the audio context, 50-67 ms on a first run.

Tried and left out: letting the menu fade before the level starts. Alone it still lost 1-3 frames on a first run, and with
the audio made ready early there was nothing left for it to hide. A level opens just as it did.

Cost: the menu was ready 0.2-0.4 s later on a first run (4.0-4.2 to 4.4 s, two runs each) and no later after that (1.4 s).
Still built in play on a first run: the programs for combo pips draining, and sometimes for picking a card. They are built
off the main path; no frozen frame was traced to them, but frames were not counted at those moments. Electron: see below.

**In Electron (P1, P3 and P4 together).** Electron 45.5.0, the packaged app's shell with an inspectable build of the game,
at 1920x1080 in a window. Before is `0bc3dca`, after is `1dff32a`. Another program was using about 35% of the GPU, for both.

| | Before | After |
|---|---|---|
| First run, frames lost in 1.5 s after Play (3 runs each) | 18, 19, 19 (worst freeze 267 ms) | 2, 2, 3 (worst 50 ms) |
| Second run, the same (1 run each) | 7 | 0 |
| Level 15 at 60 fps, GPU ms a frame | 6.60 | 4.56 |
| Level 15, GPU kept busy, ms a render | 5.4-5.6 | 3.1-3.2 |

Neither lost a frame in 6 s of level 15. The audio context stays suspended, its clock at 0, until the first press, then runs.
The packaged app itself passes `npm run smoke` in `deploy/`. Not checked: real full screen (F11), and long sessions.

**P8.** Time to work out every object's place, ms a frame, in play at 60 fps, two runs of each build in turn, 8 s each:

| Level | Before | After |
|---|---|---|
| 3 | 0.49, 0.54 | 0.12, 0.11 |
| 15 | 0.47, 0.46 | 0.11, 0.12 |

The machine was busier than for the review (all JavaScript took about twice as long), so trust the ratio, not the times.
In 7 s of play on each of levels 15, 20, 30, 40, 45, 50, 60 and 70, with weather and Refrakt set off, every visible
object's place was compared each frame with one worked out separately: about 206,000 comparisons, none different.
