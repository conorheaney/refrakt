# Code Review #006: progress

How the findings of [`bobs-code-review-006.md`](bobs-code-review-006.md) have been handled since the review.
Keep this up to date as findings are worked on. The next review starts its "progress since the last review"
section from here.

**Last updated:** 2026-12-24 (every finding handled)

File and line references in the review point at commit `3dafa3e`. Where code has moved, the current location is
given below. The work is in commit `14e5bf6`, in the order of the review's roadmap (P4 was brought forward).

---

## Status of every finding

| # | Finding | Status | Where |
|---|---|---|---|
| Q1 | Solar wind and undersea surge end early after a lost life | **Done** | Both use one `Swell` (`src/gameplay/ambience/Swell.ts`), which holds until the exit pulse. `tests/swell.test.ts`, and lost-life waits in the stardust and undersea tests |
| S2 | Stardust and Undersea share copied code | **Done** | `Swell`, and `DriftSpecks` (`src/gameplay/ambience/DriftSpecks.ts`), which Snow uses too |
| P2 | New pools bypass `uploadFirst` | **Done** | Bubbles, fish, tentacles and wisps upload only what is drawn. Measured below |
| P3 | The kraken world allocates three times as much | **Done, not re-measured** | No per-vertex arrays in `TentacleMesh` or `WispView`; fish colours are written only when schools come or go. The allocation rate itself was not measured again. `FishSchools.steer`, the largest source, was left alone |
| P1 | Hazard skins painted on the main thread at every start | **Done, smaller gain than expected** | Skins are painted in slices while the menu is idle (`src/engine/lateWork.ts`, `src/engine/render/paintedTexture.ts`), or at once if their world loads first. Measured below |
| P5 | Fog builds its noise when a fog level first starts | **Done** | The same late work |
| P4 | Placing a wormhole's exit can take most of a step | **Done** | Reordering alone barely helped: the time was in scanning bricks, so `wormholes.ts` now looks only at nearby cells. Same exits, seeded. Measured below |
| Q2 | `withWorldPartsAt` drops lighting and accents | **Done** | Deleted; `WorldEntry` extends `WorldExtras` |
| Q3 | A new power-up would silently get the heart | **Done** | No `default` in `icons.ts`: a missing icon does not compile |
| Q8 | Dead code | **Done** | All of it removed. `pointInPolygon` moved to `tests/support/polygons.ts`, its only user |
| S1 | A hazard is spread over nine files, some unchecked | **Done** | `hazards.ts` 481 → 165 lines: tables the compiler checks (`HAZARD_OF`, `PLACED`, `SETTINGS`), and a list of what a new hazard needs. Definitions and validation are in each hazard's `...Info.ts`, cues in `hazardCues.ts`. `AudioDirector` builds sounds from `HAZARD_SOUNDS`; the editor uses the game's `TunedHazard` |
| S3 | `EntityViews.ts` is eight views in one file | **Done** | `BallsView`, `Trail`, `PaddleView`, `DropsView`, `LasersView`, `ShieldView` and `paddlePose` in `entities/`; `fx/impactPools.ts` |
| S4 | The music split is half done | **Done** | Every track, with its tempo and chords, is a file in `src/app/audio/tracks/`; `Music.ts` 701 → 101 lines. Old and new made the same 46,064 audio calls over a minute of each track in each mode |
| Q4 | Most hazards ignore a ball inside a wormhole | **Done** | `inPlay(ball)` (`src/gameplay/balls/inPlay.ts`), used by every hazard and the autopilot |
| Q5 | Multiball's flash at the closed wormhole | **Done** | `ballsSplit` carries where the first copies set off; covered in `tests/wormholes.test.ts` |
| Q9 | Test upkeep; untested drain renumbering | **Done** | `tests/support/paddle.ts`; `editor/src/drainEdge.ts` with `tests/drainEdge.test.ts` |
| S5 | The editor's `main.ts` is an 816-line script | **Done** | 541 lines. `MusicPreview.ts`, `backgroundImage.ts`, `BrickGrid.ts` (one table of brushes) |
| S6 | The line budget guards only the app layer | **Done** | Every file in `src/` and `editor/src/` is held to 800 lines. Four over it are listed at their size and may only shrink: Dust, Fog, `scarabs.ts`, WispView |
| S7 | Small repeated helpers | **Done** | Shared `lerp`, `clamp` and `easeOutBack`; `noiseGlsl.ts`; `CueSet`; the editor's `dom.ts` and `round.ts` |
| S8 | `moveScarabs` handles every state in one body | **Done** | A method per state, and `ScarabView.place` split into turning, pose and sand. Old and new systems gave identical results over 6 seeded runs of 200 s, through all 11 states |
| Q6 | An icicle drag survives a cancelled pointer | **Done, not tried by hand** | `IcicleEditor.slideCancel`. No touch or pen drag was tested |
| Q7 | Naming and comments that have drifted | **Done** | `themes/scenery/BackdropAccentsView.ts`; tuning is in each hazard's `...Info.ts` as one object (`ICICLE`, `SNAKE`, `SCARAB`, `WISP`, `WORMHOLE`); `WispDebugPanel` is in `app/debug/`; comments rewrapped; `editor/README.md` rewritten by panel |
| Q10 | Long positional parameter lists | **Done** | Options objects for `debris.spawn` and `LightRays.add`. `particles.emit` stays positional, as advised |
| SOLID | `EditorModel` imports a type from a panel | **Done** | `HazardParts` is in `EditorModel.ts` |

---

## Measurements

**Start-up (P1, P5).** At normal CPU speed nothing changed: about 1,285 ms warm, old and new, because the callouts'
warm-up (`PREWARM_TIME`, 1.2 s, `src/app/hud/prewarm.ts`) sets the floor. The gain shows on a slow CPU. Throttled 4×,
three warm loads each: 3,716–3,874 → 1,388–1,780 ms. A single cold load each: 8.7 → 6.3 s. The cost is a few more late
frames on the menu while throttled (4–6 → 5–12). To start faster on a normal machine, shorten the warm-up.

**Wormhole exits (P4).** Seeded, 3 levels × 500 s, milliseconds a placement:

| | p50 | p95 | max |
|---|---|---|---|
| Before | 0.16–0.20 | 1.5–2.0 | 4.2–4.9 |
| After | 0.05 | 0.31–0.41 | 0.97–1.23 |

**Buffer uploads (P2).** KB a frame through `bufferSubData`, autopilot, one 6 s sample each. The headless browser drew only
about 4 frames a second, so read these as sizes, not speeds:

| Level | Before | After |
|---|---|---|
| 1 Outer Space | 21.8 | 7.0 |
| 11 Verdant Hollow | 21.7 | 6.5 |
| 21 Pharoughs Tomb | 21.6 | 7.0 |
| 31 Frozen Sanctuary | 22.5 | 8.4 |
| 41 Sunken Citadel | 41.1 | 11.0 |
| 61 Jungle Ruins | 28.5 | 17.6 |

## Found along the way

- **The editor said "None placed yet" with scarab nests or icicle areas placed.** They share the hazard's name, so they were
  counted as its settings entry. Fixed in `HazardChoice.refresh`.

## Checks

- `npm run verify`: 71 files, 653 tests, 13 node checks, production build.
- `npm run smoke`: editor and game, no shader built in play.
- Screenshots of the fog, wisps, scarab swarm, tentacle, snow, combo start and editor looked right.
