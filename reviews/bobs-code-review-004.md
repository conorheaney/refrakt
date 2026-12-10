# Refrakt — Code Review #004

**Reviewer:** Bob (senior TypeScript / AAA game developer)
**Date:** 2026-12-10
**Focus:** Performance, measured on real hardware; structure and quality also covered.
**Scope:** Full read-only review of the repository at commit `e0ce9e1` on `main` ("Scoring: timed combos, a rewards scoreboard, and world difficulty tiers"). That is 28 commits after review 003 (`a94b3f4`): 120 files changed, +7,464/−1,341 lines in `src`, `editor`, `tools` and `tests`.

I changed no project files. `git status` was clean at the end, and `HEAD` is still `e0ce9e1`. Paths are relative to the repository root, and line numbers refer to `e0ce9e1`.

**Severity:** Critical / High / Medium / Low. **Effort:** S (small) / M (medium) / L (large).

---

## Contents

1. [Executive summary](#executive-summary)
2. [Progress since the last review](#progress-since-the-last-review)
3. [Architecture overview](#architecture-overview)
4. [Findings: Performance](#findings-performance)
5. [Findings: Structure](#findings-structure)
6. [Findings: Quality](#findings-quality)
7. [Prioritised roadmap](#prioritised-roadmap)
8. [Tooling and results](#tooling-and-results)

## Executive summary

Refrakt is in good shape. All seven 003 findings marked "Done" in the tracker hold up when checked against the code, and one finding is still deferred. Every check passes: prettier, type-aware oxlint, tsc, and 465 of 465 Vitest tests. The simulation is fast and allocates little. Frame pacing at 60 Hz is very steady: in all 14 levels I measured, the p95 frame interval is 16.8 ms and p99 is ≤ 17.3 ms.

This review focuses on performance. Two problems account for nearly all of the real cost:

1. **Shader programs compile during play and freeze the game for 190–675 ms (up to 1.17 s uncapped)** (P1, Confirmed). `GameView.prewarm` compiles every material for drawing straight to the canvas, with tone mapping and sRGB output. The game actually draws the scene into the composer's half-float render target, which uses different program variants. So the boot spends about half its shader work (41 of 84 programs) on variants that are never used. The first frame then links the real ones (185 ms), and anything first drawn mid-level links when it first appears. That includes wisps, lasers, the new combo ring, scarab and snake materials, and icicles again on every revisit. Every frame over 34 ms in my 14-level run was one of these. The fix is a few lines.
2. **The post-processing chain spends 53% of the GPU frame on MSAA plumbing** (P2). Each frame does three full-resolution multisample resolves, plus a separate full-screen pass that writes into a second MSAA target. Timer queries per pass put this at 4.7 of 8.9 ms on a Radeon 680M at DPR 1. That limits 120/144 Hz displays, and at DPR 2 it makes the resolution governor drop to 70%. The two composer targets also hold about 120 bytes per pixel: 138 MB at the test size, and about 550 MB at DPR 2.

Everything else is small. Per-frame buffer re-uploads run at about 200 KB/frame for about 0.1 ms of CPU. Boot loads all seven worlds' base64 backdrops (1.68 MB) before the first frame. A few UI timing details are off.

Things I measured and recommend **not** optimising: `World.step` (p99 ≤ 0.12 ms), collisions, ambiences (microseconds), scene draw count and triangle count, lights, JS allocation and GC, and level loading.

**Done well**

- The 003 fixes are real and well made. The collision grid is in place, the light rig keeps the program keys stable, hazard cues are looked up without allocating, and the GPU timer survives context loss.
- Over 5 loops of 7 world switches the session returned to baseline: live GL objects stayed exactly the same (tex 28, buf 134, fb 54, rb 6, prog 86, vao 48), DOM nodes stayed at 1,070 and JS listeners at 23. Decoded audio is released per world by design (`AudioEngine.retain`). I found no leaks.
- The fixed 120 Hz step, the 0.1 s clamp and backlog dropping mean that a 650 ms hitch costs sim time instead of causing a catch-up spiral. A hidden tab pauses the game and suspends audio (`src/app/Game.ts:109-113`).
- The resolution governor does its job when the GPU is the bottleneck. At DPR 2 it went 100% → 85% → 70% within 60 s. Under a 6× CPU throttle (52.8 fps) it correctly held at 100%.
- The new scoring code (combo, tally, rewards) is pure and tested. The scene stays cheap: 32–69 draws, 4.7k–57k triangles, and 1.3–2.3 ms of GPU for the scene pass.

## Progress since the last review

| #   | Finding (003)                                 | Status                              | Evidence                                                                                                                                                                                         |
| --- | --------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S1  | Hazard sound and paddle tint lived in app code | Fixed                               | `src/gameplay/hazards/hazardSounds.ts` (`HAZARD_SOUNDS`), used at `src/app/audio/AudioDirector.ts:7,79-84`; tint via `HazardSystem.paddleTint`, `src/gameplay/entities/EntityViews.ts:494-496,633` |
| S2  | One settings schema for hazards and ambiences | Fixed                               | `src/engine/core/settings.ts:1-8` (table of fields, one validator, one editor form)                                                                                                             |
| P1  | Ambience lights changed program keys          | Fixed                               | Fixed `LightRig` (`src/engine/render/LightRig.ts:28-31`), budget in `src/gameplay/lighting.ts:49-51`. Program counts stayed between 78 and 90 across all worlds                                  |
| P2  | Ball-area walls scanned linearly              | Fixed                               | 1×1 grid in `src/gameplay/arena/boundary.ts:30,66,146`; `World.step` p99 ≤ 115 µs with up to 11 balls (Findings: Performance)                                                                                |
| P3  | Hazard cue lookups allocated                  | Fixed                               | `src/gameplay/hazards/scarabs/scarabs.ts:145,396-397`, `src/gameplay/hazards/wisps/wisps.ts:105`                                                                                                 |
| P4  | Readout CPU time started at `now`             | Fixed                               | `src/app/Game.ts:170-171,183`                                                                                                                                                                    |
| Q1  | Ambience did not restart calm per level       | Fixed                               | `src/app/GameView.ts:227` (`next.restart(settings)`)                                                                                                                                             |
| Q2  | Lint differed with or without `deploy/`       | Fixed                               | `npm run lint` is clean (Tooling and results)                                                                                                                                                              |
| Q3  | Desktop build kept stale shipped worlds       | Fixed                               | `deploy/worlds.mjs:32-42` (`seedWorlds`, fingerprint record written last)                                                                                                                        |
| Q4  | World validation kept unknown fields          | Fixed                               | `src/content/authoredWorlds.ts:171-189` (`inOrder`)                                                                                                                                              |
| Q5  | GPU timer lost on context restore             | Fixed                               | `src/engine/render/Renderer.ts:87-92` recreates it, and `:152-163` closes the query in `finally`                                                                                                 |
| Q6  | Template-arena assumptions                    | Still open (deferred, partly better) | Snake bites now push toward x = 0, clamped (`src/gameplay/hazards/snakes/snakes.ts:234`). Stereo pan still uses the template's `FIELD.halfWidth` (`src/app/audio/AudioDirector.ts:30-31`)      |
| Q7  | Readout layout                                | Fixed                               | One row: fps, worst, CPU, GPU, scale (`src/app/debug/PerfReadout.ts`)                                                                                                                            |
| Q8  | Bundle, verify and smoke tooling              | Fixed                               | three.js in its own chunk, 650 kB warning (`vite.config.ts:17,21`); `verify:desktop` and `smoke:game` scripts; `tools/game-smoke.mjs`                                                            |

## Architecture overview

The layers are unchanged and enforced by the architecture test: `engine/` (core, render, audio, input) → `content/` and `gameplay/` → `themes/` → `app/`. `World` owns the simulation (pooled balls, bricks, lasers, drops, hazards, ambiences) and talks out through a typed, copy-on-write `EventBus`. `GameView`, `AudioDirector` and `UI` are listeners and never write simulation state. The editor reuses the gameplay and engine layers.

One display frame (`src/app/Game.ts:168-188`):

1. `requestAnimationFrame` → `Game.frame`. `realDt = min(0.1, interval)`.
2. `music.update()` schedules sequencer steps.
3. `flow.update(realDt)` (`src/app/GameFlow.ts`) runs a state machine: menu, loadout, playing, paused, transition, rewards, gameover, victory. While playing, `simulate()` does this:
   - It calls `paddle.frame`, then `FixedStepper.advance` (1/120 s steps, at most 12, extra backlog dropped).
   - Each step runs `World.step`: time, combo clock, effects, paddle, respawn and launch, bricks, `BallPhysics` (swept circles against the boundary grid, bricks and paddle), lasers, drops, ambience, hazards, then the clear check. Events fire synchronously as they happen.
   - It then calls `view.update(realDt, simDt, alpha)`. That interpolates by `alpha` and writes instance matrices, colours, particles, trails and hazard geometry into GPU buffers. HUD text goes through `UI.update`.
4. `director.frame(world)` handles the hazard sound loops.
5. `renderer.setRefrakt(...)`, then `renderer.render(realDt)`. The composer runs: RenderPass into an MSAA half-float target → UnrealBloomPass (5 mips) → ShaderPass `SCREEN_FX` → OutputPass (ACES tone mapping and sRGB) to the canvas. After that, `ResolutionGovernor.frame` runs, and in debug mode the GPU timer and `PerfReadout` too.

Measured split at 60 Hz (Chrome, Radeon 680M, DPR 1, stage 1431×805):

- Main thread: 1.5–3.4 ms mean per frame. The simulation takes at most about 0.25 ms of that; the rest is three.js scene traversal and uniform upload, view updates and the DOM.
- GPU: 7.0–10.3 ms p50. More than half of that is post-processing (P2).

## Findings: Performance

How I measured: headless Chrome 158 with real GPU rendering (ANGLE D3D11, "AMD Radeon(TM) Graphics (0x1681)", which is the Radeon 680M in a Ryzen 7 6800H). This is **not** software rendering; `EXT_disjoint_timer_query_webgl2` was available. Window 1600×900, inner 1584×805, stage 1431×805, DPR 1 unless noted. The build was an unminified production build (`vite build --minify false`) so profiles have readable names. Autopilot played each level. Each level had 4 s of warm-up, then 15 s measured, through injected WebGL2 instrumentation (draws, triangles, buffer bytes, texture upload time, shader compile and link attribution, framebuffer pass log, live object counts) and CDP profilers. Node benchmarks used Node 24.18 / V8 13.6.

Baseline at 60 Hz (vsync), per level, plus an uncapped run (`--disable-gpu-vsync --disable-frame-rate-limit`):

| Level                | Interval p50/p95/p99/max ms | Main-thread CPU mean/p95/p99/max ms | GPU p50 ms | Draws | Tris  | Upload KB/frame | Uncapped fps | Live programs |
| -------------------- | --------------------------- | ----------------------------------- | ---------- | ----- | ----- | --------------- | ------------ | ------------- |
| Outer Space L1       | 16.7/16.8/17.3/**183.8**    | 1.71/2.4/4.5/25.4                   | 8.3        | 37    | 4.8k  | 257             | 113          | 81            |
| Outer Space L10      | 16.7/16.8/16.9/17.0         | 1.60/2.1/3.6/6.5                    | 8.7        | 46    | 7.5k  | 195             | 105          | 78            |
| Verdant Hollow L1    | 16.7/16.8/17.1/**167.0**    | 2.08/2.5/4.8/179.4                  | 7.6        | 39    | 15.4k | 229             | 105          | 90            |
| Verdant Hollow L10   | 16.7/16.8/17.0/**200.5**    | 2.38/4.2/6.1/198.8                  | 8.4        | 53    | 15.9k | 202             | 98           | 89            |
| Pharoughs Tomb L1    | 16.7/16.8/16.9/**668.3**    | 3.41/2.9/4.6/675.5                  | 8.0        | 44    | 21.4k | 215             | 132          | 88            |
| Pharoughs Tomb L10   | 16.7/16.8/17.0/33.4         | 2.12/2.9/4.2/33.2                   | 8.4        | 59    | 39.7k | 170             | 112          | 85            |
| Frozen Sanctuary L1  | 16.7/16.8/17.0/33.5         | 1.79/2.5/3.8/10.6                   | 7.4        | 53    | 53.8k | 208             | 136          | 84            |
| Frozen Sanctuary L10 | 16.7/16.8/16.9/17.2         | 1.69/2.3/3.0/15.0                   | 9.1        | 61    | 56.4k | 185             | 102          | 85            |
| Sunken Citadel L1    | 16.7/16.8/16.9/17.3         | 1.91/2.7/3.7/15.8                   | 7.1        | 44    | 7.1k  | 194             | 106          | 84            |
| Sunken Citadel L10   | 16.7/16.8/17.1/17.4         | 1.70/2.3/2.9/8.2                    | 7.0        | 45    | 5.0k  | 182             | 101          | 82            |
| Volcanic Forge L1    | 16.7/16.8/17.0/17.3         | 1.57/2.2/2.9/10.9                   | 7.2        | 33    | 4.7k  | 257             | 131          | 81            |
| Volcanic Forge L10   | 16.7/16.8/17.0/17.5         | 1.46/1.9/2.7/6.3                    | 8.8        | 41    | 7.1k  | 200             | 125          | 78            |
| Jungle Ruins L1      | 16.7/16.8/17.1/**217.4**    | 3.03/4.9/6.9/187.3                  | 9.2        | 57    | 11.8k | 212             | 113          | 87            |
| Jungle Ruins L10     | 16.7/16.8/16.9/18.0         | 2.46/3.2/4.7/11.7                   | 10.3       | 62    | 18.9k | 217             | 105          | 82            |

Uncapped, the worst frames were larger: 1,166 ms (Tomb L1), 1,210 ms (Tomb L10), 1,067 ms (Jungle L1).

How these findings rank for a mid-range laptop:

- **At 60 Hz:** P1 ≫ P3 > P2 > P6 > P4 > P5. Only P1 is visible today at DPR 1. P2 and P3 decide whether a hi-DPI laptop holds full resolution.
- **At 120/144 Hz:** P2 moves to second place. At 144 Hz the budget is 6.9 ms, and the GPU alone takes 7–10 ms at DPR 1 (uncapped runs reached only 98–136 fps). P1 stays first.

### P1. The prewarm compiles the wrong shader variants, so programs link during play and freeze the game for 0.2–0.7 s — High, effort S–M. *Confirmed.*

*Effort S for the main fix; M for warming lazily built hazard meshes.*

**Evidence**

- `src/app/GameView.ts:177-187` warms with `gl.compile(this.scene, this.rig.camera)`, called once from `src/app/Game.ts:117` with no render target bound. In three r0.187, program parameters depend on the current render target. On the canvas, `toneMapping = ACESFilmic` (set at `src/engine/render/Renderer.ts:76`) and output is sRGB. Inside the composer, the scene is drawn into a half-float target, with no tone mapping and linear output. These are different program cache keys.
- Measured at boot (`browser/eval-links2.json`): 84 programs linked. **41 of them contain `#define TONE_MAPPING`.** That is the canvas variant from the prewarm, and no scene draw ever uses it. The first frame then linked the real variants, and that frame's callback took **185 ms**.
- Links attributed during play (`browser/stalls*.json`; programs identified by uniform names and defines), with the frame that hitched:

| Where                         | Programs linked during play                                                                                                                                                                                  | Worst frame                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| Pharoughs Tomb L1             | 2× MeshPhysical clearcoat + map + envMap (scarab model, `src/gameplay/hazards/scarabs/scarabModel.ts:438-452`), linked by the 1e-4-scale warm-up draw (`src/gameplay/hazards/scarabs/ScarabView.ts:279-291`) when nests appear | **652–660 ms**; another pair 551 ms later         |
| Verdant Hollow                | 4 wisp ShaderMaterials (bell, instanced bells, core; built in the constructor, `src/gameplay/hazards/wisps/WispView.ts:419-503`)                                                                             | 193–209 ms                                        |
| Jungle Ruins                  | 3 MeshStandard variants as each snake first shows (`SnakeMesh` is created lazily in `update`, `src/gameplay/hazards/snakes/SnakeView.ts:643-651`)                                                            | 187–220 ms each                                   |
| Sunken Citadel                | 1 MeshStandard map + envMap program, about 20 s in (source not identified)                                                                                                                                   | 192–197 ms                                        |
| Every world                   | Laser beam pair (`uFlicker`/`uHitX`, `src/gameplay/entities/EntityViews.ts:793,864`) on the first Laser                                                                                                      | 44 ms                                             |
| Every world                   | Combo ring (`EntityViews.ts:322-335`, new in e0ce9e1) plus 2 basic-material variants on the first combo                                                                                                      | < 30 ms                                           |
| Frozen Sanctuary, **every revisit** | 2 icicle ShaderMaterials: `IcicleView.rebuild` disposes and recreates them (`src/gameplay/hazards/icicles/IcicleView.ts:289-296`), which frees the program                                            | 33 ms frame per switch, every loop                |

- CPU profile (Tomb L1, 10 s): **645 ms of self time in `getProgramInfoLog`**, called from `onFirstUse < WebGLProgram.getUniforms < setProgram`. That is three.js waiting synchronously for ANGLE to finish a link. Jungle: 338–505 ms.
- On a first visit by menu world-switch, the worst frames were 300.7 ms (Verdant), 99.8 ms (Tomb) and 83.6 ms (Frozen).

**Why it matters.** This is the only thing players can see in the frame-time data. It is a half-second freeze in the middle of the first scarab swarm, or when a snake or wisp first appears, which is exactly when the player is reacting. On slower GPUs or drivers it gets worse: 1.17 s uncapped here. The boot also wastes about half its shader work, and the 41 dead programs stay resident because three.js keeps every program a material has used until that material is disposed.

**Fix**

1. Compile with the composer's target bound, so the variants match what RenderPass draws. Do it asynchronously where `KHR_parallel_shader_compile` exists:

```ts
// Renderer: expose the scene pass's target
get sceneTarget(): THREE.WebGLRenderTarget { return this.composer!.readBuffer; }

// GameView.prewarm(gl, target)
prewarm(gl: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget): Promise<void> {
  const hidden = this.showAll();                 // as today
  const previous = gl.getRenderTarget();
  gl.setRenderTarget(target);                    // linear output, no tone mapping, like RenderPass
  const ready = gl.compileAsync(this.scene, this.rig.camera); // programs are created synchronously here
  gl.setRenderTarget(previous);
  for (const o of hidden) o.visible = false;
  return ready;
}
```

2. Give hazard views a `prepare(world)` step (see S1). Build every `SnakeMesh` and scarab mesh a level can use when `levelLoaded` fires, not inside `update`. Then call the same `compileAsync` during the level intro or banner, which is a natural pause. Delete the scarab 1e-4 trick.
3. Keep icicle materials in a pool keyed by def, instead of disposing them in `rebuild`.
4. Add a guard to `tools/game-smoke.mjs`: record `renderer.info.programs.length` 2 s after each world loads, and fail if it grows during the next 30 s of autopilot.

**Expected saving.** It removes every 30–675 ms hitch in the table above, and every frame over 34 ms in my runs. Boot compiles about 43 programs instead of 84, so the 354–423 ms boot long task should shrink by roughly the 41 wasted links. The first-frame stall of 185 ms moves into the prewarm.

### P2. The post chain does three full-resolution MSAA resolves and a separate MSAA effect pass: 53% of the GPU frame — Medium–High, effort M

*Medium at 60 Hz and DPR 1; High at 120/144 Hz or on hi-DPI screens.*

**Evidence.** `src/engine/render/Renderer.ts:95-106`: the composer target uses `samples: msaa`. `EffectComposer` clones it, so `renderTarget2` is MSAA too, and `setQuality` (`:113-123`) keeps both multisampled. The pass log (`browser/passes.json`) and per-pass GPU timer queries (`browser/passgpu-*.json`, Tomb L1, 1431×805, timer query around each framebuffer binding, averaged over 8 s):

| Step                                       | Target          | high (MSAA 4) ms | medium (MSAA 2) ms | low (no MSAA) ms |
| ------------------------------------------ | --------------- | ---------------- | ------------------ | ---------------- |
| Scene (21–24 draws)                        | MSAA RT1        | 2.22             | 2.27               | 1.29             |
| Resolve RT1 for bloom                      | blit            | 1.07             | 1.10               | –                |
| Bloom (bright pass, 5 mips, blur, combine) | 716×403 … 45×26 | 1.42             | 1.20               | 1.57             |
| Bloom blend back                           | MSAA RT1        | 0.47             | 0.48               | 0.40             |
| Resolve RT1 again                          | blit            | 1.09             | 1.10               | –                |
| `SCREEN_FX` ShaderPass                     | MSAA RT2        | 0.99             | 0.86               | 0.54             |
| Resolve RT2                                | blit            | 1.20             | 1.30               | –                |
| OutputPass                                 | canvas          | 0.47             | 0.52               | 0.43             |
| **Total**                                  |                 | **8.93**         | **8.84**           | **4.23**         |

- Levels 1 and 61 at high gave 7.86 ms and 8.25 ms, with the same shape.
- DPR 1.5 (1666×937): 9.71 ms.
- DPR 2 (2862×1610, `governor-gpu-dsf2.json`): GPU p50 17.5 ms, max 39.7 ms, 47.5 fps. The governor stepped down to 70%.

The resolves cost about 1.1 ms each whatever the sample count, so MSAA 2 saves nothing over 4. three also resolves depth by default (`resolveDepthBuffer: true`, `node_modules/three/src/core/RenderTarget.js:66`).

Memory: each MSAA target holds 4× RGBA16F colour + 4× depth + a resolved colour texture + depth. The 6 renderbuffers counted live match this. That is ≈ 60 B/px per target, ≈ 120 B/px for the pair: **138 MB** at 1431×805 and **≈ 550 MB** at 2862×1610 (DPR 2, high).

**Why it matters.** About 4.7 ms of each 8.9 ms GPU frame goes to moving pixels through multisample buffers, not to drawing. At 60 Hz on this iGPU that fits, but not by much. On a weaker iGPU, or at DPR ≥ 1.5 (most Windows laptops run at 125–150% scaling), it pushes the frame past 16.7 ms. The governor then blurs the image even though the scene itself costs only about 2 ms. At 120/144 Hz it is the bottleneck: uncapped reached 98–136 fps.

**Fix.** Keep MSAA only where geometry is drawn, and fold the screen effect into the output pass:

```ts
// MSAA only for the scene; everything after works on resolved, depthless targets
const sceneTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: msaa });
sceneTarget.resolveDepthBuffer = false;
const post = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
const composer = new EffectComposer(this.gl, post); // RT1/RT2: no MSAA, no depth
composer.addPass(new MsaaScenePass(scene, camera, sceneTarget)); // render, then one blit into readBuffer
composer.addPass(bloom);
composer.addPass(new ShaderPass(SCREEN_FX_AND_OUTPUT)); // SCREEN_FX + ACES + sRGB, renderToScreen
```

Merge `SCREEN_FX_SHADER` into an output shader, using three's `tonemapping_fragment` and `colorspace_fragment` chunks. That removes one full-screen pass, one target and one resolve.

**Expected saving.** About 2.2 ms (fx into MSAA plus its resolve, replaced by one ~0.5 ms pass) plus about 1.1 ms (second resolve), with the bloom blend going into a plain target. That takes **8.9 ms → about 5.7 ms (−36%)** at DPR 1, and roughly 17.5 → 11 ms at DPR 2, which holds 60 fps at full resolution on this GPU. Render-target memory falls from about 120 to about 68 B/px (−43%; about −235 MB at DPR 2).

### P3. "High" (the default) renders at up to DPR 2 with MSAA ×4 — Medium, effort S

**Evidence**

- `src/engine/render/Renderer.ts:18-20`: high is `{ pixelRatio: 2, msaa: 4 }`, and it is the default (`src/app/Storage.ts:26`).
- `applySize` (`Renderer.ts:143-149`) uses `min(dpr, 2) × governor.scale`.
- At DPR 2 the GPU frame doubled to 17.5 ms p50 and the governor fell to 70% within 60 s (see P2). At DPR 1, MSAA 2 and MSAA 4 cost the same (8.84 vs 8.93 ms), so the sample count is not the lever; pixel count is.

**Why it matters.** On the most common hi-DPI laptop setups, new players start at a quality the GPU can't hold. They get 30 s of sub-60 fps followed by a visible drop in sharpness, even though the scene itself is cheap.

**Fix.** Choose one of these:

- Cap high at `pixelRatio: 1.5` and use MSAA only when the effective ratio is below about 1.25, since MSAA adds little at DPR ≥ 1.5.
- Pick the default from the GPU timer during the first seconds of the menu, which is already measurable.

**Expected saving.** At DPR 2: 4.6 → 2.6 Mpx (−44% fill and resolve work), on top of P2.

### P4. The resolution governor reacts only to fps — Low, effort S. *Hardening.*

**Evidence.** `src/engine/render/ResolutionGovernor.ts:17-24,40-58`: the inputs are frame counts only. It steps down after 3 windows under 45 fps, and steps up only after 4 windows at ≥ 57 fps.

Measured:

- GPU-bound (DPR 2): correct, 100 → 85 → 70%.
- CPU throttled 6× (`governor-cpu.json`): main thread 14.5 ms, 52.8 fps, held at 100%, which is correct.

**Why it matters**

- A CPU-bound machine running under 45 fps (a throttled laptop on battery) loses resolution without gaining anything.
- On a 50 Hz display, a single drop can never be undone, because 57 fps is unreachable.
- The GPU time it needs is already measured by `GpuTimer` (`Renderer.ts`), but only in debug mode.

**Fix.** Run the timer query always; it costs one query per frame. Step down only when `gpuMs > 0.85 × frameBudget`. Step up when `gpuMs × (scale_next / scale)² < 0.7 × budget`. Base the budget on the measured vsync interval, not on 60 Hz.

**Expected saving.** No change on this machine. It avoids pointless blur on CPU-bound and 50 Hz setups.

### P5. Unchanged GPU buffers are re-uploaded whole every frame: ≈ 200 KB/frame — Low, effort S. *Confirmed.*

*The cause is a WebGL2 quirk: an empty update range uploads the whole buffer.*

**Evidence**

- `src/engine/render/ParticleSystem.ts:225-230` always calls `addUpdateRange(0, this.count * itemSize)`. When `count` is 0 that range is `(0, 0)`. three passes it to `gl.bufferSubData(target, 0, array, 0, 0)` (`node_modules/three/src/renderers/webgl/WebGLAttributes.js:140-141`), and in WebGL2 a length of 0 means "to the end of the array". So the whole 5,000-particle buffer is uploaded when nothing is alive.
- `src/gameplay/bricks/BrickView.ts:308-320` flags 8 instance-matrix buffers (156 × 64 B) and the colour buffers every frame, with no ranges.
- `src/gameplay/bricks/DebrisSystem.ts:153-154` uploads all 420 matrices (26.9 KB) even with no debris.
- Histogram over ~670 frames, Tomb L1:

| Buffer                     | Bytes per upload | How often           | Share of bytes |
| -------------------------- | ---------------- | ------------------- | -------------- |
| Brick matrices             | 9,984            | 8 per frame         | 32%            |
| Particle buffers when empty | 60,000 + 20,000  | 582 of 670 frames   | 21% + 7%       |
| Debris matrices            | 26,880           | every frame         | 11%            |
| Brick colour and fx        | 1,872            | 14 per frame        | 11%            |
| 400-instance matrices      | 25,600           | every frame         | 10%            |

- Totals: 170–257 KB/frame (10–15 MB/s at 60 Hz, 25–37 MB/s at 144 Hz). `bufferSubData` main-thread time: 79.6 ms over the run, about 0.1 ms/frame.

**Why it matters.** It is small, but it is pure waste that grows with refresh rate, and on shared-memory iGPUs it competes with the resolves in P2.

**Fix**

```ts
// ParticleSystem.update
this.points.geometry.setDrawRange(0, this.count);
if (this.count === 0 && this.uploaded === 0) return; // nothing alive, nothing to send
for (const attr of this.attrs) {
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, Math.max(this.count, this.uploaded) * attr.itemSize);
  attr.needsUpdate = true;
}
this.uploaded = this.count;
```

Do the same in `DebrisSystem` and `BrickView`: upload only `count` instances, and only when something changed (bricks are static between hits apart from glow and fx).

**Expected saving.** About 150 KB/frame and about 0.08 ms of CPU per frame. Below the noise at 60 Hz; worth doing for its size.

### P6. Boot fetches and validates all seven worlds, base64 backdrops included, before the first frame — Low, effort M

**Evidence**

- `src/app/main.ts:34` awaits `loadFileWorlds`. That fetches `index.json` and then all 7 world files with `cache: 'no-cache'` (`src/content/fileWorlds.ts:13-39`). The files are 181–292 KB each, 1.68 MB in total, mostly the embedded JPEG backdrop. Only the current world's backdrop texture is kept (`src/app/backdrops.ts:17,41-51`).
- Startup on a local server (`startup-warm.json`, `startup-cold.json`; 3 warm and 2 cold runs):
  - DOMContentLoaded 57–88 ms; first frame 639–774 ms.
  - Long tasks: 354–423 ms (module evaluation, world parse and validation, scene build, prewarm), then 184–214 ms (the first frame's links; see P1).
  - Cold and warm runs are the same locally.
- World switch: backdrop `texImage2D` plus mipmaps took 7.6–15.4 ms on the main thread per switch (`switch.json`).

**Why it matters.** On a real connection the 1.68 MB of backdrops come before the menu. I estimate about 0.7 s at 20 Mbit/s; I did not measure it. The base64 data also inflates JSON parsing.

**Fix.** Ship backdrops as separate `.jpg` files referenced from the world JSON, or lazy-load each world's backdrop when it is first picked. Decode with `createImageBitmap` off the main thread. Keep `no-cache` only on `index.json`.

**Expected saving.** About 1.5 MB less before the first frame, plus part of the 354–423 ms boot task.

### What is fast enough. Do not optimise these

| Area                                                                                         | Measured                                                                                                                                                                                                                                                                            | Verdict                                                       |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `World.step` (Node, 12,000 measured steps after 1,500 warm-up, L1/L5/L10 of every world)     | One ball: p50 3–11 µs, p95 6–34, p99 8–68. Multiball (5–11 balls): p50 3–20, p95 9–71, p99 20–115 µs. Max ≈ 1.5 ms, cold JIT only                                                                                                                                                   | At most about 0.25 ms per 60 Hz frame (2 steps), under 2% of the budget |
| `World.loadLevel`                                                                            | p50 0.04–0.29 ms, max 0.95 ms (Jungle Ruins)                                                                                                                                                                                                                                        | Fine                                                          |
| Ambience CPU (all 5, 60 Hz frames)                                                           | Means 1–9 µs; worst single frames 0.4–1 ms                                                                                                                                                                                                                                          | Fine                                                          |
| JS allocation                                                                                | Node: 0.57 KB/step with one ball (67 KB/s at 120 Hz), 3.07 KB/step multiball (359 KB/s), mostly doubles boxed when passed to non-inlined sweep functions. Browser total: 2.5–5.7 MB/s (wisp `writeRibbon` 1.9 MB/s, snake `drapedSpine` 0.74 MB/s, three.js internals about 1 MB/s). GC: 35 ms per 10 s (0.35%) in Tomb | No GC spikes in frame times (p99 ≤ 17.3 ms)                   |
| Scene content                                                                                | 32–69 draws, 4.7k–57k triangles, 1.3–2.3 ms GPU for the scene pass; per-ball trail meshes; empty brick-kind meshes                                                                                                                                                                  | Not the bottleneck. Don't batch                               |
| Lights                                                                                       | Fixed rig; scene pass unchanged with `?debugLights`                                                                                                                                                                                                                                 | Fine                                                          |
| Snake tube rebuild                                                                           | `buildTube` 158 ms per 10 s (about 0.26 ms/frame, 3 snakes)                                                                                                                                                                                                                         | Fine for now                                                  |
| `EventBus`, `Object.values` per frame (`GameView.ts:435`, `AudioDirector.ts:83`), rewards-screen per-frame objects | Too small to show in profiles                                                                                                                                                                                                                        | Fine                                                          |
| Audio                                                                                        | Per-world sample decode about 100 ms per switch, off the main thread; memory bounded by `retain`                                                                                                                                                                                    | A deliberate trade-off. Fine                                  |

### Leaks and long sessions

- **Switching worlds** (`switch.json`, 5 loops × 7 menu world picks):
  - Live GL objects are identical after every loop: tex 28, buf 134, fb 54, rb 6, prog 86, vao 48, shader 88. DOM nodes 1,070 and JS listeners 23 are constant too.
  - Heap after forced GC: 16.6 → 17.3 MB over 35 switches, +0.17 MB per loop.
  - Audio: 14 buffers decoded per loop, which is the expected release-and-retain cycle.
- **4-minute autopilot session** (`session.json`, Jungle Ruins L1 → L3):
  - Heap after GC went 28.0 → 29.9 MB (about +0.45 MB/min).
  - Live textures rose 33 → 35 at roughly level boundaries. Buffers stayed at 222, programs at 87, listeners at 23.
  - DOM nodes went 1,244 → 1,369 once, when the rewards screen was built, then held.
- **Verdict:** no leak shown. The slow heap rise and the +1 texture per level are worth a 20-minute run with a heap-snapshot diff before release.

### Frame pacing and determinism

- At vsync the frame interval is flat: p95 16.8 ms in all 14 levels. Every frame over 34 ms is a P1 compile.
- The sim runs fixed 1/120 s steps with `realDt ≤ 0.1 s` and at most 12 steps, and drops the backlog (`FixedStepper`). A hitch pauses the game instead of fast-forwarding it.
- Uncapped interval p95 was 12–25 ms, which is GPU queue back-pressure (P2).

## Findings: Structure

### S1. Hazard views build GPU resources lazily inside `update`, each with its own warm-up — Medium, effort M

**Evidence**

- `src/gameplay/hazards/snakes/SnakeView.ts:643-651` creates a `SnakeMesh` and sets materials transparent mid-frame.
- `src/gameplay/hazards/scarabs/ScarabView.ts:277-291` makes meshes and runs its own 1e-4-scale warm-up.
- `src/gameplay/hazards/icicles/IcicleView.ts:287-305` disposes and rebuilds materials when the defs change.
- `WispView` builds everything in its constructor.

**Why it matters.** There is no single point at which "this world's GPU state is ready". That is why P1 has four different shapes, and why `GameView.prewarm` cannot cover the hazards.

**Fix.** Add `prepare(world: World): void` to the hazard view contract (beside `update`), and call it from `GameView`'s `levelLoaded` handler (`src/app/GameView.ts:257`). It creates every mesh the level needs, hidden, and reuses pooled materials. After it, run one `compileAsync` (P1). Remove the scarab special case.

### S2. `UI.ts` and `styles.css` are absorbing every new screen — Low, effort M

**Evidence.** `src/app/UI.ts` is 1,075 lines (646 at review 003; +465 in e0ce9e1). `src/app/styles.css` is 1,855 lines (+902 in e0ce9e1). `UI.ts` now holds the reward outline geometry (`:430,467`), glint animations, combo callouts with their own timer (`:909-947`) and the HUD.

**Why it matters.** It is harder to test, and timing rules like Q1 below get mixed in with markup.

**Fix.** Move the rewards scoreboard into `app/ui/RewardsScreen.ts` and the combo callouts into `app/ui/ComboCallouts.ts`, each with its own CSS file imported by the module. Leave `UI` as the HUD plus a router.

## Findings: Quality

### Q1. The delayed "COMBO xN" callout uses a wall-clock timer that pause, level clear and quit don't cancel — Low, effort S. *Likely; verify in play.*

**Evidence.** `src/app/UI.ts:909-922` uses `window.setTimeout(show, wait)` with up to 1,400 ms (`COMBO_PAYOUT_HOLD_MS`, `:401`). It is cancelled only by `comboStarted`, `comboCompleted` and `comboEnded` (`:910,932,943`). It is not cancelled by pause, the level-clear banner, game over or showing the menu.

**Why it matters.** If a combo starts within 1.4 s of a payout and the player pauses or the level ends, "Combo x2" slams in over the pause screen or the clear banner.

**Fix.** Call `cancelComboStart()` from `showScreen` and from the level-cleared and game-over paths. Or drive the delay from `UI.update(dt)`, which already stops while paused:

```ts
showScreen(id: ScreenId | null): void { this.cancelComboStart(); /* ... */ }
```

### Q2. "New best time" compares the raw time with a stored time rounded to 0.1 s — Low, effort S. *Confirmed.*

**Evidence.** `src/app/records.ts:41` stores `Math.round(seconds * 10) / 10`. `src/app/GameFlow.ts:529` sets `newBestTime: time < before` using the unrounded time.

**Why it matters.** With a stored best of 42.3 (from 42.26), a new 42.28 is announced as a new best but shows the same 42.3. The flag and the scoreboard disagree.

**Fix.** Round once and compare the rounded values:

```ts
const t = roundTenth(time);
newBestTime: this.recording && before !== null && t < before;
```

Use `roundTenth` inside `withTime` too.

### Q3. Balls occasionally slip out through a side wall just above the drain — Low, effort S. *Likely; verify in play.*

**Evidence.** In about 250k multiball benchmark steps, `src/gameplay/balls/BallPhysics.ts:126-132` logged two escapes: Pharoughs Tomb L5 at (16.47, −10.50) and Jungle Ruins L10 at (−18.80, −10.60). Both are just above the loss line (`bounds.bottom` −10.7 minus 3 radii).

**Why it matters.** The game outcome is unaffected (the balls were draining anyway), but it shows a gap in the boundary near the drain corners, and `console.warn` fires in production builds.

**Fix.** Add a unit test that drops balls into both bottom corners at grazing angles on these two arenas. Send the warning only in debug builds.

### Q4. The readout's CPU and GPU columns don't measure what their labels suggest — Low, effort S. *Hardening.*

**Evidence**

- "CPU" is the rAF callback time (`src/app/Game.ts:171,183`). When the GPU is the bottleneck it includes GL back-pressure: uncapped it read 6–10 ms mean against 1.5–3 ms at vsync for the same scenes. It leaves out style, layout and compositing.
- "GPU" times only the composer (`Renderer.ts:152-163`). It does not include compositing of the canvas or the `backdrop-filter: blur(14px)` HUD over it (`src/app/styles.css:113`), which I could not time.

**Fix.** Rename the columns to "frame JS" and "WebGL GPU" in the tooltip. Add the frame-time graph already on the to-do list. Do a one-off check of the HUD blur by toggling it in debug and comparing vsync headroom.

### Q5. `World`'s class comment says no allocation happens per step — Low, effort S

**Evidence.** `src/gameplay/World.ts:48`. Measured 0.57–3.07 KB/step, from boxed doubles in `moveBall` and `depenetrate` and from `paddleIntervals` during Expand.

**Fix.** Reword it to "no per-step allocation in game logic; V8 may box doubles". There is no need to optimise this (see the fast-enough table).

## Prioritised roadmap

| #   | Work                                                                         | Findings | Effort | Rationale                                                                                         |
| --- | ---------------------------------------------------------------------------- | -------- | ------ | ------------------------------------------------------------------------------------------------- |
| 1   | Prewarm with the composer target bound, using `compileAsync`                 | P1       | S      | Removes most of the 190–675 ms in-play freezes and halves boot compiles. A few lines              |
| 2   | Hazard `prepare(world)`, warm at level load, pool icicle materials           | P1, S1   | M      | Covers snakes and scarabs, which the prewarm can't reach. Removes the per-revisit relink          |
| 3   | Programs-don't-grow assertion in `tools/game-smoke.mjs`                      | P1       | S      | Stops new materials from quietly bringing hitches back                                            |
| 4   | MSAA on the scene only; merge `SCREEN_FX` into the output pass; no depth resolve | P2   | M      | About −3.2 ms GPU per frame (−36%), −43% render-target memory. Unlocks 120/144 Hz                 |
| 5   | Lower the pixel-ratio cap for "high"; use MSAA only at low DPR               | P3       | S      | Hi-DPI laptops keep full sharpness at 60 Hz                                                       |
| 6   | Combo callout timer cancelled on pause, clear and menu                       | Q1       | S      | Visible glitch, one-line fix                                                                      |
| 7   | Compare rounded best times                                                   | Q2       | S      | Fixes a wrong "new best" banner                                                                   |
| 8   | Governor driven by the GPU timer and the measured refresh rate               | P4       | S      | Avoids pointless blur on CPU-bound and 50 Hz machines                                             |
| 9   | Skip unchanged or empty buffer uploads                                       | P5       | S      | About −150 KB/frame for little effort                                                             |
| 10  | Backdrops out of world JSON, lazy-loaded and decoded off-thread              | P6       | M      | −1.5 MB before the first frame, shorter boot task                                                 |
| 11  | Split the rewards and combo UI out of `UI.ts`                                | S2       | M      | Keeps the next feature from landing in a 1,000-line file                                          |

## Tooling and results

All commands ran from `C:\Projects\Games\refrakt` unless noted. All output went to the scratch directory.

| Command                                                                                              | Result                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx prettier --check .`                                                                             | Pass, 16.1 s                                                                                                                                                                                                                                                                                 |
| `npx oxlint --type-aware --deny-warnings`                                                            | Pass, 6.1 s                                                                                                                                                                                                                                                                                  |
| `npx tsc --noEmit`                                                                                   | Pass, 5.1 s                                                                                                                                                                                                                                                                                  |
| `npx vitest run`                                                                                     | 50 files, 465 tests passed. Duration 30.65 s (36.5 s wall)                                                                                                                                                                                                                                   |
| `npx vite build --outDir <scratch>/build`                                                            | Pass, 1.28 s. three 607.79 kB (150.66 gzip), authoredWorlds 316.20 kB (109.87), game 78.47 kB (24.59), editor 82.42 kB (27.00), game CSS 26.46 kB (6.94). Largest audio: fog-drone 980 kB, winter-storm 977 kB, whispers 961 kB, thunder-distant 552/553 kB, thunder-close 520 kB, rain-heavy 425 kB |
| `npx vite build --outDir <scratch>/build-prof --minify false`                                        | Pass. Unminified build served for all browser measurements                                                                                                                                                                                                                                   |
| `BENCH_ENTRIES=step,alloc,ambience npx vite build --config <scratch>/bench/vite.bench.config.mjs`    | Built Node benchmarks into `<scratch>/bench/out`                                                                                                                                                                                                                                             |
| `node --expose-gc out/step.mjs 12000`                                                                | `World.step` and `loadLevel` figures in Findings: Performance (`bench/step-run1.txt`)                                                                                                                                                                                                                    |
| `node out/alloc.mjs 30000 multi` / `single`                                                          | 3.07 / 0.57 KB per step; sampling heap profiler, 128 B interval, GC'd objects included (`bench/alloc-*.txt`)                                                                                                                                                                                 |
| `node out/ambience.mjs`                                                                              | Ambience CPU means 1–9 µs (`bench/ambience.txt`)                                                                                                                                                                                                                                             |
| `node browser/driver.mjs worlds --levels=1,10,…,70 --secs=15` (vsync, then `--uncapped`)             | 14-level table in Findings: Performance                                                                                                                                                                                                                                                                  |
| `driver.mjs passgpu` (default, `--quality=low`, `--quality=medium`, `--dsf=1.5`, `--extra=&debugLights`) | Per-pass GPU table (P2) and upload histogram (P5)                                                                                                                                                                                                                                         |
| `driver.mjs stalls` (all worlds, 30–60 s), then the `named` and `typed` variants                     | Program links during play and the frames they hit (P1)                                                                                                                                                                                                                                       |
| `driver.mjs eval --exprFile=links-expr2.js`                                                          | 41 of 84 boot programs are tone-mapped canvas variants (P1)                                                                                                                                                                                                                                  |
| `driver.mjs cpuprofile` (100 µs sampling, 10 s per level, `--callers`)                               | `getProgramInfoLog` 338–652 ms per 10 s, reached from `onFirstUse` (P1)                                                                                                                                                                                                                      |
| `driver.mjs alloc` (sampling heap profiler, 256 B, 10 s per level)                                   | Browser allocation 2.5–5.7 MB/s                                                                                                                                                                                                                                                              |
| `driver.mjs switch --loops=5`                                                                        | Leak test (Findings: Performance)                                                                                                                                                                                                                                                                        |
| `driver.mjs session --levels=61 --minutes=4`                                                         | Long-session heap, GL, DOM and audio samples                                                                                                                                                                                                                                                 |
| `driver.mjs startup --reps=3` and `--reps=2 --cold`                                                  | First frame 639–774 ms, long tasks, resources                                                                                                                                                                                                                                                |
| `driver.mjs governor` (`--rates=1,6,1`; `--dsf=2 --secs=60`)                                         | Governor behaviour (P3, P4)                                                                                                                                                                                                                                                                  |
| `git status --porcelain` (at the end)                                                                | Empty. Working tree unchanged, HEAD still `e0ce9e1` on `main`, no stash, no new branch                                                                                                                                                                                                       |

Environment:

- Windows 11, Ryzen 7 6800H with Radeon 680M.
- Headless Chrome 158 with `--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist`, real GPU (not SwiftShader). `--disable-gpu-vsync --disable-frame-rate-limit` for uncapped runs, `--force-device-scale-factor` for DPR runs.
- Node 24.18.

**Not run, because they write into the repository's `.tmp/`:** `npm run smoke`, `tools/world-store.check.mjs` and `deploy/worlds.check.mjs`, which are part of `npm test`. The HUD `backdrop-filter` cost was not measured (Q4).

**Servers and browsers.** The driver ran its own static server on a random port and its own headless Chrome with a throwaway profile in the scratch directory. Both were closed and the profile deleted after every run. Afterwards I checked that no headless or remote-debugging Chrome and no driver Node process was still running.

**Temporary files**, all under `C:\Users\conor\AppData\Local\Temp\claude\s\194677903074\scratchpad\bob-004`:

- Logs and notes: `checks.log`, `tests.log`, `build.log`, `notes-draft.md`.
- Builds: `build\` (minified) and `build-prof\` (unminified).
- Node benchmarks in `bench\`: `step.bench.ts`, `alloc.bench.ts`, `ambience.bench.ts`, `vite.bench.config.mjs`, `hypot-test.mjs`, `field-test.mjs`, `out\` (built benchmarks), and the results `step-run1.txt`, `alloc-multi.txt`, `alloc-single.txt`, `ambience.txt`.
- Browser harness in `browser\`: `driver.mjs`, `instrument.js`, `queue.sh`, `queue2.sh`, `queue3.sh`, `chain.sh`, `links-expr.js`, `links-expr2.js`, `queue.log`, `queue2.log`, `queue3.log`.
- Browser results in `browser\`:
  - Frame and pass data: `passes.json`, `worlds-vsync-dsf1.json` and `.log`, `worlds-uncapped-dsf1.json` and `.log`, `worlds-uncapped-dsf15.json`, `passgpu-default.json`, `passgpu-debuglights.json`, `passgpu-low.json`, `passgpu-medium.json`, `passgpu-dsf15.json`.
  - Compile stalls: `stalls.json`, `stalls-named.json`, `stalls-typed.json`, `eval-links.json`, `eval-links2.json`.
  - Profiles: `cpuprofile.json`, `cpuprofile-21.cpuprofile`, `cpuprofile-61.cpuprofile`, `cpuprofile-callers.json`, `alloc.json`.
  - Sessions, startup and governor: `switch.json`, `session.json`, `startup-warm.json`, `startup-cold.json`, `governor-cpu.json`, `governor-gpu-dsf2.json`.
