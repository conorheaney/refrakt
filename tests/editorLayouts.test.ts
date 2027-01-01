import { expect, it, vi } from 'vitest';
import forest from '../public/worlds/verdant-hollow.json';
import space from '../public/worlds/outer-space.json';
import tomb from '../public/worlds/pharoughs-tomb.json';
import { layouts } from '../editor/src/layouts';
import { validateWorld } from '../src/content/authoredWorlds';
import { BrickKind } from '../src/gameplay/types';

// The editor ships no reports at present: these are earlier ones.
vi.mock('../editor/src/playtests.json', () => import('./support/playtests.json'));

it('reads the actual brick types, time bands and random drops in a ten-level draft', () => {
  const draft = validateWorld(tomb);
  draft.levels[0] = { name: 'Steel', rows: ['S............'] };
  draft.levels[1] = { name: 'Mixture', rows: ['1r23XGPS.....'], timeLimit: 37, powerUpDrops: 0 };
  const cards = layouts(draft);
  expect(cards).toHaveLength(10);
  expect(cards[0]).toMatchObject({ hp: 0, introduced: ['Steel'], seconds: 60 });
  expect(cards[1]).toMatchObject({ hp: 10, seconds: 37, drops: 0 });
  expect(cards[1].counts.get(BrickKind.Glass)).toBe(2);
  expect(cards[1].introduced).toEqual(['Glass', 'Ceramic', 'Armoured', 'Explosive', 'Phase', 'Prism']);
  expect(cards[5].seconds).toBe(120);
  expect(cards[5].drops).toBeUndefined();
  expect(cards.some((card) => card.result)).toBe(false);
});

it('keeps the recorded Verdant Hollow scores rising through both timer changes', () => {
  const cards = layouts(validateWorld(forest));
  // Include the unchanged levels on both sides of the rebalanced stretch.
  for (let i = 4; i <= 12; i++) {
    expect(cards[i].result?.score, cards[i].level.name).toBeGreaterThan(cards[i - 1].result!.score);
  }
});

it.each([space, forest])('matches recorded results to the gameplay settings of $key', (file) => {
  const data = validateWorld(file);
  const original = layouts(data);
  expect(original.every((card) => card.result)).toBe(true);
  const runs = file.key === forest.key ? 123 : 41;
  for (const { result } of original) {
    expect(result?.runs).toBe(runs);
    expect(result?.clears).toBeLessThanOrEqual(runs);
    if (file.key === forest.key) {
      expect(result?.comparisons?.fresh.all).toEqual({ time: result?.time, clears: result?.clears });
      for (const condition of Object.values(result!.comparisons!)) {
        for (const sample of [condition.beginner, condition.intermediate, condition.expert]) {
          const failures = sample.failedSeeds!;
          expect(failures.length + sample.clears).toBe(41);
          expect(new Set(failures).size).toBe(failures.length);
          expect(failures.every((n) => n >= 1 && n <= 41)).toBe(true);
        }
        expect(condition.all.clears).toBe(
          condition.beginner.clears + condition.intermediate.clears + condition.expert.clears,
        );
      }
    } else expect(result?.comparisons).toBeUndefined();
  }
  expect(original[0].result?.score).toBe(3);
  expect(original[14].result?.score).toBe(9);
  const first = data.levels[0];
  for (const change of [{ timeLimit: 51 }, { powerUpDrops: 0 }, { rows: ['.....r.......'] }]) {
    data.levels[0] = { ...first, ...change };
    const cards = layouts(data);
    expect(cards[0].result).toBeUndefined();
    expect(cards[1].result).toEqual(original[1].result);
  }
  data.levels[0] = { ...first, name: 'Renamed' };
  expect(layouts(data)[0].result).toEqual(original[0].result);
  data.world = { ...data.world, tier: 4 };
  const faster = layouts(data);
  expect(faster.some((card) => card.result)).toBe(false);
  expect(faster[0].speed).toBeGreaterThan(original[0].speed);
});
