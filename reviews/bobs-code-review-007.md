# Code Review #007: Refrakt, performance

**Reviewer:** Bob (senior TypeScript / game engine) · **Date:** 2026-12-29 · **Commit reviewed:** `0bc3dca`
**Focus:** performance only, measured on the 15 Outer Space levels · **Line numbers:** from `0bc3dca`

**Test machine:** Ryzen 7 6800H with its integrated Radeon GPU, 1920×1080 at 60 Hz, Windows 11, Chrome 159, High quality. Not measured in the packaged Electron app.

---

## 1. Executive summary

**The game already holds 60 fps on this machine once a level is under way, and it can do so with much less work.** At vsync, none of the 15 levels had a late frame in the baseline samples (2 to 3.5 s a level, two passes). The missed frames I found come at particular moments: the first second or so after Play, and the first time some effects appear.

The GPU is the main cost. It works for about 7.1 ms of each 16.7 ms frame. The game's own JavaScript takes about 1.4–2.0 ms, and a simulation step about 2 µs.

I built a prototype of P1, P2 and P7 in a scratch copy:

| | Now | Prototype | Change |
|---|---|---|---|
| GPU time per render, GPU kept busy (L15) | about 4.6 ms | 2.5 ms | **−46%** |
| Same, during Refrakt's opening burst | 5.0 ms | 2.9 ms | **−41%** |
| GPU time per frame at 60 fps, mean of 15 levels | 7.1 ms | 5.6 ms | **−21%** |

The saving looks smaller at 60 fps because the GPU lowers its clock when it has less to do. The headroom is real: it means less heat and power, and more margin on battery or when another program is using the GPU.

**What to do, in order**

1. **P1 (High, S):** use a 32-bit colour format for the scene and bloom. This is nearly all of the gain.
2. **P3 (Medium, S):** make looped sounds cheap to prepare. They stall the main thread for 4–20 ms.
3. **P2 (Medium, M):** draw the backdrop and its glows in one pass.
4. **P4 (Medium, M):** smooth the first moments after Play.
5. **P5 and P6:** quality trade-offs that need your eye.

| Critical | High | Medium | Low |
|---|---|---|---|
| 0 | 1 | 4 | 5 |

### Done well

- **No shader was built by the game during play** in any level or moment I sampled. `Renderer.compile` does its job.
- **The simulation is tiny.** Step p50 is 1.8–2.2 µs and p99 is 3.6–24 µs on all 15 levels.
- **Garbage is under control:** 1.9 MB/s, with collections of about 1 ms, roughly once a second.
- **Loading a level from within the game was smooth:** no late frames loading L2, L7 or L13.
- **Uploads are small:** 4–20 KB a frame. `uploadFirst` works.

---

## 2. Progress since the last review

Only 006's performance items. The tracker marks all of them done.

| 006 item | Status | Evidence |
|---|---|---|
| P1 hazard skins at start-up | Done per tracker | Not re-measured |
| P2 pools bypass `uploadFirst` | **Holds** | 4–20 KB a frame across the 15 levels |
| P3 kraken-world allocation | Done per tracker | Outside this review's levels |
| P4 slow wormhole exits | **Mostly holds** | Two steps over 0.7 ms (0.74 and 0.92 ms) in 210,000. No action needed |
| P5 fog noise | Done per tracker | Outside this review's levels |

---

## 3. Where a frame goes

1. `Game.frame` steps the simulation, updates the views and HUD, then renders.
2. The scene is drawn into a 64-bit colour target with 4× MSAA: the painting, a full-screen glow pass, then bricks and effects.
3. Bloom: a bright pass, ten blurs and a combine.
4. One screen pass adds bloom, tone mapping and the vignette.
5. The browser lays the HUD over it.

**What removing each part saves** (L15, GPU ms per render; they overlap, so they do not add up):

| Part removed | Today's format (4.6 ms) | With P1 (2.7–2.9 ms) |
|---|---|---|
| Backdrop painting | 1.2 | 0.7 |
| Backdrop glows and motes | 0.8 | 0.4 |
| Bloom | 1.0–1.2 | 0.5 |
| Bricks | 0.5 | 0.7 |
| Final screen pass | 0.7 | unclear (noisy) |
| Light cast on the back wall | 0.3 | not measured |
| Ambience (specks, meteors) | ≤0.1 | not measured |

