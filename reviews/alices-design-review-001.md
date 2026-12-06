# Refrakt — Design Review #001

**Reviewer:** Alice (AAA gameplay designer)
**Date:** 2026-12-05
**Build:** commit `61cc1da` on `main` ("Verdant Hollow: ten new levels that ramp like Pharoughs Tomb")
**Scope:** A full design review of the game as it stands. I played it in headless Chrome, measured all 70 shipped levels in the headless simulation, and read the rules in the code. The review was read-only: I changed no repository files, and `git status` is the same as at the start (only the untracked `reviews/alice-review-prompt.md`, which was already there).
**Tags:** impact Critical / High / Medium / Low · effort S / M / L · kind Problem / Opportunity / Polish

---

## Contents

1. Verdict
2. How it plays now
3. Difficulty curves
4. Findings
5. The Steam plan
6. Method
7. Appendix: screenshots

---

## 1. Verdict

**Is it fun today?** Yes, in bursts. The best moments really are good:
- the paddle is tight and readable;
- the painted worlds are beautiful, well above the indie brick-breaker norm;
- breaking a Prism is the best single moment I have seen in the genre in a while.

Between those bursts the game sags in three places:
- **Levels end in a long chase.** Across 700 measured runs, the last 10% of bricks take **31%** of a level's time.
- **Scoring doesn't reward skill.** About 75% of bricks break at x1, and the level-clear bonus is **81%** of all points.
- **A run is a 15 to 30 minute, ten-level commitment with no checkpoints.**

On top of that, three of the seven worlds (Outer Space, Sunken Citadel, Volcanic Forge) have no hazard, and two of them have no ambience and no music of their own. Those worlds feel like an earlier game.

**How far from Steam-worthy?** I'd call it a strong vertical slice, roughly 4 to 6 months from a confident Early Access launch. The feel and presentation are nearly there. What's missing is the systems layer that makes people come back:
- scoring that rewards skill;
- goals per level and per world;
- daily runs;
- controller support, achievements and cloud saves;
- an answer to the end-of-level chase.

None of this needs a rewrite. The simulation is deterministic and runs headless, which makes daily seeds, ghosts and leaderboards cheap.

**The hook in one sentence:** *"A brick-breaker where light is your weapon: shatter a prism and your ball becomes a spinning spectrum that tears through living, painted worlds that fight back."*

<figure class="hero"><img src="images/001-alice-space-refrakt1.jpg" alt="Refrakt firing in Outer Space 4"><figcaption>Refrakt in Outer Space 4: the moment that sells the game.</figcaption></figure>

**What is genuinely fun now, and must be protected:**
- **Refrakt.** The freeze, the rainbow burst, the "REFRAKT" title and the prismatic ball tearing through bricks make the GIF that sells the game ([`001-alice-space-refrakt1.jpg`](images/001-alice-space-refrakt1.jpg)).
- **The paddle feel.** A pointer chase capped at 80 u/s, the classic offset aim to ±63° (`config.ts:97`), and a paddle-motion nudge. You always feel in control.
- **The scarab paddle tilt.** It is the best hazard: it changes how you aim, it is readable, and you counter it by skill (you crush the scarab with a ball return). See [`001-alice-tomb-t38.jpg`](images/001-alice-tomb-t38.jpg).
- **The worlds' art direction and the HUD.** The smoked-glass cockpit HUD, the painted backdrops and the glass bricks look premium.
- **Combo pitch.** Break sounds rise through a pentatonic scale in the soundtrack's key (`AudioDirector.ts:12`). It's the right idea, and it just needs scoring behind it.
- **The editor.** It is already a real tool, and it ships in the desktop build with saves going to the player's profile (`deploy/worlds.mjs`). That is a Workshop pillar waiting to happen.

---

## 2. How it plays now

The menu opens on the attract mode playing behind the logo, with a row of seven equal world buttons and "Best 0" ([`001-alice-menu.jpg`](images/001-alice-menu.jpg)). I picked Outer Space and pressed Play. Before I had touched the ball, a "Choose power-ups" screen asked me to pick 3 of 8 cards, and Start stayed disabled until I had ([`001-alice-loadout-empty.jpg`](images/001-alice-loadout-empty.jpg), [`001-alice-loadout-picked.jpg`](images/001-alice-loadout-picked.jpg)). A first-time player has no basis for that choice yet.

Level 1, "First Light", opens with a big banner while the bricks pop in row by row ([`001-alice-level-start.jpg`](images/001-alice-level-start.jpg)). The ball sits on the paddle and launches on a click. It looks gorgeous: bevelled glass bricks catch the light and the planet hangs behind them ([`001-alice-first-miss.jpg`](images/001-alice-first-miss.jpg)). The ball is slow at first (9.6 u/s in a field about 21 units tall), so the first minute is relaxed, almost sleepy. Bricks break with particles, debris and a rising note, but with no hit-stop and no shake, so single hits feel light.

