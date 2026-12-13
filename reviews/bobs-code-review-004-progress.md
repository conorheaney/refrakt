# Code Review #004: progress

How the findings of [`bobs-code-review-004.md`](bobs-code-review-004.md) have been handled since the review.
Keep this up to date as findings are worked on. The next review starts its "progress since the last review"
section from here.

**Last updated:** 2026-12-13 (P1, P2, Q1)

File and line references in the review point at commit `e0ce9e1`. Where code has moved, the current location is
given below.

---

## Status of every finding

| # | Finding | Status | Where |
|---|---|---|---|
| P1 | The prewarm compiles the wrong shader variants, so programs link during play | **Done** | `75df570`. `Renderer.compile` (`src/engine/render/Renderer.ts`) binds the scene's target (the composer's until P2) and calls `compileAsync`, so the prewarm builds the variants the scene pass uses (linear, not tone mapped) and the driver builds them off the main thread; `main.ts` waits for `Game.ready` (capped at 5 s) before starting. Not Bob's `prepare(world)` (S1): each lazily built hazard model keeps one hidden copy in the scene from the start instead, which the prewarm sees (snakes: `SnakesView.addMesh`; scarabs: one pooled `ScarabMesh`, the 1e-4 warm-up draw is gone; icicles: a keeper `IcicleMesh` that is never rebuilt, so a world change no longer frees the ice shaders). Also found: the late Sunken Citadel / Jungle Ruins program Bob could not trace was the Refrakt ball's material, swapped in during play; `BallsView` keeps a hidden ball in the fire and Refrakt materials. Guard: `tools/game-smoke.mjs` fails if any shader is linked after the game starts (checked: it fails with the old prewarm). Measured with Bob's driver (headless Chrome, Radeon 680M, 30 s autopilot per level, levels 1 and 10 of every world): shaders linked in play 4–8 per level → 0 in all 14; worst frame 1,627 ms (Tomb) → 35 ms; world switches 0–3 links (100–400 ms gaps) → 0, with frame work ≤ 32 ms; boot 84 programs → 68; live programs 78 → 61–62; first frame callback 225–237 ms → 67–73 ms; time to first frame unchanged (651–887 ms against 759–780) |
| P2 | Post chain: three MSAA resolves and an MSAA effect pass | **Done** | `4ec8946`. The `EffectComposer` is gone: `Renderer.render` (`src/engine/render/Renderer.ts`) draws the scene into one multisampled half-float target (colour resolved once, `resolveDepthBuffer = false`), makes its bloom from that (`Bloom.renderBloom`, `src/engine/render/Bloom.ts`: three's UnrealBloomPass up to, not including, its in-place blend), and draws one pass to the canvas (`SCREEN_FX_SHADER`, `src/engine/render/shaders.ts`) that adds frame and bloom, applies the vignette, colour split and spectrum, then three's ACES and sRGB chunks (as OutputPass did). The canvas has no depth buffer any more. Same picture: 30 frames drawn by both chains from a fixed clock and seed (Outer Space, Pharoughs Tomb, Jungle Ruins with a Refrakt burst; low, medium and high) differ by at most 2 levels in 255. Measured with Bob's per-pass GPU timer (headless Chrome, Radeon 680M, 1431×805, 8 s): high 7.89 → 3.97 ms (Tomb L1) and 9.36 → 4.18 ms (Jungle L1); low 5.17 → 3.27 ms; the one resolve 1.23 → 0.77 ms (no depth). DPR 2, 45 s: 46.5 → 59.1 fps, governor 100/85/70% → stays at 100%, readout GPU 18.3 ms (at 70%) → 8.4 ms (at 100%), interval p95 33.5 → 17.0 ms. Renderbuffers 6 → 3 (one multisampled target instead of two, no canvas depth) |
| P3 | "High" (the default) renders at up to DPR 2 with MSAA ×4 | Open | Less pressing since P2: at DPR 2 this GPU now holds 60 fps at full resolution (8.4 ms) |
| P4 | The resolution governor reacts only to fps | Open | |
| P5 | Unchanged GPU buffers re-uploaded whole every frame | Open | |
| P6 | Boot fetches all seven worlds' base64 backdrops before the first frame | Open | Seen while doing P1: the first menu switch to Verdant Hollow still leaves a ~317 ms gap between frames, with no shader built and ≤ 31 ms of frame work, most likely its backdrop decoding on first view |
| S1 | Hazard views build GPU resources lazily inside `update` | **Partly done** | Their shaders are built before play since P1 (hidden keeper models). Meshes themselves are still made lazily, which is cheap; a `prepare(world)` contract is no longer needed for P1 |
| S2 | `UI.ts` and `styles.css` absorbing every new screen | Open | |
| Q1 | Delayed "COMBO xN" callout not cancelled by pause, clear or quit | **Done** | The waiting callout and its hold run on the HUD's own clock (`UI.updateCombo`, `src/app/UI.ts`), not `setTimeout`: a pause freezes them and leaving the run (`setHudVisible(false)`) drops them. A level clear pays the running combo, which already replaced the waiting callout. Checked in a browser: paused for 2.5 s nothing appears and it shows after resuming; after quitting it never shows |
| Q2 | "New best time" compares raw time with a stored rounded time | Open | |
| Q3 | Balls occasionally slip out through a side wall above the drain | Open | |
| Q4 | Readout's CPU and GPU columns don't measure what their labels suggest | Open | |
| Q5 | `World`'s comment says no allocation per step | Open | |
| 003-Q6 | Template-arena assumptions (carried over) | Deferred | As in the 003 tracker |

---

## Found along the way

- **Reflections are lost after a WebGL context loss** (open; older than P2, the `EffectComposer` chain did the same).
  The game carries on after the context comes back, but the bricks lose their glints and the ball and paddle turn
  grey: the environment map (`src/themes/scenery/Environment.ts`) is drawn into a render target once at boot, and
  nothing draws it again. It needs rebuilding on `webglcontextrestored`.
