import { describe, expect, it } from 'vitest';
import forest from '../public/worlds/verdant-hollow.json';
import { components, measurementOf } from '../editor/src/assessment';
import { layouts } from '../editor/src/layouts';
import {
  defaultTarget,
  hpRange,
  layoutHP,
  NEAR,
  PER_COLOUR,
  remodel,
  REMODEL_SEEDS,
  varier,
  withRows,
  type Job,
} from '../editor/src/remodel';
import { validateWorld } from '../src/content/authoredWorlds';
import { STANDARD } from '../tools/difficulty/player';
import { measure, rate, scaleOf, scoreOn } from '../tools/difficulty/score';
import { simulate } from '../tools/difficulty/simulate';

const file = { ...validateWorld(forest), backgroundImage: undefined };
const count = (rows: readonly string[], symbol: string) => rows.join('').split(symbol).length - 1;
const lowest = (rows: readonly string[]) => rows.reduce((last, row, i) => (/[^.]/.test(row) ? i : last), -1);
function seeded(seed: number): () => number {
  let n = seed;
  return () => (n = (Math.imul(n, 48271) + 12345) >>> 0) / 2 ** 32;
}

describe('remodelling a level', () => {
  it('suggests a target on the climb between the levels around it', () => {
    // Level 3 dips: between level 2 and level 5, the next that is harder than it.
    expect(defaultTarget([3, 6, 5, 5.5, 9], 2)).toBe(7);
    expect(defaultTarget([3, 6, 5, 5.5, 9], 3)).toBe(7.5);
    expect(defaultTarget([3, 6, 9], 0)).toBe(3);
    expect(defaultTarget([3, 6, 9], 2)).toBe(9);
    expect(defaultTarget([3, 9, 6], 2)).toBe(9);
  });

  it('keeps what makes the level: its special bricks, lowest row and symmetry', () => {
    for (const stage of [3, 9, 12]) {
      const { rows } = file.levels[stage];
      const vary = varier(file, stage, seeded(stage));
      let changed = 0;
      for (let i = 0; i < 60; i++) {
        const hp = (i % 13) - 6;
        const next = vary(rows, hp, i % 3);
        expect(next).toHaveLength(12);
        if (next.join('') === rows.join('')) continue;
        changed++;
        expect(layoutHP(next)).toBe(layoutHP(rows) + hp);
        for (const symbol of 'SXP') expect(count(next, symbol)).toBe(count(rows, symbol));
        const shape = next.map((row) => row.replace(/[^.23SXPG]/g, '1'));
        for (const row of shape) expect(Array.from(row).reverse().join('')).toBe(row);
        expect(lowest(next)).toBe(lowest(rows));
        for (const symbol of ['r', 'o', 'y', 'g', 'b', 'i', 'v', '3', 'G'])
          expect(count(next, symbol)).toBeLessThanOrEqual(PER_COLOUR);
      }
      expect(changed).toBeGreaterThan(20);
    }
  });

  it('scores a level on the same scale as the whole world', () => {
    const rows = layouts(file).map(({ hp, speed }, i) => ({
      failure: i / 30,
      pressure: 0.5,
      hp,
      speed,
      hazard: 0,
      blocked: 0.8,
    }));
    const scale = scaleOf(rows);
    expect(rate(rows).map(({ score }) => score)).toEqual(rows.map((row) => +scoreOn(scale, row).toFixed(1)));
  });

  it('makes a run in parts come out as it would whole', () => {
    const run = (rounds: number, first: number) =>
      simulate(file, 'fresh', rounds, [0], undefined, [STANDARD], first)[0];
    expect([...run(2, 0), ...run(2, 2)]).toEqual(run(4, 0));
  });

  it('finds a variation near the target, fully simulated, and leaves the level alone', async () => {
    const stage = 5;
    const before = JSON.stringify(file);
    const cards = layouts(file);
    /** Stands in for the simulated player: the tougher the layout, the fewer attempts clear it. */
    const play = simulate(file, 'fresh', 1, [0], undefined, [STANDARD])[0][0];
    const attempts = ({ rows, first, rounds }: Job) => {
      const chance = Math.max(0, Math.min(1, 1 - (layoutHP(rows) - 30) / 60));
      return Array.from({ length: rounds }, (_, i) => {
        const clear = ((first + i) * 0.618034) % 1 < chance;
        return { ...play, seed: first + i, clear, time: 90 - 40 * chance };
      });
    };
    const measured = (rows: readonly string[]) => {
      const fresh = [attempts({ rows, condition: 'fresh', first: 0, rounds: REMODEL_SEEDS })];
      const experiment = { file, rounds: REMODEL_SEEDS, batches: { fresh, noWisps: fresh } };
      return components(measurementOf(measure(experiment, [stage])[0]), cards[stage], REMODEL_SEEDS);
    };
    const rated = cards.map(({ level }, i) => ({ ...measured(level.rows), hp: cards[i].hp, speed: cards[i].speed }));
    const scale = scaleOf(rated);
    const score = scoreOn(scale, rated[stage]);
    for (const target of [score + 0.8, score - 0.8]) {
      const best = await remodel({
        file,
        stage,
        target,
        scale,
        score,
        hp: { min: 1, max: 117 },
        simulate: (job) => Promise.resolve(attempts(job)),
        progress: () => {},
        random: seeded(4),
      });
      expect(best!.seeds).toBe(REMODEL_SEEDS);
      expect(Math.abs(best!.score - target)).toBeLessThanOrEqual(NEAR);
      expect(Math.sign(layoutHP(best!.rows) - cards[stage].hp)).toBe(Math.sign(target - score));
      expect(() => validateWorld(withRows(file, stage, best!.rows))).not.toThrow();
    }
    expect(JSON.stringify(file)).toBe(before);
  }, 30000);
});

it('keeps a remodelled level’s HP between its neighbours’', () => {
  const hps = [14, 15, 21, 60, 50, 82];
  expect(hpRange(hps, 0)).toEqual({ min: 1, max: 15 });
  expect(hpRange(hps, 1)).toEqual({ min: 14, max: 21 });
  expect(hpRange(hps, 5)).toEqual({ min: 50, max: 82 });
  // Already out of order: it may stay, or move towards its neighbours.
  expect(hpRange(hps, 3)).toEqual({ min: 21, max: 60 });
  expect(hpRange(hps, 4)).toEqual({ min: 50, max: 82 });
  expect(hpRange([10, 20, 0], 1)).toEqual({ min: 10, max: 20 });
});
