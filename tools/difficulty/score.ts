import { authoredEntry, validateWorld } from '../../src/content/authoredWorlds';
import { Campaign } from '../../src/content/campaign';
import { sweepCircleAabb } from '../../src/gameplay/arena/collision';
import { BALL, GRID, PADDLE } from '../../src/gameplay/config';
import { BrickKind } from '../../src/gameplay/types';
import { World } from '../../src/gameplay/World';
import { conditions, profiles, type Condition } from './player';
import type { Batch } from './simulate';

type Runs = Batch[number];
export type Experiment = { file: unknown; rounds: number; batches: Record<Condition, Batch> };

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

function bySkill(runs: Runs) {
  return Object.fromEntries(
    ['all', ...Object.keys(profiles)].map((skill) => {
      const selected = skill === 'all' ? runs : runs.filter((r) => r.skill === skill);
      const { time, clears } = summary(selected);
      return [
        skill,
        { clears, time: +time.toFixed(1), failedSeeds: skill === 'all' ? undefined : failedSeeds(selected) },
      ];
    }),
  );
}

export function score({ file, rounds, batches }: Experiment) {
  const entry = authoredEntry(validateWorld(file));
  const world = new World(new Campaign([entry]));
  const n = rounds * Object.keys(profiles).length;
  const rows = entry.levels.map((level, stage) => {
    world.newGame(1, stage);
    const fresh = batches.fresh[stage];
    for (const condition of conditions) {
      const runs = batches[condition][stage];
      if (runs.length !== n || runs.some((r, i) => r.seed !== fresh[i].seed || r.skill !== fresh[i].skill))
        throw new Error('Unmatched trials on ' + level.name);
    }
    const hp = world.bricks.reduce((sum, b) => sum + (b.alive && b.kind !== BrickKind.Steel ? b.hp : 0), 0);
    const { clears, time } = summary(fresh);
    const comparisons = Object.fromEntries(conditions.map((key) => [key, bySkill(batches[key][stage])]));
    return {
      hp,
      speed: world.ballSpeed,
      blocked: obstruction(world),
      failure: 1 - clears / n,
      pressure: time / world.timeLimit,
      // Signed change in failure rate. A helpful deflection can reduce difficulty.
      hazard: (comparisons.noWisps.all.clears - clears) / n,
      comparisons,
    };
  });
  const maxHP = Math.max(...rows.map((r) => r.hp));
  const speeds = rows.map((r) => r.speed);
  const minSpeed = Math.min(...speeds);
  const span = Math.max(...speeds) - minSpeed;
  const raw = rows.map(
    (r) =>
      0.3 * r.failure +
      0.25 * r.pressure +
      (0.15 * r.hp) / maxHP +
      (0.1 * (r.speed - minSpeed)) / span +
      0.1 * r.hazard +
      0.1 * r.blocked,
  );
  const low = Math.min(...raw),
    spread = Math.max(...raw) - low;
  return rows.map((r, i) => ({
    score: +(3 + (6 * (raw[i] - low)) / spread).toFixed(1),
    ...r.comparisons.fresh.all,
    comparisons: r.comparisons,
    blocked: +r.blocked.toFixed(3),
    hazard: +r.hazard.toFixed(3),
  }));
}