Mid-level the rhythm is pleasant, but the multiplier hardly ever moves (it's x1 or x2 in every screenshot). Most returns break nothing or one brick. Then the level thins out to two or three bricks, and I spent 20 to 40 seconds hunting them. The paddle angle helps, but there is no tool for it.

When a Prism finally breaks, the game stops for 1.5 s while a rainbow bursts across the screen, and then the ball becomes light ([`001-alice-space-refrakt1.jpg`](images/001-alice-space-refrakt1.jpg)). In Outer Space 4 that happened with one brick left ([`001-alice-space-refrakt2-after.jpg`](images/001-alice-space-refrakt2-after.jpg)). It felt glorious and pointless at once.

"LEVEL CLEAR / BONUS +4,750" appears over the still-bouncing ball ([`001-alice-space-clear.jpg`](images/001-alice-space-clear.jpg)), followed by the power-up picker again, ten times per run.

In the hazard worlds the game grows teeth:
- A Pharoughs Tomb scarab lands on the paddle and tips it ([`001-alice-tomb-t38.jpg`](images/001-alice-tomb-t38.jpg)), and I had to crush it with a clean return. That's great.
- Frozen Sanctuary's icicles fall on the paddle from level 1, every 3.5 to 7 s ([`001-alice-frozen-t38.jpg`](images/001-alice-frozen-t38.jpg)).
- Jungle snakes coil at the floor corners and strike on the rain cycle ([`001-alice-jungle-t23.jpg`](images/001-alice-jungle-t23.jpg)).

Losing the third ball gives "SIGNAL LOST" with the score, "New best score" and the longest combo ([`001-alice-gameover.jpg`](images/001-alice-gameover.jpg)). "Try again" restarts at level 1 of the world, and the picker remembers my last three picks. A run is a single ten-level world: nothing unlocks, nothing carries over, and there is one global best score.

---

## 3. Difficulty curves

**How I measured:** a scratch Vitest bench (`bench/curves.test.ts`) loads the shipped world files through the game's own loader (`loadFileWorlds` and `buildCampaign`). It plays every level of every world in the headless `World` with the `PaddleDriver` autopilot, exactly as `?autopilot` drives it (every power-up kind can drop), over **10 seeds per level**, which makes 700 level plays. Lives are topped up after each loss so every level finishes, with a 600 s game-time cap per level. One level play hit the cap: Frozen Sanctuary 9, seed 99, ended with 6 bricks left.

The columns are:
- **Clear:** mean clear time in game seconds, ± one standard deviation.
- **Lost:** balls lost per level (mean).
- **Bricks/min:** bricks destroyed per minute.
- **≤3 left:** seconds spent with 3 or fewer bricks remaining.
- **Last 10%:** seconds spent on the last 10% of bricks, and its share of the level time.
- **Longest gap:** mean of each play's longest stretch with no brick broken.

**The autopilot is not a human.** It tracks the most threatening ball with a sine wobble and never aims, so absolute times are longer than a skilled player's. It also never dodges, so hazard losses are worse than a human's. Read the tables as *relative* difficulty and pacing, not absolute.

### Outer Space (no hazard, Stardust ambience, ball speed steps 0 to 9)
| L | Name | Bricks | Clear (s) | Lost | Bricks/min | ≤3 left (s) | Last 10% (s, share) | Longest gap (s) |
|---|---|---|---|---|---|---|---|---|
| 1 | First Light | 25 | 127 ±49 | 0.0 | 14 | 32 | 32 (24%) | 48 |
| 2 | Ringed Giant | 38 | 135 ±47 | 0.0 | 21 | 29 | 38 (27%) | 31 |
| 3 | Asteroid Belt | 41 | 153 ±32 | 0.0 | 17 | 19 | 34 (23%) | 31 |
| 4 | Space Station | 51 | 168 ±26 | 0.0 | 19 | 33 | 49 (30%) | 25 |
| 5 | Nebula | 61 | 160 ±64 | 0.0 | 33 | 19 | 32 (20%) | 18 |
| 6 | Meteor Shower | 61 | 150 ±45 | 0.0 | 27 | 30 | 47 (29%) | 24 |
| 7 | Black Hole | 73 | 210 ±38 | 0.0 | 22 | 36 | 75 (35%) | 26 |
| 8 | Mothership | 75 | 233 ±38 | 0.0 | 20 | 34 | 58 (24%) | 25 |
| 9 | Armada | 79 | 272 ±85 | 0.0 | 20 | 40 | 63 (22%) | 30 |
| 10 | Supernova | 93 | 266 ±64 | 0.0 | 22 | 68 | 126 (47%) | 42 |

### Verdant Hollow (will-o'-the-wisps on the fog cycle)
| L | Name | Bricks | Clear (s) | Lost | Bricks/min | ≤3 left (s) | Last 10% (s, share) | Longest gap (s) |
|---|---|---|---|---|---|---|---|---|
| 1 | Sapling | 25 | 96 ±25 | 0.0 | 17 | 34 | 34 (35%) | 26 |
| 2 | Canopy | 38 | 106 ±35 | 0.0 | 25 | 34 | 38 (32%) | 21 |
| 3 | Fairy Ring | 41 | 92 ±25 | 0.0 | 29 | 31 | 42 (44%) | 23 |
| 4 | Bramble | 44 | 124 ±30 | 0.0 | 24 | 25 | 36 (30%) | 23 |
| 5 | Will-o'-Wisp | 61 | 128 ±41 | 0.0 | 36 | 26 | 44 (36%) | 18 |
| 6 | Mushroom Grove | 66 | 128 ±59 | 0.0 | 39 | 30 | 44 (34%) | 21 |
| 7 | Stone Circle | 79 | 135 ±42 | 0.0 | 39 | 28 | 49 (36%) | 20 |
| 8 | Moonlit Grove | 75 | 218 ±28 | 0.0 | 21 | 29 | 72 (33%) | 27 |
| 9 | Wildfire | 86 | 226 ±58 | 0.0 | 26 | 30 | 59 (27%) | 24 |
| 10 | Heart of the Forest | 89 | 207 ±68 | 0.0 | 32 | 42 | 88 (42%) | 28 |

### Pharoughs Tomb (scarabs on the dust cycle)
| L | Name | Bricks | Clear (s) | Lost | Bricks/min | ≤3 left (s) | Last 10% (s, share) | Longest gap (s) |
|---|---|---|---|---|---|---|---|---|
| 1 | Temple Steps | 25 | 70 ±20 | 0.0 | 23 | 19 | 19 (26%) | 17 |
| 2 | Nile Crossing | 35 | 79 ±17 | 0.1 | 28 | 22 | 26 (34%) | 14 |
| 3 | Twin Obelisks | 42 | 111 ±36 | 0.4 | 25 | 30 | 40 (35%) | 23 |
| 4 | Sun Disc | 41 | 105 ±34 | 0.4 | 27 | 23 | 28 (25%) | 17 |
| 5 | Scarab Wings | 56 | 109 ±35 | 0.5 | 34 | 25 | 36 (31%) | 18 |
| 6 | Hall of Pillars | 64 | 109 ±17 | 0.5 | 36 | 17 | 24 (23%) | 16 |
| 7 | Royal Pyramid | 69 | 148 ±56 | 1.3 | 33 | 34 | 48 (33%) | 24 |
| 8 | Sarcophagus | 77 | 187 ±47 | 1.8 | 27 | 25 | 47 (25%) | 23 |
| 9 | Guardians of Anubis | 80 | 188 ±44 | 1.6 | 27 | 17 | 38 (19%) | 19 |
| 10 | Pharaohs Last Seal | 90 | 139 ±22 | 1.5 | 40 | 35 | 53 (38%) | 24 |

### Frozen Sanctuary (icicles on their own timer, snow ambience)
| L | Name | Bricks | Clear (s) | Lost | Bricks/min | ≤3 left (s) | Last 10% (s, share) | Longest gap (s) |
|---|---|---|---|---|---|---|---|---|
| 1 | First Snow | 27 | 78 ±21 | 0.6 | 24 | 19 | 19 (24%) | 13 |
| 2 | Icicle Garden | 35 | 103 ±17 | 1.0 | 21 | 29 | 37 (35%) | 23 |
| 3 | Crystal Bridge | 47 | 100 ±34 | 1.3 | 31 | 24 | 35 (31%) | 20 |
| 4 | Avalanche Steps | 52 | 103 ±33 | 0.5 | 35 | 27 | 39 (36%) | 22 |
| 5 | Aurora Veil | 68 | 149 ±33 | 2.3 | 29 | 24 | 45 (29%) | 19 |
| 6 | Glacier Gates | 67 | 162 ±36 | 1.4 | 26 | 47 | 67 (41%) | 32 |
| 7 | Frostbound Crown | 70 | 169 ±47 | 2.6 | 27 | 27 | 54 (31%) | 23 |
| 8 | Mirror of Winter | 85 | 253 ±60 | 2.6 | 22 | 34 | 75 (30%) | 29 |
| 9 | Heart of the Blizzard | 84 | 320 ±119 | 3.8 | 18 | 84 | 132 (45%) | 53 |
| 10 | The Eternal Sanctum | 91 | 159 ±56 | 2.3 | 39 | 56 | 82 (49%) | 39 |

### Sunken Citadel (no hazard, no ambience, no music of its own)
| L | Name | Bricks | Clear (s) | Lost | Bricks/min | ≤3 left (s) | Last 10% (s, share) | Longest gap (s) |
|---|---|---|---|---|---|---|---|---|
| 1 | The Sunken Gate | 31 | 75 ±23 | 0.0 | 29 | 30 | 35 (47%) | 20 |
| 2 | Coral Gardens | 37 | 65 ±24 | 0.0 | 39 | 20 | 22 (34%) | 14 |
| 3 | Tidal Currents | 39 | 78 ±22 | 0.0 | 32 | 19 | 24 (33%) | 15 |
| 4 | Crystal Offerings | 30 | 51 ±21 | 0.0 | 40 | 19 | 19 (31%) | 12 |
| 5 | Guardian of the Gate | 21 | 44 ±17 | 0.0 | 34 | 12 | 12 (27%) | 13 |
| 6 | The Lost Colonnade | 43 | 103 ±30 | 0.0 | 28 | 29 | 35 (34%) | 21 |
| 7 | Echoes of the Deep | 54 | 91 ±33 | 0.0 | 42 | 19 | 28 (32%) | 14 |
| 8 | Trident of Atlantis | 44 | 132 ±47 | 0.0 | 23 | 46 | 58 (39%) | 29 |
| 9 | The Drowned Crown | 59 | 87 ±27 | 0.0 | 47 | 17 | 26 (32%) | 14 |
| 10 | Heart of the Ocean | 26 | 59 ±19 | 0.0 | 30 | 12 | 12 (20%) | 17 |

### Volcanic Forge (no hazard, no ambience, no music of its own)
| L | Name | Bricks | Clear (s) | Lost | Bricks/min | ≤3 left (s) | Last 10% (s, share) | Longest gap (s) |
|---|---|---|---|---|---|---|---|---|
| 1 | First Embers | 25 | 70 ±15 | 0.0 | 23 | 18 | 18 (24%) | 15 |
| 2 | Basalt Gate | 36 | 72 ±19 | 0.0 | 34 | 14 | 18 (25%) | 12 |
| 3 | Lava Channels | 50 | 85 ±24 | 0.0 | 39 | 13 | 17 (20%) | 14 |
| 4 | Crystal Furnace | 40 | 82 ±27 | 0.0 | 34 | 24 | 35 (42%) | 25 |
| 5 | The Iron Anvil | 55 | 110 ±32 | 0.0 | 35 | 20 | 35 (31%) | 23 |
| 6 | Smoke and Cinders | 76 | 149 ±33 | 0.0 | 33 | 20 | 37 (25%) | 21 |
| 7 | Obsidian Crucible | 62 | 157 ±30 | 0.0 | 25 | 31 | 44 (28%) | 28 |
| 8 | Forge Gears | 65 | 148 ±42 | 0.0 | 30 | 21 | 31 (20%) | 25 |
| 9 | Magma Pressure | 75 | 170 ±41 | 0.0 | 30 | 21 | 33 (20%) | 27 |
| 10 | Heart of the Volcano | 77 | 221 ±69 | 0.0 | 23 | 58 | 79 (32%) | 38 |

### Jungle Ruins (snakes on the rain cycle)
| L | Name | Bricks | Clear (s) | Lost | Bricks/min | ≤3 left (s) | Last 10% (s, share) | Longest gap (s) |
|---|---|---|---|---|---|---|---|---|
| 1 | Overgrown Path | 48 | 76 ±22 | 0.3 | 42 | 23 | 27 (33%) | 16 |
| 2 | Emerald Canopy | 51 | 93 ±38 | 0.2 | 40 | 13 | 25 (29%) | 13 |
| 3 | Vine Bridges | 57 | 100 ±15 | 0.2 | 35 | 25 | 38 (36%) | 19 |
| 4 | Cascade Steps | 67 | 119 ±35 | 0.5 | 37 | 25 | 39 (30%) | 20 |
| 5 | Sun Temple | 73 | 130 ±46 | 0.9 | 45 | 19 | 32 (24%) | 17 |
| 6 | Mist Veil | 87 | 168 ±60 | 0.5 | 40 | 26 | 48 (30%) | 19 |
| 7 | Ancient Gate | 78 | 146 ±76 | 0.3 | 38 | 56 | 74 (46%) | 35 |
| 8 | Jaguar Crown | 81 | 160 ±35 | 0.6 | 32 | 24 | 47 (30%) | 17 |
| 9 | Heart of the Ruins | 88 | 165 ±41 | 0.9 | 34 | 19 | 41 (24%) | 17 |
| 10 | The Lost Sanctum | 91 | 140 ±40 | 0.8 | 43 | 40 | 58 (39%) | 29 |

### Whole runs: 10 seeds per world, real lives (`bench/runs.test.ts`)
| World | Autopilot runs won | Levels reached | Run length (game min) | Median score | Clear bonus share of score |
|---|---|---|---|---|---|
| Outer Space | 10/10 | all 10 | 25–34 | 158,770 | 41% |
| Verdant Hollow | 10/10 | all 10 | 16–28 | 258,430 | 63% |
| Pharoughs Tomb | 1/10 | 4–10 | 4–25 | 178,850 | 79% |
| Frozen Sanctuary | **0/10** | **1–5** (6 of 10 died on L1–2) | 1–6 | 34,325 | 89% |
| Sunken Citadel | 10/10 | all 10 | 12–16 | 515,720 | 90% |
| Volcanic Forge | 10/10 | all 10 | 18–22 | 659,760 | 85% |
| Jungle Ruins | 2/10 | 5–10 | 8–24 | 520,330 | 86% |

### What the curves show
- **The end-of-level chase is the biggest pacing problem.** Over all 700 plays:
  - The last 10% of bricks take **31%** of the level's time, and 3 or fewer bricks remain for **22%** of it.
  - Half the bricks are gone **35%** of the way into the level.
  - Twelve plays had a stretch of **80 to 120 s** with no brick broken: Outer Space 1, 3, 6 and 10; Frozen 6 and 9; Volcanic 10; Jungle 7.
- **Levels are long for an arcade game.** The median clear is **125 s**, and a ten-level run is 12 to 34 game minutes.
- **Curves rise mostly by brick count and HP, not by new demands.** Bricks per minute stays flat at 20 to 40 inside a world, so later levels are simply longer. Typical shape: L1 70–130 s, L10 140–270 s.
- **Sunken Citadel has no curve.** Its finale (L10, 26 bricks, 59 s) is shorter than its L1 (75 s). L5 is the shortest level in the game (21 bricks, 44 s).
- **Frozen Sanctuary is a spike from level 1.** It is the only world where the autopilot loses balls on the first level at any rate (0.6 per level), and its runs die by L2 more often than not. A human dodges icicles better than the autopilot does, but the *relative* gap is large.
- **Hazards are the only source of ball loss.** Outer Space, Sunken Citadel and Volcanic Forge (no hazard) and Verdant Hollow (wisps) lost 0.0 balls per level in every play, so for a competent player those worlds have no threat at all.
- **There are dips.** Pharoughs Tomb 10 (139 s) is easier than 8 and 9, and Jungle 10 (140 s) is easier than 6 to 9, because the finale's 5 prisms and 4 explosives clear it fast. Frozen 10 likewise (159 s against L9's 320 s).

