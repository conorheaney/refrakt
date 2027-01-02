# Project worlds

The game plays only the worlds in these files (plus any browser saves): it loads
the JSON files listed in `index.json` automatically, in list order. There are no
built-in worlds; if no world can be played the game shows an error. Vite serves
this folder during development and copies it into `dist/worlds/` for production.

Every playable world has a drawn **ball area** (the walls the ball bounces off,
with one drain edge) and a drawn **paddle area** (the lane the paddle runs in).
The ball's walls come only from the ball area.

The campaign plays them in `index.json` order. Saved games keep their place by world name, so renaming a world loses the
place of anyone saved in it.
New worlds have 15 levels. Existing 10-level worlds remain playable.

Before each level the player picks power-ups: one on levels 1–5, two on 6–10 and
three from 11. An optional per-level `powerUpDrops` value (0–4) overrides this.
Each pick drops once, spaced evenly across the glass, ceramic, armoured and phase
bricks destroyed. Include at least that many eligible bricks. Explosions count
when they destroy eligible bricks. Each kind also has a limit for the whole run
(`perRun` in `src/gameplay/powerups/powerUps.ts`).

An optional per-level `simulationPicks` list (`barrier`, `magnet`, `multiball`,
`fireball`, `bonusTime`) sets what the editor's simulated player picks there. It
makes no difference to the game. Verdant Hollow's are from a full manual run,
and Outer Space uses the same.

Levels also drop power-ups of their own, which float down from the top at a
random moment: an Extra Life on levels 5 and 10 and a Slow on levels 3, 8 and 13
of every world. Optional per-level `extraLife` and `slow` values (`true` or
`false`) override this.

**Outer Space** and **Verdant Hollow** each have 15 levels. The five-level
bands allow 60, 90 and 120 seconds. Glass appears from the start.
Ceramic joins on level 3, two explosives on 4, a prism on 5, phase on 8,
armour on 10 and steel on 12. Each type stays in all later formations.

`verdant-hollow.json` runs from First Leaves to Heartwood in the painted
tree arch, with fog and wisps. Open
[the Verdant Hollow playtest page](../../reviews/verdant-hollow-playtest.html)
with the development server running to preview or launch any formation.

`frozen-sanctuary.json` adds a new ten-level campaign using its exported artwork
and custom collision arena. Its formations progress from First Snow to The
Eternal Sanctum, increasing breakable durability on every level and introducing
prisms, explosives, phase bricks, steel obstacles and armour along the way.

To add or update a world:

1. Open the editor through `npm run dev` or `npm run preview` on localhost.
2. Choose a game world in World settings, create a new world, or import JSON.
3. Save world. The editor writes the JSON here and updates `index.json` automatically.
4. Refresh the game. Before deploying a static production copy, rebuild.

You can still add JSON manually and list its filename in `index.json`. Use letters,
numbers, hyphens or underscores in filenames.

Each file includes its levels, background and ball and paddle
areas; a world with ambience also has its `ambience` settings (which ambience, the
lines it comes from, how often it pulses and, for fog, its `options`: `color`,
`minThickness` and `maxThickness`; older files that saved it as `weather`, or
named the weather on the world, are read too), and a world's hazard is named in `hazard` (`snakes`,
`icicles` or `scarabs`, placed in `hazards`; or `wisps`, placed nowhere, whose one
`hazards` entry `{ "kind": "wisps" }` holds any settings that differ from the
defaults in `src/gameplay/hazards/wisps/wispInfo.ts`); one that comes with the pulses
rather than on its own timer says so in `hazardCues` (`{ "scarabs": "pulse" }`). Invalid or
unfinished worlds (a level with nothing to break, an area or an ambience line not
drawn) are skipped with a
browser-console warning.
Project files take precedence over browser saves with the same world key.
Other browser saves continue to work; they are neither deleted nor modified.

Every editor save creates a dated backup in the project's `world-backups/` folder,
outside `public/`. Backups are not listed in the game or editor and are not bundled
into `dist/`. First saves back up the new world; subsequent saves back up the previous
version. Incomplete drafts remain in this folder for editing but are removed from
the game index until complete. Import creates a new world; load from Game worlds
to edit an existing one without changing its identity.
