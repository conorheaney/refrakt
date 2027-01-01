# Refrakt world editor

The editor loads and saves JSON directly in `public/worlds/`. Every save creates
a timestamped backup in `world-backups/`, outside the game's served files.

A separate browser app in `editor/`, using the existing game for playtests.

From the repository root run `npm run dev` and visit `http://localhost:5173/editor/`.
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

**Layouts** opens the current world's formations side by side, including unsaved edits. Select a diagram to edit that level. Hover over it for a count of each brick type. **Test** plays that formation in the game and returns to the viewer when you close the playtest. Blank levels and levels containing only steel need a breakable brick first.

**Show stats** displays breakable HP, starting ball speed and pickups. The mint line shows recorded difficulty, median time and timed clears. Changing the layout, timer or pickup count hides that level's recorded results. Changing the arena, tier, ambience or hazards hides them across the world.

Use **Manual run** in **Layouts** to play the current draft from level 1 in full screen. If the browser blocks full screen, the game fills the editor window. **End run** returns to the cards. The editor records each clear, timeout or game over automatically, excluding abandoned levels. The original deadline counts once even if you purchase extra time. The ordinary **Test** button still plays one level without recording.

With **Show stats** enabled, the gold **You** line shows a personal estimate, median time and clears. Hover for the last outcome, elapsed time, paddle returns and balls lost. The personal estimate uses just the two directly observed difficulty inputs. It scales the failure rate and median fraction of time used in a 30 to 25 ratio onto 3–9. Failed attempts count as the time limit. A single attempt is provisional. The browser keeps the latest 100 attempts per matching level and world settings.

Use **Run simulation** for the whole draft. Choose **Quick** for three seeds or **Full** for 41 per skill, condition and level. **Load timing profile** accepts the local `.tmp/intermediate.json` from calibration. The default uses standard timing. The skill and condition filters change time and clears. The mint score uses all three skills under **Fresh** conditions and the hazard comparison where applicable. Difficulty is relative to the world, so even one edited level requires rescoring the whole set.

Closing Layouts cancels an active simulation. Only the latest completed simulation per world is displayed, and only on a matching draft. **Reset results** restores the published simulation where available and keeps the history. Neither type of run saves the world or publishes ratings.

### Replays

Open **Layouts → Replays**, choose a level and an attempt, then press **Watch**. **Pause**, **Restart** and the speed selector control playback. Closing the viewer returns to the layout cards.

For a simulated attempt, choose the skill and condition. Each seed shows **Failed** or **Cleared**. Check **Failed only** to narrow the list. The count shows failures out of all seeds for this selection. The viewer preselects the first failure if there is one. Seed numbers always refer to the unfiltered list.

The viewer runs the selected level, skill and condition in a browser worker. It labels each seed from the same recording that **Watch** plays. It uses the current simulation result's seed count and timing profile when available, otherwise the standard 41 seeds. The browser and the command-line simulator can produce different outcomes with the same seed. The filter counts browser outcomes and leaves saved reports unchanged.

New **Manual run** attempts save the starting state, random streams, loadout and changes to the paddle and launch inputs. At 120 physics steps per second these reproduce the ball motion, brick events and hazards. Choose a dated entry under **You** for a matching formation. Each recording ends at the original deadline, a clear or game over. Abandoned levels, old summaries, ordinary gameplay and one-level **Test** sessions have no recording.

Replay uses a separate silent game view. It skips menus, pauses and presentation slow motion. It never writes scores or counts another attempt. The recordings rely on matching game physics and world settings. Back up the world and the entire `stats` folder together. **Download stats** includes references to manual recordings. The recording files themselves live in `stats/replays/`.

### Playtest files

The local editor saves completed attempts and simulation summaries to `stats/playtests.json` in the project. The desktop app uses the same relative path under its own data folder. The file is created on the first write and ignored by Git. Each new record includes a timestamp. The file keeps history beyond the 100 attempts used to calculate the personal estimate.

Opening the editor imports available browser records automatically. For results held on another browser, port or hostname, open the updated editor there once. Previously saved attempts lack timestamps. Layouts shows the file status, and **Download stats** exports the current archive to a separate JSON file. If disk access fails, the editor keeps a browser cache and you can download the records currently available.

See the [simulation method](../tools/difficulty/README.md) for the controls, scoring and how to repeat the measurement. Outer Space retains its earlier 41-run assessment with the original scoring method.

Name the level, choose a brick and click or drag to paint; right-click erases. By keyboard, focus a cell, move with the arrows and paint with Enter or Space. **Fill row** paints the row last focused or painted. **Guides** shows or hides the grid and the area outlines (the game only draws the areas when opened with `?debugArena`).

**Time goal** is how long the player has to clear the level. Enter m:ss from 0:05 to 59:59 or use plain seconds. New worlds default to 1:00 for levels 1–5, 1:30 for levels 6–10 and 2:00 for levels 11–15. Ten-level worlds keep 2:00 for levels 6–10. At 0:00 the player loses a life, then retries the level or, unless on the last life, spends another life on more time: 10 seconds on levels 1–5, 20 on levels 6–10 and 30 on levels 11–15. The clock only runs while a ball is in play. Each second left when the level is cleared adds to the score. **Test level** runs the clock too.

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

On Windows with Chrome or Edge installed, `npm run smoke` (`node editor/browser-smoke.mjs`) builds the game into `.tmp/` and tests that production build in an isolated browser profile: painting, undo, upload, saving/reloading, importing, playtesting and main-menu selection. It writes screenshots to `.tmp/editor-smoke-*` and closes the browser/server afterwards. It then runs the game's own smoke test (`tools/game-smoke.mjs`, screenshots in `.tmp/game-smoke-*`): menus, settings, every shipped world's first level with pause and resume, and an autopilot run. `npm run smoke:editor` and `npm run smoke:game` run one each.