---

## 4. Findings

### Feel

#### F1. Refrakt's 1.5 s freeze replays on every prism, including chained ones — High · S · Problem
**Evidence.**
- `GameFlow.ts:479` calls `hitStop(REFRAKT.freeze)` (1.5 s, `config.ts:371`) plus a 0.5 s slow-motion on every `refraktStarted` event.
- `BrickField.ts:131` emits that event for every Prism destroyed, even while Refrakt is already running.
- Finales hold up to 5 prisms (Outer Space 10, Pharoughs Tomb 10, Frozen 10, Jungle 10). The bench averaged 5.0 Refrakt starts on those levels, which is 7.5 s of frozen play.

**Player experience.** The first Refrakt is a jaw-drop. The third one in ten seconds is a stall: the music swells, the screen whites out, and the player has nothing to do.

**Proposal.** Play the full show only for the first Refrakt in a level. If a prism breaks while Refrakt is active, top the timer up with a 0.15 s hit-stop, a short chime and a ring burst, and no title. Cap the full freeze at 1.0 s; the light show can keep playing on real time over live play, as hit-stop effects already do.

#### F2. Ordinary hits are light: no micro hit-stop and no shake below explosions — Medium · S · Polish
**Evidence.**
- A brick break gives particles, debris, sparks and a rising note, but no trauma or freeze (`BrickFx.ts:60–84`). Only explosions (0.12) and Refrakt (0.38) shake the screen (`GameView.ts:303`).
- `GameFlow.ts` deliberately freezes only for Refrakt, because a freeze stops the paddle while the pointer moves on.

**Player experience.** Single breaks feel like popping bubbles: pretty, but weightless. Armoured bricks (3 hits) give little sense of grinding them down.

**Proposal.**
- Add a 25 to 35 ms "impact" (a freeze that never holds the paddle; PointerDriver already handles hit-stop) on the *final* hit of Ceramic or Armoured and on each 4th combo break.
- Add a 0.03 to 0.05 trauma on Armoured breaks.
- Give Armoured a deeper, metallic crack sound per HP step.
- Keep plain glass as it is: it should feel crisp, not heavy.

#### F3. The opening ball is slow, and the ramp within a level is too gentle — Medium · S · Problem
**Evidence.**
- Outer Space L1 starts at 9.6 u/s (`config.ts:69`, with `speedSteps` = 0) in an arena about 21 units tall.
- The paddle-hit bonus is 0.06 per return, capped at +3.2 (`config.ts:71–72`), which needs 53 returns to max out.
- Outer Space 1 averages **14 bricks/min**, the slowest in the game (Jungle 1 manages 42).

**Player experience.** The first minute of the first world (the one a streamer sees) is drowsy.

**Proposal.**
- Raise `baseSpeed` to 10.8.
- Raise `speedPerPaddleHit` to 0.1 with `maxSpeedBonus` 2.4, so a level speeds up noticeably over 25 returns and resets on a life lost.
- Check that the bench's Outer Space 1 clear time falls to about 80 s.

