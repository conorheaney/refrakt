import { expect, it } from 'vitest';
import forest from '../public/worlds/verdant-hollow.json';
import { authoredEntry, validateWorld } from '../src/content/authoredWorlds';
import { Campaign } from '../src/content/campaign';
import { SIM } from '../src/gameplay/config';
import { World } from '../src/gameplay/World';
import { behaviour, Player } from '../tools/difficulty/player';
import { failedSeeds, obstruction, score, summary } from '../tools/difficulty/score';
import { simulate } from '../tools/difficulty/simulate';

it('delays inputs even on serve, with control conditions for reaction and attention', () => {
  const world = new World(new Campaign([authoredEntry(validateWorld(forest))]));
  world.newGame(7);
  const player = new Player('beginner', 'fresh', 7);
  const delay = behaviour('beginner', 'fresh', 0).delay;
  expect(delay * SIM.step).toBeCloseTo(0.3);
  for (let i = 0; i < delay; i++) expect(player.step(world, i).action).toBe(false);
  expect(player.step(world, delay).action).toBe(true);
  expect(behaviour('beginner', 'instant', 0)).toMatchObject({ delay: 0, lapseRate: 0 });
  expect(behaviour('intermediate', 'focused', 0).lapseRate).toBe(0);
  expect(behaviour('intermediate', 'fresh', 0)).toEqual(behaviour('intermediate', 'noWisps', 0));
  const baseline = behaviour('intermediate', 'fresh', 0);
  const tired = behaviour('intermediate', 'tired', 0);
  expect(tired.delay).toBeGreaterThan(baseline.delay);
  expect(tired.error).toBeGreaterThan(baseline.error);
  expect(tired.lapseRate).toBeGreaterThan(baseline.lapseRate);
  expect(behaviour('intermediate', 'tired', 300)).toEqual(behaviour('intermediate', 'tired', 600));
});

it('counts steel as an obstruction without targeting it', () => {
  const data = validateWorld(forest);
  data.levels[0] = { name: 'Open', rows: ['......r......'] };
  data.levels[1] = { name: 'Screen', rows: ['......r......', 'SSSSSSSSSSSSS'] };
  const world = new World(new Campaign([authoredEntry(data)]));
  world.newGame(1, 0);
  expect(obstruction(world)).toBe(0);
  world.newGame(1, 1);
  expect(obstruction(world)).toBe(1);
});

it('varies only delayed Intermediate reactions and replays them from the same seed', () => {
  const timing = { delayMs: 220, jitterMs: 120 };
  const sample = (condition: 'instant' | 'focused', personal?: typeof timing) =>
    simulate(forest, condition, 1, [0], personal)[0];
  const baseline = sample('focused');
  const calibrated = sample('focused', timing);
  expect(calibrated).toEqual(sample('focused', timing));
  expect(sample('instant', timing)).toEqual(sample('instant'));
  for (const [i, run] of calibrated.entries()) {
    if (run.skill === 'intermediate') expect(run).not.toEqual(baseline[i]);
    else expect(run).toEqual(baseline[i]);
  }
});

it('pairs identical seeds, counts failures at the deadline, and preserves real difficulty dips', () => {
  const batch = Array.from({ length: 15 }, () =>
    ['beginner', 'intermediate', 'expert'].map((skill) => ({
      skill: skill as 'beginner' | 'intermediate' | 'expert',
      seed: 1,
      clear: true,
      time: 30,
      remaining: 0,
      pulls: 0,
      lapses: 0,
      losses: 0,
      out: false,
      play: undefined,
    })),
  );
  const fresh = structuredClone(batch);
  for (const trial of fresh[4]) {
    trial.clear = false;
    trial.time = 60;
  }
  expect(summary(fresh[4])).toEqual({ clears: 0, time: 60 });
  const experiment = {
    file: forest,
    rounds: 1,
    batches: { fresh, noWisps: batch, instant: batch, tired: batch, focused: batch },
  };
  const results = score(experiment);
  expect(results[4].score).toBeGreaterThan(results[5].score);
  expect(results[4].hazard).toBe(1);
  fresh[4][1].seed = 91;
  expect(() => score(experiment)).toThrow('Unmatched');
});

it('replays the same trial deterministically with and without wisps', () => {
  const data = validateWorld(forest);
  data.levels = data.levels.map((l) => ({ ...l, timeLimit: 30 }));
  // The first seed stays attentive for the entire 30-second sample. The second includes lapses.
  const fresh = simulate(data, 'fresh', 2, [0, 14]);
  const [selected] = simulate(data, 'fresh', 2, [14], undefined, ['intermediate']);
  expect(selected).toEqual(fresh[1].filter((r) => r.skill === 'intermediate'));
  expect(failedSeeds([true, false, true, false].map((clear) => ({ ...selected[0], clear })))).toEqual([2, 4]);
  expect(simulate(data, 'fresh', 2, [0, 14])).toEqual(fresh);
  expect(fresh.flat().every((run) => run.clear || run.time === 30)).toBe(true);
  expect(fresh.flat().some((run) => run.pulls > 0)).toBe(true);
  expect(fresh.flat().some((run) => run.lapses > 0)).toBe(true);
  expect(
    simulate(data, 'noWisps', 2, [0, 14])
      .flat()
      .every((run) => run.pulls === 0),
  ).toBe(true);
});
