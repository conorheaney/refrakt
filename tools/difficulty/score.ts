import { authoredEntry, validateWorld } from '../../src/content/authoredWorlds';
import { Campaign } from '../../src/content/campaign';
import { sweepCircleAabb } from '../../src/gameplay/arena/collision';
import { BALL, GRID, PADDLE } from '../../src/gameplay/config';
import { BrickKind } from '../../src/gameplay/types';
import { World } from '../../src/gameplay/World';
import { profiles, type Condition, type Skill } from './player';
import { averagePlay, type Play } from './play';
import type { Batch } from './simulate';

type Runs = Batch[number];
/** The editor simulates one player, with and without the hazard. The command line adds the others. */
export type Experiment = {
  file: unknown;
  rounds: number;
  batches: Record<'fresh' | 'noWisps', Batch> & Partial<Record<Condition, Batch>>;
};

/** The same experiment with only one of its players. */
export function onlyPlayer({ batches, ...experiment }: Experiment, skill: Skill): Experiment {
  const kept = Object.entries(batches).map(([condition, batch]) => [
    condition,
    batch.map((runs) => runs.filter((run) => run.skill === skill)),
  ]);
  return { ...experiment, batches: Object.fromEntries(kept) as Experiment['batches'] };
}

/** Approximate initial obstruction. Count direct shots that would strike another brick first.
 * Treat all phase bricks as solid. Bank shots and later openings belong to the simulation. */
export function obstruction(world: World) {
  const bricks = world.bricks.filter((b) => b.alive);
  const y = world.paddle.y + PADDLE.halfH + BALL.radius;
  const left = world.shieldLeft + world.paddle.width / 2;
  const right = world.shieldRight - world.paddle.width / 2;
  let shots = 0;
  let blocked = 0;
  const hit = { t: 0, nx: 0, ny: 0 };
  for (let i = 0; i <= 16; i++) {
    const x = left + ((right - left) * i) / 16;
    for (const target of bricks) {
      if (target.kind === BrickKind.Steel) continue;
      const dx = target.x - x,
        dy = target.y - y;
      if (Math.abs(Math.atan2(dx, dy)) > PADDLE.maxBounceAngle) continue;
      let first,
        distance = Infinity;
      for (const b of bricks) {
        if (sweepCircleAabb(x, y, dx, dy, BALL.radius, b.x, b.y, GRID.halfW, GRID.halfH, hit) && hit.t < distance) {
          first = b;
          distance = hit.t;
        }
      }
      shots++;
      if (first !== target) blocked++;
    }
  }
  return shots ? blocked / shots : 0;
}

export function summary(runs: Runs) {
  const times = runs.map((r) => r.time).sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  return { clears: runs.filter((r) => r.clear).length, time: (times[mid] + times[times.length - 1 - mid]) / 2 };
}

/** One-based positions within a single skill, matching the replay selector. */
export function failedSeeds(runs: Runs) {
  return runs.flatMap((run, i) => (run.clear ? [] : [i + 1]));
}

const skillsIn = (runs: Runs): string[] => Object.keys(profiles).filter((skill) => runs.some((r) => r.skill === skill));

function bySkill(runs: Runs) {
  return Object.fromEntries(
    ['all', ...skillsIn(runs)].map((skill) => {
      const selected = skill === 'all' ? runs : runs.filter((r) => r.skill === skill);
      const { time, clears } = summary(selected);
      return [
        skill,
        { clears, time: +time.toFixed(1), failedSeeds: skill === 'all' ? undefined : failedSeeds(selected) },
      ];
    }),
  );
}

/** What the overall score is made of: each part's share, before the world's levels are spread over 3 to 9. */
export const weights = { failure: 0.3, pressure: 0.25, hp: 0.15, speed: 0.1, hazard: 0.1, blocked: 0.1 } as const;
export type Part = keyof typeof weights;
export type Components = Record<Part, number>;

/** What a world's levels are rated against: its toughest, slowest and fastest levels, and its lowest and highest totals. */
export interface Scale {
  maxHP: number;
  minSpeed: number;
  speeds: number;
  low: number;
  spread: number;
}

