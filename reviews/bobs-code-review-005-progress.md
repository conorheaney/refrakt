# Code Review #005: progress

How the findings of [`bobs-code-review-005.md`](bobs-code-review-005.md) have been handled since the review.
Keep this up to date as findings are worked on. The next review starts its "progress since the last review"
section from here.

**Last updated:** 2026-12-20 (none yet)

File and line references in the review point at commit `e8041e4`. Where code has moved, the current location is
given below. The work is on the `review-005` branch, in the order of the review's roadmap.

---

## Status of every finding

| # | Finding | Status | Where |
|---|---|---|---|
| P1 | Lost-combo score shards repainted on the CPU every frame | Open | |
| P2 | Transparent double-sided materials draw twice and rebuild program parameters every frame | Open | |
| P3 | Callouts and score flights force layout and restyle every frame | Open | |
| P4 | `UI.prewarm` adds about 1 s to boot and misses a few pipelines | Open | |
| P5 | Infinite animations outlive what they decorate; HUD glint restyles every frame | Open | |
| P6 | First use of a boot-compiled program queries it synchronously | Open | |
| S1 | `UI.ts` is a 1,376-line god object | Open | |
| S2 | Combo and loss moments choreographed across 10 files and 4 clocks | Open | |
| S3 | `AudioDirector` constructor is ~360 lines of inline handlers | Open | |
| S4 | Effects wiring inconsistent; `LightRays` duplicates texture and material | Open | |
| S5 | Easing helpers duplicated | Open | |
| Q1 | Comments that no longer match the code | Open | |
| Q2 | New best time compares raw time with a stored rounded time | Open | |
| Q3 | Perf readout blind to style, layout and raster cost | Open | |
| Q4 | Reflections lost after a WebGL context loss | Open | |
| Q5 | Ordering dependency between `comboEnded` and `lifeLost` | Open | |
| Q6 | UI detects a new game by the score going down | Open | |
| Q7 | Ball-escape warning ships in production | Open | |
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
