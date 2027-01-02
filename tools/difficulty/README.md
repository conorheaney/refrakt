# Verdant Hollow difficulty simulation

From the repository root, `npm run measure:verdant` runs the five conditions in separate workers. It writes the input world and individual outcomes to `.tmp/verdant-personal-runs.json` when a local profile exists and `.tmp/verdant-runs.json` otherwise. Use `npm run measure:verdant -- --publish` to refresh the editor archive and [playtest page](../../reviews/verdant-hollow-playtest.html) using the shared defaults. A quick run with `npm run measure:verdant -- 2` uses two seeds per skill and updates only the scratch file.

## Personal Intermediate calibration

1. With the built game running through `npm run preview` at `http://localhost:4173/`, run `npm run calibrate:verdant` in another terminal. It adds a separate calibration page to the existing preview and starts a loopback listener on port 4174.
2. Visit [the calibration game](http://localhost:4173/calibrate.html?level=16). Play Verdant Hollow as usual. The status in the bottom left counts paddle returns and qualifying corrections.
3. Use **Finish** when the status reads **Ready**. The listener shuts down after confirming the result. A new measurement run uses the saved Intermediate timing. Use `npm run measure:verdant -- --defaults` for the original profile.

The calibration build samples the ball and paddle inside the game. It sends counts and response intervals to the local listener, which writes the latest session to `.tmp/medium-session.json` and an accepted profile to `.tmp/intermediate.json`. Both files are local and ignored by Git. There is no screen capture. The normal game build excludes the observer.

The estimate measures **effective paddle correction time** in game time. It includes deliberate waiting, input smoothing and any game timing effects. A single ball must change course with over 450 ms left to a predicted reachable landing outside the paddle's coverage. The paddle must not already be moving appreciably towards the new landing. Movement of more than 0.16 game units in that direction after 75–650 ms qualifies. Pauses, multiball and held balls interrupt observations.

At least 12 qualifying samples are required. Every third sample is reserved to check the estimate. The other samples' median is blended with the previous delay, giving the previous setting the weight of eight observations. The candidate is bounded to 100–450 ms. The two medians must agree within 100 ms and mean absolute error on held-out samples must improve by over 4 ms to change the value. The other skills, aim error, strategy, lapse rates and fatigue parameters stay unchanged. Natural play alone does not establish a player's intended target or why a correction was late.

With 18 or more samples, a separate check estimates variation around the baseline. Each of three interleaved splits uses two thirds of the samples to estimate a uniform half-width of one median absolute deviation, bounded to keep responses within 75–650 ms. The candidate must improve the continuous ranked probability score by over 4 ms on each remaining third, holding the previous delay constant. This score measures how well the distribution matches observed times. One session gives a provisional estimate. Test it on another session before drawing conclusions about play across levels.

The simulator draws one offset per incoming ball approach from a separate seeded random stream. The offset stays fixed during tracking and resets on departure. Serves use the baseline and the instant condition skips both delay and variation.

## What changes between runs

The runner uses the game's World at 120 Hz. Each level starts independently with normal lives, a full clock and as many picks as the level allows: the level's own `simulationPicks`, then the first of Barrier, Magnet, Multiball and Fireball. Levels that drop an Extra Life or a Slow of their own do so here too. There are no time purchases. The 41 seed values are repeated across skills and conditions so each comparison starts with matched randomness. Once inputs diverge, individual events can diverge too. There are 615 attempts per skill per condition and 9,225 in total.

The player observes the ball and visible solid targets 30 times per second. It tracks the ball, projects a straight-line intercept as it approaches the paddle, then chooses a return angle. The paddle follows the game's speed and movement constraints. No renderer is running, so the player can read positions precisely even during fog.

These parameters in [player.ts](player.ts) are adjustable design assumptions. They have not been calibrated against human play.

| Profile | Response delay | Aim error | Special brick priority | Lapse rate per attentive minute |
|---|---:|---:|---:|---:|
| Beginner | 300 ms | ±8° | 25% | 3 |
| Intermediate | 220 ms | ±5° | 65% | 2 |
| Expert | 150 ms | ±2.5° | 100% | 1 |

Delay applies to the whole command, including serves, rounded to the closest simulation tick. Priority scales the bonus for aiming at explosives and prisms. A concentration lapse skips observations for a random 0.3–0.7 seconds. Previously queued movements still take effect. Aim and attention use separate random streams.

| Condition | Interpretation |
|---|---|
| Instant, no lapses | Baseline with profile aim and strategy, no added response delay |
| No lapses | Adds the profile's response delay |
| Fresh | Adds concentration lapses at the baseline rate |
| After 15 min | Starts with 15 minutes of assumed prior play and increases fatigue with live play time |
| Fresh, no wisps | Uses Fresh inputs with the wisp system disabled and the fog clock running |

The fatigue factor is minutes of prior and current play divided by 20, capped at 1. At full fatigue, delay increases by 90 ms, aim error by 50% and lapse rate by 100%. The 15-minute condition starts at 75% of these increases. It models one level at a given point in a session. Lives, rewards and individual player history do not carry over.

## Reading the results

The editor simulates only the Intermediate profile, Fresh and with no wisps, and its scores use that alone. So does the report that `--publish` writes for the editor. The command line and its playtest page use all three Fresh profiles equally, so their scores differ from the editor's. Both take the hazard's impact from the no-wisp comparison. Failures count as the full time limit in medians. When fewer than half the attempts clear, the median reaches the time limit. Use clear rates to distinguish those levels.

| Weight | Input |
|---:|---|
| 30% | Fraction of attempts that fail |
| 25% | Median time divided by time allowed |
| 15% | Breakable HP divided by the highest level HP in the world |
| 10% | Starting speed scaled between the slowest and fastest starts |
| 10% | Failure rate with wisps minus failure rate without them. Negative values mean the players cleared more often with wisps |
| 10% | Fraction of initial direct shots blocked by another brick |

The obstruction check sweeps a ball from 17 positions across the paddle lane towards each breakable brick centre, within the paddle's launch angle. Steel blocks shots. Phase bricks are treated as solid for this check only. The game simulation handles real phase timing and indirect shots.

The lowest and highest weighted totals map to 3 and 9 within Verdant Hollow. Intermediate scores can tie or fall. The world rating is the mean of the 15 scores. This scale is relative to the measured formations. Outer Space still uses its earlier rubric.

## How attempts are played

[play.ts](play.ts) follows each Fresh attempt and the editor's recordings alike: shots and wasted shots, low rebounds, the longest gap, lives lost, and the clock split into what it was spent on. It only observes, so results with and without it are the same, and nothing in it feeds the score. The [editor guide](../../editor/README.md) defines each figure.

## Interpreting the model

The simulated changes describe sensitivity to the chosen parameters. A successful delayed return can take a different route through the bricks, and a less precise shot can sometimes improve a run. Small differences between conditions may be random. In particular, the expert profile had only one additional clear after fatigue across 615 attempts.

For human calibration, compare timed clears and misses from fresh and later attempts by the same testers. Rotate level order so that longer sessions are not always associated with harder levels. Fit the parameter ranges to those observations and check predictions on separate runs.