const scaled = (r: Components, { maxHP, minSpeed, speeds }: Omit<Scale, 'low' | 'spread'>): Components => ({
  ...r,
  hp: r.hp / maxHP,
  speed: (r.speed - minSpeed) / speeds,
});
const total = (parts: Components): number =>
  (Object.keys(weights) as Part[]).reduce((sum, part) => sum + weights[part] * parts[part], 0);

export function scaleOf(rows: readonly Components[]): Scale {
  const all = rows.map((r) => r.speed);
  const minSpeed = Math.min(...all);
  const limits = { maxHP: Math.max(...rows.map((r) => r.hp)) || 1, minSpeed, speeds: Math.max(...all) - minSpeed || 1 };
  const totals = rows.map((r) => total(scaled(r, limits)));
  const low = Math.min(...totals);
  return { ...limits, low, spread: Math.max(...totals) - low || 1 };
}

/** A level's score, unrounded, on the scale of a world's results: past 3 or 9 if it is easier or harder than all of them. */
export function scoreOn(scale: Scale, row: Components): number {
  return 3 + (6 * (total(scaled(row, scale)) - scale.low)) / scale.spread;
}

/** Rates a whole world's levels against each other. `parts` are each level's inputs scaled to their full weight. */
export function rate(rows: readonly Components[]): { score: number; parts: Components }[] {
  const scale = scaleOf(rows);
  return rows.map((row) => ({ score: +scoreOn(scale, row).toFixed(1), parts: scaled(row, scale) }));
}

/** How the Fresh attempts ended. `times`: every clear's time in order, so a shorter time goal can be estimated. */
function outcomes(runs: Runs) {
  const failed = runs.filter((r) => !r.clear);
  const left = failed.map((r) => r.remaining).sort((a, b) => a - b);
  return {
    clock: failed.filter((r) => !r.out).length,
    lives: failed.filter((r) => r.out).length,
    left: left.length ? left[Math.floor(left.length / 2)] : 0,
    losses: +(runs.reduce((sum, r) => sum + r.losses, 0) / runs.length).toFixed(2),
    times: runs
      .filter((r) => r.clear)
      .map((r) => +r.time.toFixed(1))
      .sort((a, b) => a - b),
  };
}

/** How the Fresh attempts were played, on average. */
function played(runs: Runs): { all: Play } | undefined {
  if (runs.some((r) => !r.play)) return undefined;
  return { all: averagePlay(runs.map((r) => r.play!)) };
}

/** Summarises each simulated level. `stages`: which levels the batches hold (all of them unless given). */
export function measure({ file, rounds, batches }: Experiment, stages?: readonly number[]) {
  const entry = authoredEntry(validateWorld(file));
  const world = new World(new Campaign([entry]));
  const conditions = Object.keys(batches) as Condition[];
  return (stages ?? entry.levels.map((_, stage) => stage)).map((stage, at) => {
    const level = entry.levels[stage];
    world.newGame(1, stage);
    const fresh = batches.fresh[at];
    const n = rounds * skillsIn(fresh).length;
    for (const condition of conditions) {
      const runs = batches[condition]![at];
      if (runs.length !== n || runs.some((r, i) => r.seed !== fresh[i].seed || r.skill !== fresh[i].skill))
        throw new Error('Unmatched trials on ' + level.name);
    }
    const hp = world.bricks.reduce((sum, b) => sum + (b.alive && b.kind !== BrickKind.Steel ? b.hp : 0), 0);
    const { clears, time } = summary(fresh);
    const comparisons = Object.fromEntries(conditions.map((key) => [key, bySkill(batches[key]![at])]));
    return {
      clears,
      time: +time.toFixed(1),
      hp,
      speed: world.ballSpeed,
      blocked: obstruction(world),
      failure: 1 - clears / n,
      pressure: time / world.timeLimit,
      // Signed change in failure rate. A helpful deflection can reduce difficulty.
      hazard: (comparisons.noWisps.all.clears - clears) / n,
      comparisons,
      outcomes: outcomes(fresh),
      play: played(fresh),
    };
  });
}

export function score(experiment: Experiment) {
  const rows = measure(experiment);
  const rated = rate(rows);
  return rows.map((r, i) => ({
    score: rated[i].score,
    ...r.comparisons.fresh.all,
    comparisons: r.comparisons,
    blocked: +r.blocked.toFixed(3),
    hazard: +r.hazard.toFixed(3),
  }));
}