The painting is one textured rectangle, yet it costs more than the bricks. That points to memory traffic, not shading. An integrated GPU shares its memory with the CPU, so bytes per pixel matter a great deal here.

---

## 4. Findings

### P1. The scene and bloom use 64-bit colour (High, S), measured

`src/engine/render/Renderer.ts:115`; bloom targets inherited by `src/engine/render/Bloom.ts`

At 1080p with 4× MSAA, the scene's colour is about 66 MB before compression. `R11F_G11F_B10F` holds HDR colour in half the space. The target's alpha is not needed.

| Format (L15) | GPU ms per render |
|---|---|
| Now | 4.6–4.9 |
| Scene only | 2.8–2.9 |
| Scene and bloom | 2.7–2.9 |

**Fix**

```ts
new THREE.WebGLRenderTarget(1, 1, {
  type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, samples: this.profile.msaa,
});
```

Give the bloom's 11 targets the same type and format, before their first use.

**Effect on the picture:** I compared the same frozen frame in both formats on L1, L8 and L15, and L15 in the solar wind. Between 94% and 98% of colour values differ by at most 1 in 255. The largest difference is 10. Blue is darker by 0.5–0.75 of a level on average. I saw no banding in the L15 solar-wind comparison, but check dark gradients in the other worlds, fog above all.

### P2. The backdrop is painted twice (Medium, M), measured

`src/themes/scenery/BackdropAccentsView.ts:201`, `src/themes/scenery/Environment.ts:161`

The painting fills the screen, then a second full-screen pass blends the glows over it. **Fix:** one opaque full-screen material that samples the painting and adds `backdropLight(...)`, used when the world has glows.

With P1 in place this saves a further **0.27 ms** per render (2.75 → 2.48). The picture matches to within 3 in 255 (mean 0.02). The final version must also handle worlds without glows, a painting that is still loading, and `backgroundIntensity`, which the ambience changes.

### P3. Looped sounds stall the main thread when first used (Medium, S), Confirmed

`src/engine/audio/AudioEngine.ts:407` (`loopRegion`)

The first use of each loop blends 1.5 s of audio, with a sine and a cosine for every sample. Measured in the game:

| Loop | Stall |
|---|---|
| `solarWind` | 6–20 ms, about 0.2 s after Play |
| `wormholeHum` | 6–8 ms |
| `refraktHum` | 4–6 ms, as Refrakt starts, in the same frame as its burst |

`release` forgets the result, so it can happen again after a world change. On L7 the Refrakt frame was the longest of the run: 11.8 ms of JavaScript.

**Fix, both parts:**

- Replace the per-sample sine and cosine with a rotation (two multiplies and an add each). In a benchmark the median fell from **2.5 to 0.25 ms**.
- Prepare loops when they are decoded, or as `LateWork`, so none is left for play. On its own, moving the work isn't enough: my prototype did only that, and the stalls simply bunched up after Play.

### P4. Frames are missed just after Play, and on some first effects (Medium, M), Confirmed

`src/app/Game.ts:97`, `src/engine/audio/AudioEngine.ts:156`, `src/app/hud/prewarm.ts`

Most starts missed one to four frames (gaps of 28–50 ms, once 112 ms) in the first second. Traces show several causes:

- **Creating the audio context inside the click:** 14–15 ms, and 99 ms the first time after the browser starts. Any earlier key press or click on the menu already avoids it through `onGesture`.
- **Drawing the HUD for the first time:** 11–22 ms of GPU-process work.
- **Browser effects the prewarm misses:** two stalls of 20–44 ms on the first score, while the browser compiles its own shaders. They happened only with an empty shader cache, so expect them on a first run and perhaps after a driver or browser update.

**Fix:** let the menu fade first and start the level a few frames later, so these land under the fade. Then find the two missing effects and add them to the prewarm. The score, best-score and combo-pip elements changed just before the first stall, so start there. I did not prototype this.

### P5. 4× MSAA still costs 0.8 ms after P1 (Medium, S), measured, a quality choice

`src/engine/render/Renderer.ts:21-23`

With the prototype: no MSAA 1.68 ms, 2× 2.43 ms, 4× 2.45 ms. **2× saves nothing on this GPU**, so Medium gains nothing from it over High. Keep 4× on High. Medium could use 4×, or none with a cheap edge filter in the screen pass if you want it to be a real step down.