#### F4. Special bricks share hues with the rainbow glass — High · M · Problem
**Evidence.**
- Glass colours (`config.ts`, `GLASS_COLOURS`): red `#ff2a3a`, orange `#ff8424`, yellow `#ffd21f`, violet `#b44cff`.
- Special bricks (How to Play legend, `UI.ts:135–141`): Explosive `#ff3a0c`, Ceramic `#c8693c`, Prism `#ffa51f`, Phase `#a58cff`.
- [`001-alice-sunken4-t53.jpg`](images/001-alice-sunken4-t53.jpg) (actually Sunken Citadel 4) shows an Explosive, an orange glass brick and a red glass brick side by side: only the small burst icon tells them apart. In [`001-alice-frozen-t38.jpg`](images/001-alice-frozen-t38.jpg), the Prisms (gold) sit next to yellow-orange glass.

**Player experience.** "Is that red thing going to explode?" With a moving ball you read hue first, and the hue lies. It is also unsafe for colour-blind players: red and orange glass against Explosive is a classic protan/deutan confusion.

**Proposal.** Give the special bricks *shape and material* identities that never rely on hue:
- **Explosive:** a dark casing with a pulsing core and hazard chevrons.
- **Prism:** clear faceted crystal with an internal rainbow caustic. No gold: it should look like the hook.
- **Phase:** a dashed outline with a shimmer while it is intangible.
- **Steel:** riveted, matt.

Then either keep glass to its rainbow as decoration only, or add a "brick symbols" accessibility option that draws a glyph on every non-glass brick.

#### F5. Terracotta Ceramic disappears into Pharoughs Tomb's sandstone — Medium · S · Problem
**Evidence.** In [`001-alice-tomb-t38.jpg`](images/001-alice-tomb-t38.jpg), the ceramic bricks (`#c8693c`) sit on an orange-ochre backdrop with an amber light shaft, and their edges dissolve. Glass bricks pop; ceramic doesn't.

**Player experience.** In the world with the busiest hazard, the most common brick is the hardest to read.

**Proposal.**
- Add a per-world brick rim light (WorldLighting already exists).
- Add a 15 to 25% darkening scrim on the backdrop *inside the ball area only*.

A darker tone for Ceramic alone would make it read as a different brick, so I'd avoid that.

#### F6. A white ball in white snow — Low · S · Polish
**Evidence.** In [`001-alice-frozen-t38.jpg`](images/001-alice-frozen-t38.jpg), three white balls (Multiball) fall through white snowflakes of a similar apparent size against pale ice.

**Proposal.**
- Thin the snow within about 2 units of a ball (Dust already pushes motes aside near the ball: `Dust.ts:598`).
- Give the ball a faint warm rim, or a short coloured trail, in snow and fog worlds.

---

### Loop and rules

#### L1. Scoring doesn't reward skill — Critical · M · Problem
**Evidence.**
- From `bench2/combo.test.ts`: 3 seeds × 70 levels, 12,234 bricks broken.
  - Multiplier when the brick broke: **75.7% at x1**, 15% at x2, and only 1.9% at x5 or more.
  - **53%** of paddle returns broke nothing. The mean was 0.92 breaks per return.
  - The clear bonus made up **81%** of all points (7.6 M bonus against 1.8 M from bricks).
- The rule: the combo resets on *every* paddle touch (`BallPhysics.ts:385`), and the multiplier steps every 4 breaks (`config.ts:105`). So x10 needs 36 breaks without touching the paddle, which only explosions, Fireball or Multiball can deliver.
- How to Play says "every 4 hits" (`UI.ts:132`). The rule actually counts bricks *destroyed*, not hits.

**Player experience.** The multiplier sits at x1. The skill shots that should be worth chasing (threading the ball behind a wall, setting off an explosive chain) earn little, while finishing a level at all earns everything. Score chasers have nothing to optimise, so there's no "one more run".

**Proposal: a skill-shaped score.**
- **Combo survives a return that breaks something.** A paddle return that breaks one or more bricks keeps the combo. A *whiff* (a return that breaks nothing) drops the multiplier by one step. Losing a ball resets it.
- **Points per return.** Breaking several bricks before the ball comes back adds +1 to the combo for each brick after the first (a "trickshot"), so getting behind the wall is rewarded.
- **A per-world clear bonus with par times.** Replace `1000 × (levelIndex + 1)` with `2,000 base + time bonus (par − t) × 50 + 1,500 for no ball lost`. Set par from the bench's 25th-percentile clear time.
- **Show it.** Fix the How to Play wording to "bricks", and make the HUD multiplier pulse at each step, with a "COMBO LOST" tick on a whiff.

Target: about 40% of points from the multiplier and about 30% from the clear bonus.

#### L2. The clear bonus scales with the world's position in the file list, and there is one global best — High · S · Problem
**Evidence.**
- `World.ts:428`: the bonus is `1000 * (levelIndex + 1)`, where `levelIndex` counts across the whole campaign. So Jungle Ruins 1 pays 61,000 and Outer Space 1 pays 1,000 (seen live: [`001-alice-jungle-clear.jpg`](images/001-alice-jungle-clear.jpg) goes from 3,220 to 65,320).
- Ball speed is also tied to position: `speedSteps` in `worlds.ts:31`.
- There is one best score key (`Storage.ts:15`).
- Median autopilot run scores: Volcanic 660k, Outer Space 159k.

**Player experience.** "Best" means "played a world near the end of the list". Reordering `index.json` changes every score and every ball speed.

**Proposal.**
- Make the bonus and the ball speed depend on the level within the world plus a per-world *difficulty tier* set in the world file (for example `"tier": 1..4`), not on the world's index.
- Store a best score per world and per level, plus per-world best times.

#### L3. The power-up picker is a ritual with little payoff — High · M · Problem
**Evidence.**
- It is shown before every level (`GameFlow.ts`, `beginLevel`), ten times per run.
- Drops are rare: a 6% chance per breakable brick, at most 4 per level and 2 falling at once (`config.ts:119–123`). The bench averaged **1.25 pickups per level**, and 25% of level plays collected **none**.
- Extra Life has weight 3 against 10 to 18 for the others (`powerUps.ts:127`). Picking it mostly *removes* drops, which makes it a trap card that the picker presents as an equal.
- The picker tells you nothing about the coming level (its hazard, or how many steel or armoured bricks it has).

**Player experience.** You make a decision every two minutes and rarely see its result. On the first run it is friction before you've touched the ball.

**Proposal.** Make the pick meaningful, and make it rarer:
1. **Pick per world, not per level.** Offer three picks at the start of the run, plus one swap at levels 4 and 7, as a small draft from four random cards.
2. **Picks become guarantees:** each picked kind drops at least once per level, from the 30% and 70% brick-cleared marks. Keep the random drops on top.
3. **Remove Extra Life from the picker.** Make it a reward instead (a no-miss clear, or every 100k).
4. **The first run skips the picker** for levels 1 and 2 and auto-equips Multiball, Expand and Barrier, then introduces the picker at level 3 with one line of copy.

#### L4. Hazards: the scarab is right; icicles start too hard, and wisps don't threaten — High · M · Problem
**Evidence.**
- **Icicles:** `ICICLE.waitMin/waitMax` = 3.5 to 7 s on a world's first level (`config.ts:141`). Each drop is aimed at the paddle and shoves it up to 3.2 units. Frozen loses 0.6 balls on L1, and autopilot runs won 0 of 10 (6 died on L1 or L2).
- **Wisps:** Verdant Hollow lost 0.0 balls in every play.
- **Snakes** (Jungle) sit at 0.2 to 0.9 losses per level. They are telegraphed by a slide-in on the rain warning ([`001-alice-jungle-t23.jpg`](images/001-alice-jungle-t23.jpg) shows them coiled at the floor corners). That's good.
- In [`001-alice-frozen-handsoff.jpg`](images/001-alice-frozen-handsoff.jpg), the painted icicles on the lintel and the live hazard icicles look the same.

**Player experience.**
- *Icicles:* a punishment on the very first level of the world, before you've learnt the warning glint. You can't tell which icicles are live.
- *Wisps:* a mood, not a threat.
- *Scarabs:* a puzzle you solve with your paddle, which is great.

**Proposal.**
- **Icicles:** waits of 9 to 14 s on L1 down to 3.5 to 6 s on L10, `maxFalling` [1, 2]. Give live icicles a faint cold rim light so they read against the painted ones. Cue the first drop of the world with a slow-motion glint.
- **Wisps:** let a wisp that the ball passes through *steal* the ball's light (−1 combo step) or *gift* a guided bounce. Give them a decision, not just a deflection.
- **Teaching rule for every hazard world:** L1 introduces the hazard alone, and from L2 it pairs with bricks.

