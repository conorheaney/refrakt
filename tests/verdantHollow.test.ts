import { expect, it } from 'vitest';
import forest from '../public/worlds/verdant-hollow.json';
import space from '../public/worlds/outer-space.json';
import tomb from '../public/worlds/pharoughs-tomb.json';
import { buildCampaign, loadFileWorlds } from '../src/content/fileWorlds';
import { validateWorld } from '../src/content/authoredWorlds';
import { parseLevel } from '../src/content/levels';
import { World } from '../src/gameplay/World';

it('aligns the bottom of each Verdant Hollow formation with its Outer Space counterpart, but never below row 11', () => {
  const bottom = (level: { rows: string[] }) => level.rows.reduce((last, row, i) => (/[^.]/.test(row) ? i : last), -1);
  expect(forest.levels.map(bottom)).toEqual(space.levels.map((level) => Math.min(bottom(level), 10)));
});

it('loads Verdant Hollow from JSON with its painted background and its levels', async () => {
  const { levels } = validateWorld(forest);
  const files = await loadFileWorlds(new URL('https://example.test/worlds/'), async (input) => {
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
    return new Response(
      JSON.stringify(
        path.endsWith('index.json')
          ? ['verdant-hollow.json', 'pharoughs-tomb.json']
          : path.endsWith('verdant-hollow.json')
            ? forest
            : tomb,
      ),
    );
  });
  expect(files.warnings).toEqual([]);
  expect(files.worlds).toHaveLength(2);
  expect(files.worlds[0].levels).toEqual(levels);
  expect(files.worlds[0].world).toEqual({ name: 'Verdant Hollow', music: 'forest', tier: 2 });
  expect(files.worlds[0].backgroundImage).toMatch(/^data:image\/jpeg;base64,/);
  const campaign = buildCampaign(files.worlds);
  expect(campaign.worlds.map((world) => world.def.name)).toEqual(['Verdant Hollow', 'Pharoughs Tomb']);
  expect(campaign.levels).toHaveLength(15 + tomb.levels.length);
  expect(campaign.runEndLevel(0)).toBe(15);
  const sim = new World(campaign);
  for (let i = 0; i < levels.length; i++) {
    sim.newGame(123, i);
    expect(sim.bricksRemaining).toBeGreaterThan(0);
    // The ball bounces off the world's drawn ball area.
    expect(sim.boundary.bounds.top).toBeCloseTo(Math.max(...forest.playAreas.ball.points.map((p) => p.y)), 1);
    expect(campaign.levelCells(i)).toEqual(parseLevel(levels[i], i));
  }
});