### P6. The clearcoat layer costs 0.5 ms (Low, M), measured, a quality choice

`src/gameplay/bricks/BrickView.ts:25`

Turning clearcoat off on every material took the prototype from 2.45 to 1.94 ms. It also removes the second, sharper reflection that gives the glass its look. Glass already has low roughness (0.08), so a cheaper imitation may be possible. Try it only if you want more headroom, and compare screenshots. I would not remove it outright.

### P7. Bloom clears targets it is about to overwrite (Low, S)

`src/engine/render/Bloom.ts:34` and the other clears in `renderBloom`

Twelve clears a frame do nothing useful. The saving is within the noise (≤0.1 ms), but it is a safe deletion.

### P8. Matrices are updated for hundreds of hidden objects (Low, S), measured

The scene has 462 objects, of which about 50 are visible. 182 of its 217 top-level objects are hidden, but three.js still visits them all. Skipping them cut the update from **59 to 5 µs** in a tight loop. In play the profiler put the whole update at about 190 µs a frame. **Fix:** take a hazard's group out of the scene while its world is not being played, after its shaders are compiled.

### P9. The HUD's glass and glint (Low, M), partly measured

`src/app/hud/hud.css:43` and `:57-63`

Hiding the whole HUD saves about 0.3–0.4 ms of GPU time. The blur and the glint are part of that, but their separate figures were not consistent enough to quote. The glint also restyles the page every frame (about 0.2 ms of main-thread time for all style work). **Fix:** animate a small gradient with `transform`, which the browser can move without restyling.

### P10. Small per-frame waste (Low, S)

- `Stardust.drawMeteors` (`src/gameplay/ambience/stardust/Stardust.ts:410`) uploads its buffers with no meteors in flight. Skip it and hide the mesh.
- `GpuTimer` (`src/engine/render/Renderer.ts:285`, `:319`) creates and deletes a query every frame. Reuse a pool of four. The timer's own cost was too small to measure.

### Measured and not worth doing

| Idea | Result |
|---|---|
| Remove the always-present dark lights | ≤0.06 ms |
| Fewer bloom mips (4 or 3 instead of 5) | ≤0.1 ms, and it changes the look |
| Upload only bricks that changed | `BrickView.update` takes 9 µs |
| Faster simulation or collision | about 4 µs of a 16.7 ms frame |
| Turn off the GPU timer | no repeatable saving |

---

## 5. Roadmap

| Step | Findings | Risk |
|---|---|---|
| 1. Quick wins | P1, P3, P7, P10 | Low. Compare every world's dark gradients for P1 |
| 2. Backdrop and start | P2, P4 | Medium. P2 touches loading and ambience; P4 changes how a level opens |
| 3. Tidy-up | P8, P9 | Low |
| 4. Your call on looks | P5, P6 | Changes the picture |

After step 1, measure again in the packaged Electron app.

---

## 6. Method, limits and housekeeping

**Method**

- Real builds of `0bc3dca` in headless Chrome at 1920×1080, played by the autopilot. The builds were unminified, so the game could be inspected.
- GPU time is Windows' own counter for the browser's GPU process, so it includes the HUD and compositing.
- To compare options, each was loaded in a fresh page and the scene drawn five times a frame without vsync. This keeps the GPU clock steady. Repeats usually agreed to about 0.1 ms. The first page or two after launch often did not, so I quote medians.
- Toggling options inside one running page proved unreliable, and I discarded those results.
- The simulation bench ran 14,000 steps a level in Node.

**Limits**

- The 60 fps comparison is one 2 s sample per level for each build, so trust the 15-level mean, not single levels.
- Late frames after Play vary from run to run. The counts are examples, not rates.
- Not measured: the Electron app, battery power, long sessions and heat, other worlds, the rewards screen, multiball, and start-up time.
- P1's picture comparison covers Outer Space only.
- I did not run the test suite, lint or type check: no source file was changed.

**Files:** the only additions to the repository are this report and its PDF. The prototype, builds, scripts and images are in `C:\Users\conor\AppData\Local\Temp\claude\s\828951650172\scratchpad\bob-007` (prototype source in `repo-opt`). That folder is temporary. The Chrome profiles and the raw trace have been deleted.