#### L5. Three worlds have no hazard, and two have no ambience or music — High · M · Problem
**Evidence.**
- Sunken Citadel and Volcanic Forge have no `hazard`, no `ambience` and no `music` (the world-file dump; they default to the Space track, `campaign.ts:121`).
- Outer Space has stardust but no hazard.
- All three show 0.0 balls lost per level.

**Player experience.** They play like a different, older game: pretty but toothless. Sunken Citadel is also the shortest world (its run is 12 to 16 min).

**Proposal.** Give each world one signature twist; they could reuse existing systems:
- **Sunken Citadel:** currents. The ambience's action pulse bends the ball's path sideways, like a wisp field across a horizontal band. Also a water track.
- **Volcanic Forge:** eruptions on the dust pulse. A lava "ember" falls like an icicle but leaves a burning patch the paddle must avoid for 3 s. Also a forge track.
- **Outer Space:** gravity wells or a drifting asteroid that deflects the ball. Keep it the gentlest world, as the tutorial world.

#### L6. Refrakt is a great reward with poor placement — see V3 — Medium · S · Opportunity
**Evidence.** Refrakt lasts 9 s (`config.ts:366`), shatters any brick in one hit and splashes 1 damage to each orthogonal neighbour. In Sunken Citadel 1 ([`001-alice-sunken-clear.jpg`](images/001-alice-sunken-clear.jpg)), one Refrakt cleared the whole glass ring in 8 s of game time.

**Proposal.** Keep it. Add one skill wrinkle: every brick shattered *during* Refrakt adds +0.4 s, up to 15 s. Refrakt then becomes something you *steer* to extend, and it starts building score under L1's combo rules.

---

### Levels and pacing

#### V1. The end-of-level chase — Critical · M · Problem
**Evidence.**
- Section 3: the last 10% of bricks take 31% of level time, and 3 or fewer bricks remain for 22% of it.
- Gaps of 80 to 120 s with no brick broken (Outer Space 1, seed 5: 94 s; Jungle 7, seed 44444: 119 s).
- Outer Space 10 spends 126 s on its last 10% of bricks (47% of the level). Frozen 9 spends 132 s (45%).

**Player experience.** The player stops playing and starts waiting. The tension of a near-clear turns into tedium, and it's where a streamer's chat says "just hit it".

**Proposal.** Layer these, from cheapest:
1. **Last-bricks assist.** When 3 or fewer breakable bricks remain and 8 s pass without a break, the remaining bricks pulse. The *next* paddle return gives the ball a gentle seek, using the wisp deflection code turned around: up to 0.6 rad per pass towards the nearest remaining brick. This is invisible to skilled play and a lifeline for everyone else.
2. **The final brick is a moment.** Breaking the last brick triggers a 0.25 s slow-motion with a zoom punch. That turns the end into a payoff instead of a sigh.
3. **A layout rule** (V2): no lone bricks in corners or in pockets reachable only at shallow angles.
4. **A time-based clear bonus** (L1) makes speed the player's own goal.

Success metric on the bench: last 10% of bricks under 18% of level time, and no gap over 40 s.

#### V2. Within-world curves rise by brick count and HP, not by new demands; Sunken Citadel is flat — High · M · Problem
**Evidence.**
- Bricks per minute is roughly constant within each world, while brick counts go from 25 to about 90 and clear times double.
- Late levels are walls of Armoured bricks: Frozen 10 and Jungle 10 have 76 Armoured, about 230 hits. Volcanic 10 has 66.
- Sunken Citadel: L5 has 21 bricks (44 s) and L10 has 26 (59 s).

**Player experience.** "Harder" means "longer". By L8 the player is grinding HP, not reading a new puzzle.

**Proposal.**
- Build each world on a ladder of **one new idea per level** (for example "Explosive chains", "Phase timing", "Steel cage with one gap"), with brick count capped at about 70 and Armoured at about 35% of breakable bricks.
- Target clear times of 60 to 90 s for L1–3 and 120 to 150 s for L8–10. Make L10 a *set-piece*, not the biggest block.
- Rebuild Sunken L5 and L10 as real mid-point and finale levels.

Sketch for a "cage" level: a Prism behind steel, reachable through one gap or by an explosive.
```
.............
.............
...SSS.SSS...
...S22222S...
...S2XPX2S...
...S22222S...
...SSSSSSS...
.33.......33.
.3311111113 3   (illustrative; keep 13 chars)
.............
```

#### V3. Prism placement gives Refrakt away in the first second, or wastes it at the end — Medium · S · Problem
**Evidence.**
- At the start: in Verdant Hollow 5 the prism is in the bottom row (row 9), and Refrakt fired at **0:01** ([`001-alice-verdant-refrakt1.jpg`](images/001-alice-verdant-refrakt1.jpg)). In Sunken Citadel 4 the prism is in the bottom row (row 10) and it fired at **0:00** ([`001-alice-sunken4-refrakt1.jpg`](images/001-alice-sunken4-refrakt1.jpg); the file is mislabelled, see Method). Volcanic 4, Verdant 4, Jungle 4 and Sunken 1 also put prisms on or near the first line of contact.
- At the end: in Outer Space 4 the prism is ringed by Ceramic, and Refrakt fired at 2:37 with one brick left ([`001-alice-space-refrakt2-after.jpg`](images/001-alice-space-refrakt2-after.jpg)).

**Player experience.** The game's best moment is either free and early, before the player has earned it, or a light show over an empty field.

**Proposal.** An authoring rule, checked in the editor: a prism sits behind at least one layer and is reachable by about the middle of the level, with at least 40% of bricks still standing *around* it. Add an editor warning: "Prism exposed on the first row" or "Prism reachable only after 80% cleared" (a static reachability estimate is enough).

#### V4. Duplicated layouts across worlds — Medium · M · Problem
**Evidence.** I compared all 70 layouts cell by cell:
- **Jungle Ruins 10 "The Lost Sanctum" is identical to Frozen Sanctuary 10 "The Eternal Sanctum"** (0 cells differ).
- Jungle 9 differs from Frozen 8 by 3 cells.
- Jungle 8 and Frozen 7: 14 cells. Jungle 4 and Frozen 4: 15 cells. Jungle 3 and Frozen 3: 18 cells.
- Outer Space 1 and Verdant 1 differ by 8 cells.

**Player experience.** Players notice duplicates, especially in a finale. In Steam reviews they read as padding.

**Proposal.** Rebuild Jungle 3, 4, 8, 9 and 10 around the snakes: lanes that keep the paddle near the centre, where snakes can't reach, and side pockets that tempt it to the edges. Add a duplicate check to the world validator (warn when two levels differ by fewer than 15 cells).

#### V5. Layouts are symmetric blobs, with few lanes, pockets or "breakthrough" moments — Medium · M · Opportunity
**Evidence.**
- Rows 0 and 1 are empty in 69 of 70 levels. Volcanic 1 is the only exception (it puts bricks in row 1).
- Nearly every layout is mirror-symmetric with a central mass.
- Few levels create the genre's best moment: getting the ball *above* the wall and letting it rattle (Outer Space 9 "Armada" and Verdant 9 "Wildfire" come close with their full-width Armoured bands).

