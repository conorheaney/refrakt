# Code Review #007: progress

How the findings of [`bobs-code-review-007.md`](bobs-code-review-007.md) have been handled since the review.
Keep this up to date as findings are worked on. The next review starts its "progress since the last review"
section from here.

**Last updated:** 2026-12-29 (P1 done)

| # | Finding | Status | Where |
|---|---|---|---|
| P1 | The scene and bloom use 64-bit colour | **Done** | `HDR_FORMAT` (`src/engine/render/hdrFormat.ts`), used by the scene's target (`Renderer.attach`) and all 11 bloom targets (`Bloom`'s constructor). `tests/hdrFormat.test.ts` |
| P2 | The backdrop is painted twice | Open | |
| P3 | Looped sounds stall the main thread when first used | Open | |
| P4 | Frames missed just after Play, and on some first effects | Open | |
| P5 | 4× MSAA still costs 0.8 ms after P1 | Open, a choice about looks | |
| P6 | The clearcoat layer costs 0.5 ms | Open, a choice about looks | |
| P7 | Bloom clears targets it is about to overwrite | Open | |
| P8 | Matrices updated for hundreds of hidden objects | Open | |
| P9 | The HUD's glass and glint | Open | |
| P10 | Small per-frame waste | Open | |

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
have. Not checked in the packaged Electron app.
