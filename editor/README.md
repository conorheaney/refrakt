# Refrakt world editor

The editor loads and saves JSON directly in `public/worlds/`. Every save creates
a timestamped backup in `world-backups/`, outside the game's served files.

A separate browser app in `editor/`, using the existing game for playtests.

From the repository root run `npm run dev` and visit `http://localhost:5173/editor/`.
From the game, press **F2** on the title screen (there is no button for it there).
Alternatively, run `npm run dev` from this folder. This starts the shared Vite host and opens the editor.
`npm run preview` also supports folder loading and saving after a build. Use a
localhost URL; folder writes are only available on the local computer. A static
host can play the exported worlds but cannot write to the project's disk.

## Making a world

1. **New** creates fifteen blank levels. Existing ten-level worlds can still be opened and saved. Every world shares the same camera, bricks, ball and paddle. Its background, drawn areas, levels and settings give it a distinct look.
2. **World settings** (**⋯**, next to the world list) holds its name, difficulty, background, music, ambience and hazard.
3. The **design menu**, between the world and the level, picks what you are working on; the panel on the left shows its tools (below).
4. **Test level** runs the current layout in the actual game, including its normal loadout screen. Close the playtest to resume editing. Testing plays just this world and saves nothing.
5. **Save world** writes it to the game folder (see [Files and backups](#files-and-backups)).

The editor shows the level in the real game scene, with the brick grid laid over it. **Hide** (bottom right, or H) hides the editor's panels. Undo and redo cover the layout and the world's settings.

### World settings

- **Scene background**: a PNG, JPEG or WebP up to 10 MB. It is resized and centre-cropped to 1600×900, embedded in the saved file, and drawn behind the live game objects; without one the scene is plain dark.
- **Track**: the world's soundtrack (Space, Forest, Jungle, Crystal, Desert or Abyss; Space if none is chosen). **▶ Listen** plays it in either part at any intensity; **Save recording** saves a minute of it.
- **Ambience**: the air of the world (rain, snow, dust, fog, stardust, undersea or none), set up under **Ambience** in the design menu. Choosing one keeps any lines already drawn, or starts from its usual ones.
- **Hazard**: the world's enemy (wall snakes, icicles, scarabs, will-o'-the-wisps, wormholes, the kraken or none), set up under **Hazard** in the design menu. Changing it removes the old one's.

Every setting belongs to its world: two worlds with the same ambience or hazard each keep their own.

### Level

**Layouts** in the design menu lays the current world's formations out side by side, including unsaved edits. Click a diagram to select that level; its details show in the panel. **Edit**, or a double-click, goes to its bricks. Hover over a diagram for a count of each brick type. **Test** plays that formation in the game and returns here when you close the playtest. Blank levels and levels containing only steel need a breakable brick first.

Each card shows breakable HP, starting ball speed and power-up picks, the simulated difficulty and clear rate in mint, and your own attempts in gold.

### Difficulty

**Difficulty** in the design menu, also reached from the **Difficulty** line in the Level and Layouts panels. The board compares every level; the panel on the left holds the selected level's settings and results and the simulation. The selected level is the same one in every view.

- **The chart** has one point a level: the difficulty score, the clear rate, or the share of the clock the median attempt uses. The dashed line is an even climb from 3 to 9. Hover for values, click to select a level.
- **The table** lists the same results, what makes each level hard, and what stands out, such as dips and jumps. Hover over a clear rate for the range it most likely lies in. Once you have attempts at a level, the gold figures under **Difficulty** and **Median time** are yours minus the simulation's: above zero means harder or slower for you. They are left out while a level's simulation is out of date. A gold **⚑ Reached** marks how far your last manual run got, or **⚑ Finished** if you cleared the last level.
- **The panel on the left** explains the selected level: the parts of its score, its clear rate with and without the hazard, how attempts fail, and your last attempts.

One standard player is simulated, playing each level with the hazard and, to measure its effect, without. **Timing** can match its reactions to yours.

Scores are relative to the world: its easiest level is 3 and its hardest 9. Changing one level can therefore move the others' scores, so judge an edit by its clear rate and median time.

**Tuning a level**

1. Change its **Time goal**, **Power-up picks**, **Extra Life** or **Slow** in the panel, or its bricks with **Edit layout**. These are ordinary edits: undo covers them and nothing is saved until you save the world. As you type a shorter time goal, the panel estimates the clear rate from when the simulated attempts cleared. A longer one needs a new simulation.
2. The level's results stay, marked as edited. **Update level** simulates only the levels changed since the last run and rates the world again; the result is the same as running every level (**Run all**). Changing the arena, tier, ambience, hazard, seeds or timing needs every level.
3. **Compare with** shows the changes from the baseline or the shipped report. It picks the last different version by itself. A change that could be chance is grey, and the panel says so.

#### Why a level is hard

The simulation also follows how its attempts are played. These need one run in the editor: shipped reports and older results lack them.

- **Wasted**: the share of serves and returns that came back, or were lost, without hitting a breakable brick.
- **Gap**: the longest spell without hitting one, in the median attempt.
- **Lives**: lives lost to a dropped ball, in an average attempt.
- **Low rebounds** (in the panel): a falling ball turned back up by a wall below the halfway height between the paddle and the lowest brick, so the player never got to play it.

**Where the time goes** splits the average attempt's clock, counting each second once: hitting bricks, wasted shots, low rebounds, the last 3 bricks and the magnet holding the ball. With several balls in play, the time counts as hitting bricks. The clock stops between losing a ball and the next serve, so a lost life costs no time of its own.

**Main cause** is whichever goes furthest past what would be a lot of it: one life lost an attempt (**Danger**), 10% of the time on **Wasted shots** or **Low rebounds**, or 20% on the last 3 bricks (**Slow finish**). If none does, it says **Brick count**. These limits are judgements, set from two worlds, and do not affect the score.

**You and the simulation** compares your recorded attempts (the latest 20) with the simulated player's, and splits the difference in time the same way. It needs recordings, which **Manual run** makes. Your lives carry over between levels in a manual run and your power-ups may differ from the simulation's, so treat small differences as noise.

**Quick** plays each level 10 times, enough for the rough shape only. **Full** plays it 200 times, and a Full run of every level is the world's **baseline**. **Load profile…** under **Timing** accepts the local `.tmp/intermediate.json` from calibration. A simulation carries on while you use other views, and measures the world as it was when it started; opening another world cancels it. Each world keeps one baseline, which the next **Run baseline** overwrites, and the latest other run since: a Quick one, or **Update level** after an edit. **Compare with** shows the latest against the baseline. **Back to baseline** drops the latest run; **Reset** then clears the baseline too. Overwritten and cleared runs are gone from the file. Simulations never save the world or publish ratings.

**Manual run** plays the current draft from level 1 in full screen. If the browser blocks full screen, the game fills the editor window. **End run** returns to the editor. The editor records each clear, timeout or game over automatically, excluding abandoned levels. The original deadline counts once even if you purchase extra time. The ordinary **Test** button plays one level without recording.

The gold **You** score is on the simulation's scale. It is the level's score with your clear rate and median time in place of the simulated player's; brick HP, ball speed, hazard and blocked shots stay the same. Matching the simulation's results gives its score exactly, and yours can pass 3 or 9. It needs an up-to-date simulation of the level. Failed attempts count as the time limit. A single attempt is provisional. It uses the latest 100 attempts on the matching level and world settings.

#### Remodelling a level

**Remodel…**, beside the level picker and on each card in Layouts, looks for a variation of a level with the difficulty you want. It needs a simulation of the world, because scores are relative to the other levels.

1. Choose a **Target score**. It starts on an even climb from the hardest level before this one to the next level that is harder still.
2. Press **Remodel**. It tries variations on 40 attempts each, plays the two closest 200 times, and repeats for up to five rounds until one is within 0.1 of the target. The level's HP stays between those of the levels before and after it, so HP never drops from one level to the next.
3. Compare the **Existing** and **New** layouts. Cells that differ are outlined. **Remodel again** looks for another.
4. Press **Use new layout** to put it in the world. Undo covers it, and nothing is saved until you save the world. After a 200-seed simulation, its results are kept too, so the level needs no update.

Variations keep the level's kinds of brick, its number of explosives, prisms and steel, its lowest row and its symmetry, and have at most ten bricks of a kind and colour. The time goal and power-ups stay as they are. If nothing close turns up, the nearest is shown.

The world's easiest and hardest levels set the ends of the scale. Remodelling either one is scored on the scale as it was, and the other levels' scores shift once you use it.

### Replays

**Replays** in the design menu, also reached from **Replays**, **Watch failures** and **Watch** in the Difficulty panel. The panel lists the attempts at the selected level: choose yours or the simulation's, with the hazard on or off, and narrow the list with **Failed** and **Cleared**. Click an attempt to play it on the board. Going to another view stops it; coming back, **Play** carries on from there.

The timeline under the game shows the bricks left over the attempt, pickups (gold), lost lives (red) and the longest spell without hitting a brick (shaded, from 5 seconds). The two strips below mark low rebounds and wasted shots; their names light up while one is happening. Click or drag on it to jump. **Next moment** goes to just before the next lost life, low rebound, that spell or the end. Above it are the attempt's totals, including how long the last three bricks took.

| Key | |
|---|---|
| Space | Play or pause |
| ← → | Back or forward 5 seconds |
| N, P | Next or previous attempt |
| M | Next moment |

Simulated attempts are played out in a browser worker when you choose them, so each label comes from the recording you watch. They use the last simulation's seed count and timing profile, otherwise 200 seeds. The browser and the command-line simulator can produce different outcomes with the same seed, so counts can differ from the shipped report's.

**Manual run** attempts save the starting state, random streams, loadout and changes to the paddle and launch inputs. At 120 physics steps per second these reproduce the ball motion, brick events and hazards. Each recording ends at the original deadline, a clear or game over. Abandoned levels, old summaries, ordinary gameplay and one-level **Test** sessions have no recording.

Replay uses a separate silent game view. It skips menus, pauses and presentation slow motion. It never writes scores or counts another attempt. The recordings rely on matching game physics and world settings. Back up the world and the entire `stats` folder together. **Download stats** includes references to manual recordings. The recording files themselves live in `stats/replays/`.

### Playtest files

The local editor saves completed attempts and simulation summaries to `stats/playtests.json` in the project. The desktop app uses the same relative path under its own data folder. The file is created on the first write and ignored by Git. Each new record includes a timestamp. The file keeps attempts beyond the 100 used for your score, but only each world's current simulations.

That file is the only place they are kept: nothing is stored in the browser, and copies left there by older versions are ignored. Deleting records from the file removes them for good. The Difficulty view shows the file status, and **Download stats** exports the current archive to a separate JSON file. If the file can't be written, the status says so, the editor tries again with the next result, and it warns before closing with unsaved results, so you can download them first.

See the [simulation method](../tools/difficulty/README.md) for the controls, scoring and how to repeat the measurement. Outer Space retains its earlier 41-run assessment with the original scoring method.

Name the level, choose a brick and click or drag to paint; right-click erases. By keyboard, focus a cell, move with the arrows and paint with Enter or Space. **Fill row** paints the row last focused or painted. **Guides** shows or hides the grid and the area outlines (the game only draws the areas when opened with `?debugArena`).

**Time goal** is how long the player has to clear the level. Enter m:ss from 0:05 to 59:59 or use plain seconds. New worlds default to 1:00 for levels 1–5, 1:30 for levels 6–10 and 2:00 for levels 11–15. Ten-level worlds keep 2:00 for levels 6–10. At 0:00 the player loses a life, then retries the level or, unless on the last life, spends another life on more time: 10 seconds on levels 1–5, 20 on levels 6–10 and 30 on levels 11–15. The clock only runs while a ball is in play. Each second left when the level is cleared adds to the score. **Test level** runs the clock too.

**Power-up picks** is how many power-ups the player picks before the level, from 0 to 4. Each pick drops exactly once, spaced evenly through the ordinary bricks. Levels default to 1 pick on levels 1–5, 2 on 6–10 and 3 from 11. Each power-up also has a limit for the whole run, shown on its card in the picker (`perRun` in `src/gameplay/powerups/powerUps.ts`; ten-level worlds allow two thirds as many).

**Drops an Extra Life** and **Drops a Slow** each make one float down from the top of the arena, at a random moment between a quarter and three quarters of the way through the ordinary bricks. They come down to the left or right, never in the middle, and a little faster than other pickups. If time runs out after one has come, it doesn't come again when the level is retried. Players can't pick these two. They come besides the pickups from bricks. By default every world drops an Extra Life on levels 5 and 10 and a Slow on levels 3, 8 and 13. Either can be turned on or off for any level.

### Arena

- **Ball area** is the polygon the ball bounces inside, and the only thing that bounds it. One of its edges is the drain, where the ball is lost: drawn in bold amber dashes labelled **DRAIN**, and picked with **Choose drain edge**. The panel says how long it is, and warns when it isn't the bottom edge or is much shorter than the floor.
- **Paddle area** is the lane the paddle moves in.

Every world has both. A new world (or an older draft without them) starts with the standard shapes, and **Reset** returns an area to its own.

### Ambience

At the top is the ambience's cycle, each part a shortest–longest range in seconds that every cycle picks its own time within, counted only while the ball is in play:

1. a **warning** pulse, such as the foghorn;
2. after the **Warning** time, the **action** pulse, such as a fog bank rolling in;
3. after the **Action** time, the **exit** pulse, as it thins away;
4. the **Calm** until the next warning, up to a third shorter by the tenth level.

A timeline along the bottom of the editor draws one cycle, from the level's start to its first warning (half a calm) and on: solid where a time is certain, faded where it varies, with a tag at each pulse the hazard responds to. Hover a bar for its exact times.

Below the cycle are the lines the ambience comes from (2–8 points each; **Curve** rounds their bends): snow and rain fall from them, dust pours from them, fog lies along them, and stardust and the undersea's bubbles and motes drift about them. They are drawn at the ambience's own depth, so they line up with it in the scene. A world with an ambience needs at least one to be played; **Use default** brings back the usual ones.

An ambience with settings of its own (its colour, how thick, how dense) has a **Settings…** button at the foot of the panel.

### Hazard

**On warning**, **On action** and **On exit** set what the hazard does on each pulse of the ambience's cycle, whatever the ambience is:

| Hazard | Placed | On a pulse it can |
|---|---|---|
| Wall snakes | Each by its head and body | Slide in from off the scene, strike, slide back out |
| Icicles | Areas along the ceiling | – (always their own timer) |
| Scarabs | Nests, each with a walk in | Swarm out |
| Will-o'-the-wisps | Nowhere: anywhere in the ball area | Appear, dissolve |
| Wormholes | Nowhere: anywhere in the ball area | Open, close |
| The kraken | Nowhere: anywhere along the paddle's lane | Stir, attack, withdraw |

- One that comes on a pulse keeps no timer of its own, and one that leaves on a pulse stays until then. A world with no ambience has no pulses, so its hazard keeps its own timer.
- Snakes cued to slide in start each level out of sight (the editor always shows them in place), so their tails should reach the scene's edge. Cued to strike, they strike only from that pulse until they slide out.
- Snakes, wisps, wormholes and the kraken have a **Settings…** button for their detailed settings.

**Icicles**: fit each area's line to the underside of the scenery (double-click it to add points, so it can follow an arch), then set how many hang from it and their shortest and longest length.

- **Reshuffle** picks new spacing and lengths.
- Drag an icicle's diamond handle, or focus it and use the arrow keys, to slide it along the line. From then on the area keeps each icicle where you put it, until **Even spacing** spreads them out again.
- Any whose tips reach the highest bricks in the world turn red.
- Older worlds with icicles placed one by one can turn them into an area.

### Lighting

**Add light** puts a light in the middle of the scene: drag it into place and change its look in the panel. **Studio lights** are the five every world shares; changing them here sets this world's mood.

## Files and backups

- The **world list** at the top lists the JSON files in the game folder, drafts included, most recently saved first. Select one to load it; **↻** picks up external edits.
- **Save world** writes back to the same file, or creates one for a new world. Complete worlds are registered in `public/worlds/index.json` automatically; drafts are left out of it. Refresh the game to see saves.
- Every save first backs up the previous file in `world-backups/`, with the UTC date and time and a unique suffix; a first save backs up the new world. A matching index backup preserves its old game-list membership. Backups never appear in the editor's list or the game, and are not copied into production builds. If a backup fails, the save is aborted.
- A file changed by another editor or program causes a conflict instead of being overwritten: export your pending edits, refresh the list and reload the world.
- **Export** downloads a portable copy, image included. **Import** validates a file and opens it as a new copy with a new key; save it to add it to the game folder.

## The file format and tests

`WorldDef` and `LevelDef` are unchanged; a level row is one character per brick: `.123SXPG`, plus `roygbiv` for glass in one colour of the rainbow (`1` is glass coloured by row). The envelope
also carries the embedded background, the play areas, hazards and the ambience.
Settings older files may still contain (a Space/Forest scene, its arena sizes, a
campaign `replaces` slot, level hues, bosses) are dropped when a world is loaded.

World loading/saving no longer uses localStorage. Existing browser saves are not
deleted. Playtests still use temporary sessionStorage to pass the unsaved world
to the embedded game. To restore a backup, copy its world JSON over the matching
file in `public/worlds/`, then reload it in the editor and save to update the game
index. Retain the backup's world key.

`npm run build` typechecks both apps and builds `dist/index.html` and
`dist/editor/index.html`. Local preview reads the current source world folder;
rebuild before deploying a static copy. `npm test` covers format validation,
simulation, disk persistence, backup failures, conflicts and local API access.
`npm run test:world-files` runs only the disk/API checks with isolated fixtures.

On Windows with Chrome or Edge installed, `npm run smoke` (`node editor/browser-smoke.mjs`) builds the game into `.tmp/` and tests that production build in an isolated browser profile: painting, undo, upload, saving/reloading, importing, playtesting and starting a campaign in the saved world. It writes screenshots to `.tmp/editor-smoke-*` and closes the browser/server afterwards. It then runs the game's own smoke test (`tools/game-smoke.mjs`, screenshots in `.tmp/game-smoke-*`): menus, settings, new and saved games, every shipped world's first level with pause and resume, and an autopilot run. `npm run smoke:editor` and `npm run smoke:game` run one each.