**Proposal.**
- Each world gets at least two "breach" levels: a full-width band with a single weak point, and a reward chamber above it (Explosives or a Prism, as V2's sketch).
- Use the top rows for those chambers.
- Add two asymmetric levels per world to vary aiming.
- The scoring in L1 (multi-break returns) will make these levels the ones players talk about.

---

### Replayability and structure

#### R1. A lost run costs up to 30 minutes and leaves nothing — High · M · Problem
**Evidence.**
- A run is one world's ten levels (`campaign.ts:132`). "Try again" restarts at level 1.
- Autopilot runs last 12 to 34 game minutes.
- There are no checkpoints, no level select (`?level` is a developer flag) and no progress save.

**Player experience.** Dying on Frozen 7 means replaying six levels you've already beaten. Casual players quit; score players never reach the interesting levels.

**Proposal.** Two modes:
- **Campaign:** levels unlock as you clear them. You can start any unlocked level, with per-level stars and best scores.
- **Arcade run:** the current ten-level run, no continues, with a leaderboard. On game over, show "Continue from level N with score reset to 0" for campaign progress.

#### R2. No goals or meta-progression — High · M · Opportunity
**Evidence.** There is one number stored (`Storage.ts:15`). The results screen shows the score, the level reached and the longest combo ([`001-alice-gameover.jpg`](images/001-alice-gameover.jpg)). Nothing unlocks; every world is open from the start ([`001-alice-menu.jpg`](images/001-alice-menu.jpg)).

**Proposal.**
- **Per-level 3 stars:** clear, beat par time, no ball lost.
- **World medals** for the total.
- **Unlocks:** worlds open by star count (with an "unlock all" option for players who don't want the gate), plus cosmetic paddle and ball skins tied to medals. Refrakt colour variants are an obvious, cheap and desirable reward.
- **Steam achievements** fall out of these (see M2).

#### R3. A daily seeded run is nearly free — High · M · Opportunity
**Evidence.** The `World` is deterministic for a seed and an input stream (`World.ts`, class doc). Hazards, ambience and drops use separate seeded streams. The GameFlow already takes a seed port.

**Proposal.**
- **Daily Prism:** one seeded run of 5 levels drawn from all worlds, with fixed power-up picks, one attempt for the leaderboard and unlimited practice.
- Store the input stream for **ghost replays**. Replays also give you anti-cheat validation for free.
- Cost: about 2 to 3 weeks with the Steamworks leaderboard API.
- What it adds to the hook: a reason to open the game every day.

#### R4. An Endless "Gauntlet" — Medium · M · Opportunity
**Proposal.** Shuffle all 70 levels in tier order, carry lives over, and give an extra life every 3 clears. Hazards stack as you go deeper. It uses only existing content and gives score chasers a long-form mode. Cost: about 1 week.

#### R5. The editor as a Workshop pillar — High · L · Opportunity
**Evidence.** The editor covers levels, arena polygons, ambience cycles, hazard placement, lighting and backdrop upload ([`001-alice-editor.jpg`](images/001-alice-editor.jpg), `editor/README.md`). It ships in the desktop build and saves to the player's profile (`deploy/worlds.mjs`).

**Player experience.** Brick-breaker fans love making levels. A painted-backdrop world plus a hazard is a *shareable thing*.

**Proposal.**
- Steam Workshop upload and download of world JSON (backgrounds are already embedded).
- An in-game "Community worlds" browser.
- "Test level" already exists. Add a "Publish" check that runs the bench's autopilot to reject worlds that can't be cleared.
- Cost: L (Steamworks UGC, moderation, file size limits; worlds are 185–300 kB).
- It is the strongest long-tail feature you could have, so design for it now even if it ships after launch.

---

### Onboarding and presentation

#### O1. How to Play is a static legend; the game never teaches in context — High · M · Problem
**Evidence.**
- `UI.ts:120–150` covers controls, scoring and a brick and power-up legend. It says nothing about hazards, the picker, the ambience cycle's warning-action rhythm, or how to remove a scarab.
- "Every 4 hits" is inaccurate (L1).
- Outer Space 1 is 25 plain glass bricks with nothing to learn ([`001-alice-first-miss.jpg`](images/001-alice-first-miss.jpg)).

**Proposal.**
- **First-encounter callouts:** a 1.5 s label beside the brick, freezing play only the first time ever. For example: "PRISM: break it to Refrakt", "STEEL: only explosions break it", and "SCARAB: return the ball onto it to crush it".
- Make Outer Space 1–3 the tutorial: L1 aiming, L2 Ceramic and the combo, L3 the first Prism in a fair spot.
- Each hazard world's L1 opens with a 3 s staged demonstration of the hazard.

#### O2. The menu offers seven equal doors with no sense of order or difficulty — Medium · S · Problem
**Evidence.** In [`001-alice-menu.jpg`](images/001-alice-menu.jpg) the world buttons wrap onto two rows, all equal, with "Best 0". Frozen Sanctuary, by far the hardest world by measurement, sits fourth in the list. The attract mode's bricks run behind the logo and buttons.

**Proposal.**
- Replace the buttons with a world carousel: backdrop thumbnail, difficulty pips, hazard icon, stars earned and best score.
- Order the worlds by tier: Outer Space, Verdant Hollow, Sunken Citadel, Pharoughs Tomb, Volcanic Forge, Jungle Ruins, Frozen Sanctuary.
- Dim the attract field by 40% behind the menu.

#### O3. Level clear and game over give little feedback — Medium · S · Polish
**Evidence.**
- "LEVEL CLEAR / BONUS +4,750" is drawn over a ball that keeps bouncing ([`001-alice-space-clear.jpg`](images/001-alice-space-clear.jpg)), then the picker appears.
- Game over shows only the score, the level reached and the longest combo ([`001-alice-gameover.jpg`](images/001-alice-gameover.jpg)).
- The copy is space-themed in every world ("Signal lost", "Spectrum restored", `UI.ts:192, 201`).

**Proposal.**
- **A 2 s tally:** bricks, time against par, no-miss bonus, stars popping in, each with a sound.
- **Game over:** "Lost on Frozen 3 'Crystal Bridge' to an icicle", plus "Best on this level" and a "Retry level" button (R1).
- Per-world end titles: "The ice holds" or "The sanctum endures" for a loss, "The forge sings" for a win.

#### O4. Few accessibility options — High · M · Problem
**Evidence.**
- Settings has music, effects, ambience, graphics quality and screen shake only (`UI.ts:152–166`).
- There is no gamepad code in `src/`, no key remapping and no speed assist.
- Brick identity relies on hue (F4).
- The Refrakt full-screen burst is intense ([`001-alice-space-refrakt1.jpg`](images/001-alice-space-refrakt1.jpg)), and there is no "reduce flashing" option.
- On the plus side, reduced motion is honoured for shake (`GameView.ts:126`).

**Proposal.** Add:
- colour-blind brick symbols;
- ball speed 80, 90 or 100% (assist; it doesn't count towards leaderboards);
- reduce flashing (the Refrakt burst at 30% opacity);
- key remapping and paddle sensitivity;
- a fullscreen toggle;
- hazard intensity (off, low, normal).

#### O5. Audio: two worlds without their own track — Medium · M · Problem
**Evidence.** Sunken Citadel and Volcanic Forge have no `music` and fall back to "space" (`campaign.ts:121`). The other five tracks are distinct and in A minor so the combo pitches fit (`musicTracks.ts`). That's an excellent system.

**Proposal.** Add "abyss" (ambient pads and sonar pings) and "forge" (anvil percussion) tracks. Let the music's intensity follow the multiplier more strongly (today it takes `0.02 × combo`, `GameFlow.ts`, `musicIntensity`), so a high multiplier *sounds* like a high multiplier.

---

### Market and Steam

#### M1. The hook is real, but the marketing has to lead with it — High · S · Opportunity
**Evidence.** Refrakt ([`001-alice-space-refrakt1.jpg`](images/001-alice-space-refrakt1.jpg)), the painted worlds ([`001-alice-jungle-t23.jpg`](images/001-alice-jungle-t23.jpg), [`001-alice-tomb-t38.jpg`](images/001-alice-tomb-t38.jpg), [`001-alice-frozen-t38.jpg`](images/001-alice-frozen-t38.jpg)) and the scarab tilt ([`001-alice-tomb-t38.jpg`](images/001-alice-tomb-t38.jpg)).

**Proposal.**
- **Capsule and first GIF:** a ball breaking a prism and becoming a spectrum, tearing a path through a painted temple, with a scarab riding the paddle.
- **Tagline:** "Split the light. Shatter everything." (already the menu tagline, and good).
- **Differentiators to state on the store page:**
  1. light-based power fantasy (Refrakt);
  2. hand-painted living worlds whose hazards react to weather cycles;
  3. a full world editor with Workshop support (when R5 lands).
- **Competitors to position against:** Shatter (physics feel), Breakout Recharged (arcade modes), Arkanoid: Eternal Battle (competitive), Wizorb (RPG twist).

  Refrakt wins on look and spectacle. It has to match their modes and score depth (L1, R3, R4).

#### M2. Steam basics are missing — Critical · M · Problem
**Evidence.**
- No gamepad support anywhere in `src/`.
- Progress and settings live in `localStorage` (`Storage.ts`), so there is no cloud save.
- No achievements, no Steamworks integration and no per-world statistics.

**Player experience.** On Steam Deck, the game needs the trackpad or a community layout. Reviewers will mark it down on day one.

**Proposal.**
- **Gamepad:** an analog stick with acceleration (the stick sets paddle velocity up to `keySpeed` 32, with a 1.6× speed button), A to launch, Start to pause, plus full menu and picker navigation (the picker already has arrow keys).
- **Steam Deck:** verify the 1280×800 layout. The HUD fits, but the world buttons wrap.
- **Saves:** move progress and settings into a save file under the Electron profile, with Steam Cloud.
- **Achievements:** about 30. For example: per world, all three stars; "Refrakt chain" (break 3 prisms within one Refrakt); "Untouched" (clear a level without the paddle touching the ball twice); "Exterminator" (crush 50 scarabs).
- Cost: about 3 to 4 weeks in total.

#### M3. Content volume and honesty — High · M · Problem
**Evidence.**
- 7 worlds and 70 levels on paper.
- About 6 levels are near-duplicates (V4).
- Two worlds lack their own audio and an identity (L5, O5), and three lack a hazard.

**Proposal.** Launch with the 7 worlds *finished* (an identity for each, duplicates rebuilt), plus the Daily and Gauntlet modes. That is roughly 6 to 8 hours of campaign with stars, plus indefinite daily play. Hold back an 8th world as a free post-launch update to drive a news cycle.

#### M4. The first five minutes, through a streamer's eyes — High · S · Problem
**Evidence.** Menu → picker with 8 cards before touching the ball ([`001-alice-loadout-empty.jpg`](images/001-alice-loadout-empty.jpg)) → a slow Outer Space 1 (127 s mean, 14 bricks/min, 32 s chasing the last 3 bricks) → picker again → Outer Space 2. The first Refrakt arrives at level 4, after about 6 minutes, and in that level it fires with one brick left.

**Player experience.** By the time the hook appears, a viewer has seen four minutes of a pretty but ordinary brick-breaker.

**Proposal.** Restructure the first five minutes:
- L1 is about 45 s with fast aiming;
- L2 shows a combo chain off an Explosive;
- **L3 puts a Prism behind one layer**, so Refrakt fires at about 0:30, by minute 3 of the session.

Skip the picker until L3 (L3 in Loop and rules), and add the last-bricks assist (V1).

#### M5. Price and launch shape — Medium · S · Opportunity
**Proposal.**
- **Price:** USD 9.99 at a full launch, or 7.99 in Early Access. Brick-breakers above $15 need far more content and modes than this has.
- **Demo:** Outer Space 1–5 plus Pharoughs Tomb 1–3 (the scarab sells it), for a Steam Next Fest.
- **Early Access** is a good fit, given the editor and Workshop roadmap.

---

## 5. The Steam plan

Ordered by impact on fun and sales per unit of effort:

| # | Change | Findings | Effort | Why |
|---|---|---|---|---|
| 1 | Skill-shaped scoring: the combo survives productive returns, whiffs cost a step, per-world par-time bonus, per-world bests | L1, L2 | M | Without it there is no score chasing, no leaderboard and no "one more run" |
| 2 | Last-bricks assist and a final-brick moment | V1 | S–M | Removes the worst 20–30% of every level |
| 3 | Gamepad, Steam Deck layout, save file and Steam Cloud | M2 | M | Table stakes; reviews punish their absence |
| 4 | Campaign with per-level unlocks, stars, retry level; plus Arcade run | R1, R2, O3 | M | Turns a 30-minute all-or-nothing run into progress |
| 5 | Shape and material identities for the special bricks, plus a symbols option | F4, F5, O4 | M | Readability and accessibility, and it protects the art |
| 6 | Give Sunken Citadel and Volcanic Forge a hazard, ambience and music; give Outer Space a gentle twist; reorder worlds by tier | L5, O2, O5 | M–L | Every world should feel like the same game at its best |
| 7 | Rework levels: one idea per level, breach chambers, prism placement rule, rebuild the duplicates, fix Sunken L5 and L10 | V2–V5 | M | Content quality is what reviewers sample |
| 8 | Daily Prism seeded run with leaderboard and ghosts | R3 | M | Cheap retention, built on the deterministic sim |
| 9 | Refrakt pacing (full show once, short re-triggers) and a first five minutes that reaches Refrakt by minute 3 | F1, M4, L6 | S | Puts the hook in front of every viewer, quickly |
| 10 | Picker rework (draft per world, guaranteed drops, no Extra Life card, skipped on the first run) | L3 | M | Makes a choice that matters; removes friction |
| 11 | Achievements (~30), accessibility options, first-encounter callouts | M2, O4, O1 | M | Store-page checklist and onboarding |
| 12 | Hazard tuning: icicle ramp, live icicles readable, wisps with stakes | L4, F6 | S | Fairness in the hardest world |

**Launch scope.**
- **In:**
  - 7 finished worlds, 70 levels with duplicates rebuilt;
  - Campaign (stars and unlocks), Arcade run, Daily Prism and Gauntlet;
  - gamepad, Deck and cloud saves;
  - ~30 achievements;
  - accessibility options;
  - the world editor as a local tool, clearly labelled "Creator mode (beta)".
- **Cut, or hold for later:** online level sharing inside the game (until Workshop), RPG or upgrade meta, versus or co-op modes, a fifth power-up slot.
- **After launch:**
  1. Steam Workshop (R5) as the headline 1.1 update;
  2. an 8th world;
  3. weekly community-world spotlights in the Daily rotation;
  4. paddle and Refrakt cosmetics.

---

## 6. Method

**What I read:**
- `src/gameplay/config.ts` and `src/gameplay/powerups/` (`powerUps.ts`, `PowerUpSystem.ts`);
- `World.ts`, `BallPhysics.ts`, `BrickField.ts` and `PaddleDriver.ts`;
- `AmbienceClock.ts`, the wisp settings, and `src/app/GameFlow.ts`, `UI.ts`, `Storage.ts` and `launchOptions.ts`;
- `src/content/` (`campaign.ts`, `worlds.ts`, `levels.ts`, `musicTracks.ts`);
- the effects hooks in `GameView.ts` and `BrickFx.ts`, and the event list in `AudioDirector.ts`;
- `editor/README.md`, `deploy/` (file list and `worlds.mjs`), and the opening of Bob's review 003, for context only.

I dumped every shipped world's levels, hazards, ambience cycles and cues with a one-off `node -e` script, and compared all 70 layouts cell by cell for duplicates.

**Measurement** (Vitest, headless simulation, no browser), with every scratch file in the scratch directory:
- `bench/curves.test.ts`: 7 worlds × 10 levels × 10 seeds, autopilot via `PaddleDriver(world, …, true)`, all power-up kinds, lives topped up, 600 s cap. It records clear time, balls lost, bricks/min, time with 3 or 5 or 10% or fewer remaining, longest gap without a break, Refrakt count and pickups. Output: `curves.json`.
- `bench/runs.test.ts`: 7 worlds × 10 seeds, whole ten-level runs with real lives. Output: `runs.json`.
- `bench2/combo.test.ts`: 70 levels × 3 seeds. It records the multiplier when each brick broke, breaks per paddle return, the share of points from the clear bonus, and break causes. Output: `combo.json`.
- Commands, from the repo root:
  - `ALICE_OUT=<scratch>/curves.json ALICE_RUNS=<scratch>/runs.json npx vitest run --root C:/Projects/Games/refrakt --dir <scratch>/bench` (54 s)
  - `npx vitest run --root C:/Projects/Games/refrakt --dir <scratch>/bench2` (25 s)
- The tables were summarised with `node -e` over the JSON.
- Caveat: the autopilot follows the most threatening ball with a sine wobble, never aims and never dodges. It shows relative difficulty and pacing, not absolute.

**Playing** (headless Chrome via `tools/smoke-browser.mjs`, 1600×900, a new profile folder for each launch):
- Dev server: `npx vite --port 5201 --strictPort`, in the background. Stopped at the end with `taskkill //PID 6788 //F`.
- `play1.mjs`: menu, How to Play, settings, picker (empty and picked), level start, first play. Its hands-off game over timed out: at "high" quality, headless rendering ran at 1–2 fps (GPU about 600 ms per frame).
- `play2.mjs <world>`: switches the graphics quality to Low through localStorage, then `?autopilot&debug=0&level=N`. It takes a screenshot every ~15 game seconds (waiting on the HUD clock), at each "REFRAKT" popup, and at "LEVEL CLEAR".
  - Levels played: Outer Space 4, Verdant Hollow 5, Pharoughs Tomb 4, Frozen 3, Sunken Citadel 1, Sunken Citadel 4 and Jungle Ruins 1.
  - **Mislabelled files:** the files tagged `volcanic-*` are actually **Sunken Citadel 4** ("Crystal Offerings"), because `?level=44` is 1-based. I have no in-browser shots of Volcanic Forge. Its findings rest on the bench and the level data.
  - The `*-refrakt2*` shots are the same Refrakt event as `*-refrakt1*`, because the popup was still on screen.
- `play3.mjs`: Frozen Sanctuary hands-off game over, restart (the picker keeps the last picks), and the editor. No page errors (`errors []`).

**Screenshots:** the 24 cited in this review are in the appendix and in `reviews/images/` (`001-alice-*.jpg`). The two taken in Sunken Citadel 4 were labelled `volcanic-*` in scratch.

**Scratch files** (all under `C:\Users\conor\AppData\Local\Temp\claude\4024bdf407e702f6\ca298ecf-e8d0-4ed3-b825-ae761f26f75b\scratchpad\alice-001\`):
- `bench\curves.test.ts`, `bench\runs.test.ts`, `bench2\combo.test.ts`
- `curves.json`, `runs.json`, `combo.json`
- `bench.log`, `bench2.log`
- `play1.mjs`, `play2.mjs`, `play3.mjs`
- `play1.log`, `play2-space.log`, `play2-rest.log`, `play3.log`, `vite.log`
- `shots\` (75 PNGs)
- the browser profile folders `profile-play1`, `profile-<world>-<timestamp>` and `profile-play3-<timestamp>`

**Clean-up:** the dev server is stopped (PID 6788). `git status --short` shows only `?? reviews/alice-review-prompt.md`, as at the start. HEAD is still `61cc1da`. No repository files were created, changed or deleted.

---

## 7. Appendix: screenshots

<div class="gallery">
<figure><img src="images/001-alice-menu.jpg" alt="Main menu: seven equal world buttons, attract mode behind"><figcaption><code>001-alice-menu.jpg</code>: Main menu: seven equal world buttons, attract mode behind</figcaption></figure>
<figure><img src="images/001-alice-howto.jpg" alt="How to Play"><figcaption><code>001-alice-howto.jpg</code>: How to Play</figcaption></figure>
<figure><img src="images/001-alice-loadout-empty.jpg" alt="Power-up picker before level 1, nothing picked"><figcaption><code>001-alice-loadout-empty.jpg</code>: Power-up picker before level 1, nothing picked</figcaption></figure>
<figure><img src="images/001-alice-loadout-picked.jpg" alt="Power-up picker, three picked"><figcaption><code>001-alice-loadout-picked.jpg</code>: Power-up picker, three picked</figcaption></figure>
<figure><img src="images/001-alice-level-start.jpg" alt="Outer Space 1 opening banner"><figcaption><code>001-alice-level-start.jpg</code>: Outer Space 1 opening banner</figcaption></figure>
<figure><img src="images/001-alice-first-miss.jpg" alt="Outer Space 1 in play"><figcaption><code>001-alice-first-miss.jpg</code>: Outer Space 1 in play</figcaption></figure>
<figure><img src="images/001-alice-space-t38.jpg" alt="Outer Space 4 at 0:38"><figcaption><code>001-alice-space-t38.jpg</code>: Outer Space 4 at 0:38</figcaption></figure>
<figure><img src="images/001-alice-space-refrakt1.jpg" alt="Outer Space 4: Refrakt fires"><figcaption><code>001-alice-space-refrakt1.jpg</code>: Outer Space 4: Refrakt fires</figcaption></figure>
<figure><img src="images/001-alice-space-refrakt2-after.jpg" alt="Outer Space 4 after Refrakt, one brick left"><figcaption><code>001-alice-space-refrakt2-after.jpg</code>: Outer Space 4 after Refrakt, one brick left</figcaption></figure>
<figure><img src="images/001-alice-space-clear.jpg" alt="Outer Space 4 level clear"><figcaption><code>001-alice-space-clear.jpg</code>: Outer Space 4 level clear</figcaption></figure>
<figure><img src="images/001-alice-jungle-t23.jpg" alt="Jungle Ruins 1 at 0:23: snakes coiled at the floor corners"><figcaption><code>001-alice-jungle-t23.jpg</code>: Jungle Ruins 1 at 0:23: snakes coiled at the floor corners</figcaption></figure>
<figure><img src="images/001-alice-jungle-t53.jpg" alt="Jungle Ruins 1 at 0:53"><figcaption><code>001-alice-jungle-t53.jpg</code>: Jungle Ruins 1 at 0:53</figcaption></figure>
<figure><img src="images/001-alice-jungle-clear.jpg" alt="Jungle Ruins 1 clear: a 61,000 bonus on level 1"><figcaption><code>001-alice-jungle-clear.jpg</code>: Jungle Ruins 1 clear: a 61,000 bonus on level 1</figcaption></figure>
<figure><img src="images/001-alice-tomb-t38.jpg" alt="Pharoughs Tomb 4 at 0:38: a scarab tilts the paddle"><figcaption><code>001-alice-tomb-t38.jpg</code>: Pharoughs Tomb 4 at 0:38: a scarab tilts the paddle</figcaption></figure>
<figure><img src="images/001-alice-tomb-refrakt2-after.jpg" alt="Pharoughs Tomb 4 after Refrakt"><figcaption><code>001-alice-tomb-refrakt2-after.jpg</code>: Pharoughs Tomb 4 after Refrakt</figcaption></figure>
<figure><img src="images/001-alice-frozen-t38.jpg" alt="Frozen Sanctuary 3 at 0:38: white balls in white snow"><figcaption><code>001-alice-frozen-t38.jpg</code>: Frozen Sanctuary 3 at 0:38: white balls in white snow</figcaption></figure>
<figure><img src="images/001-alice-frozen-handsoff.jpg" alt="Frozen Sanctuary: painted and live icicles look alike"><figcaption><code>001-alice-frozen-handsoff.jpg</code>: Frozen Sanctuary: painted and live icicles look alike</figcaption></figure>
<figure><img src="images/001-alice-verdant-t8.jpg" alt="Verdant Hollow 5 at 0:08"><figcaption><code>001-alice-verdant-t8.jpg</code>: Verdant Hollow 5 at 0:08</figcaption></figure>
<figure><img src="images/001-alice-verdant-refrakt1.jpg" alt="Verdant Hollow 5: Refrakt at 0:01 from a bottom-row Prism"><figcaption><code>001-alice-verdant-refrakt1.jpg</code>: Verdant Hollow 5: Refrakt at 0:01 from a bottom-row Prism</figcaption></figure>
<figure><img src="images/001-alice-sunken4-t53.jpg" alt="Sunken Citadel 4 at 0:53: Explosive beside red and orange glass"><figcaption><code>001-alice-sunken4-t53.jpg</code>: Sunken Citadel 4 at 0:53: Explosive beside red and orange glass</figcaption></figure>
<figure><img src="images/001-alice-sunken4-refrakt1.jpg" alt="Sunken Citadel 4: Refrakt at 0:00"><figcaption><code>001-alice-sunken4-refrakt1.jpg</code>: Sunken Citadel 4: Refrakt at 0:00</figcaption></figure>
<figure><img src="images/001-alice-sunken-clear.jpg" alt="Sunken Citadel 1 clear after one Refrakt"><figcaption><code>001-alice-sunken-clear.jpg</code>: Sunken Citadel 1 clear after one Refrakt</figcaption></figure>
<figure><img src="images/001-alice-gameover.jpg" alt="Game over (Frozen Sanctuary)"><figcaption><code>001-alice-gameover.jpg</code>: Game over (Frozen Sanctuary)</figcaption></figure>
<figure><img src="images/001-alice-editor.jpg" alt="The world editor"><figcaption><code>001-alice-editor.jpg</code>: The world editor</figcaption></figure>
</div>
