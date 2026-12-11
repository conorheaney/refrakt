# Code Review #004: progress

How the findings of [`bobs-code-review-004.md`](bobs-code-review-004.md) have been handled since the review.
Keep this up to date as findings are worked on. The next review starts its "progress since the last review"
section from here.

**Last updated:** 2026-12-11 (P1)

File and line references in the review point at commit `e0ce9e1`. Where code has moved, the current location is
given below.

---

## Status of every finding

| # | Finding | Status | Where |
|---|---|---|---|
| P1 | The prewarm compiles the wrong shader variants, so programs link during play | **Done** | `75df570`. `Renderer.compile` (`src/engine/render/Renderer.ts`) binds the composer's target and calls `compileAsync`, so the prewarm builds the variants the scene pass uses (linear, not tone mapped) and the driver builds them off the main thread; `main.ts` waits for `Game.ready` (capped at 5 s) before starting. Not Bob's `prepare(world)` (S1): each lazily built hazard model keeps one hidden copy in the scene from the start instead, which the prewarm sees (snakes: `SnakesView.addMesh`; scarabs: one pooled `ScarabMesh`, the 1e-4 warm-up draw is gone; icicles: a keeper `IcicleMesh` that is never rebuilt, so a world change no longer frees the ice shaders). Also found: the late Sunken Citadel / Jungle Ruins program Bob could not trace was the Refrakt ball's material, swapped in during play; `BallsView` keeps a hidden ball in the fire and Refrakt materials. Guard: `tools/game-smoke.mjs` fails if any shader is linked after the game starts (checked: it fails with the old prewarm). Measured with Bob's driver (headless Chrome, Radeon 680M, 30 s autopilot per level, levels 1 and 10 of every world): shaders linked in play 4–8 per level → 0 in all 14; worst frame 1,627 ms (Tomb) → 35 ms; world switches 0–3 links (100–400 ms gaps) → 0, with frame work ≤ 32 ms; boot 84 programs → 68; live programs 78 → 61–62; first frame callback 225–237 ms → 67–73 ms; time to first frame unchanged (651–887 ms against 759–780) |
| P2 | Post chain: three MSAA resolves and an MSAA effect pass | Open | |
| P3 | "High" (the default) renders at up to DPR 2 with MSAA ×4 | Open | |
| P4 | The resolution governor reacts only to fps | Open | |
| P5 | Unchanged GPU buffers re-uploaded whole every frame | Open | |
| P6 | Boot fetches all seven worlds' base64 backdrops before the first frame | Open | Seen while doing P1: the first menu switch to Verdant Hollow still leaves a ~317 ms gap between frames, with no shader built and ≤ 31 ms of frame work, most likely its backdrop decoding on first view |
| S1 | Hazard views build GPU resources lazily inside `update` | **Partly done** | Their shaders are built before play since P1 (hidden keeper models). Meshes themselves are still made lazily, which is cheap; a `prepare(world)` contract is no longer needed for P1 |
| S2 | `UI.ts` and `styles.css` absorbing every new screen | Open | |
| Q1 | Delayed "COMBO xN" callout not cancelled by pause, clear or quit | Open | |
| Q2 | "New best time" compares raw time with a stored rounded time | Open | |
| Q3 | Balls occasionally slip out through a side wall above the drain | Open | |
| Q4 | Readout's CPU and GPU columns don't measure what their labels suggest | Open | |
| Q5 | `World`'s comment says no allocation per step | Open | |
| 003-Q6 | Template-arena assumptions (carried over) | Deferred | As in the 003 tracker |
