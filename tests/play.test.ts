import { describe, expect, it } from 'vitest';
import forest from '../public/worlds/verdant-hollow.json';
import { closestSkill, mainCause } from '../editor/src/assessment';
import { authoredEntry, validateWorld } from '../src/content/authoredWorlds';
import { Campaign } from '../src/content/campaign';
import { SIM } from '../src/gameplay/config';
import { World } from '../src/gameplay/World';
import { averagePlay, timePlayed, watchPlay, type Play } from '../tools/difficulty/play';
import { simulate } from '../tools/difficulty/simulate';

const play = (over: Partial<Omit<Play, 'times'>> = {}, times: Partial<Play['times']> = {}): Play => ({
  shots: 50,
  wasted: 5,
  rebounds: 2,
  losses: 0.2,
  gap: 6,
  ...over,
  times: { hitting: 80, wasted: 5, rebounds: 5, finish: 10, held: 0, ...times },
});

/** A world with one ball in flight, and nothing but the walls, the paddle and `rows` to meet. */
function flight(rows: string[]) {
  const file = validateWorld(forest);
  file.levels[0] = { name: 'Test', rows, powerUpDrops: 0 };
  file.hazard = undefined;
  const world = new World(new Campaign([authoredEntry(file)]));
  world.newGame(1, 0);
  world.setLoadout(null);
  const watch = watchPlay(world, () => world.levelTime);
  const step = (targetX: number | null = null, action = false) => {
    world.step(SIM.step, { targetX, axis: 0, action });
    watch.step();
  };
  step(null, true);
  return { world, watch, step, ball: world.balls.items.find((b) => b.active)! };
}

describe('how an attempt was played', () => {
  it('accounts for every second on the clock, once', () => {
    const runs = simulate(forest, 'fresh', 2, [0, 13]).flat();
    for (const { play: how, time, out } of runs) {
      expect(how!.wasted).toBeLessThanOrEqual(how!.shots);
      expect(how!.gap).toBeLessThanOrEqual(timePlayed(how!) + 0.01);
      if (!out) expect(timePlayed(how!)).toBeCloseTo(time, 1);
    }
    expect(runs.some((r) => r.play!.wasted > 0)).toBe(true);
    expect(runs.some((r) => r.play!.rebounds > 0)).toBe(true);
    expect(simulate(forest, 'tired', 1, [0])[0][0].play).toBeUndefined();
  });

  it('counts a return that hits nothing, but not one still on its way', () => {
    const { watch, step, ball } = flight(['1............']);
    // Straight up and down past the only brick, to be caught again in the middle of the paddle.
    for (let i = 0; i < 3000; i++) {
      if (ball.dy > 0) Object.assign(ball, { dx: 0, dy: 1 });
      const before = ball.dy;
      step(ball.x);
      if (before < 0 && ball.dy > 0) break;
    }
    const { play: how, wasted } = watch.finish();
    expect(how).toMatchObject({ shots: 1, wasted: 1, rebounds: 0, losses: 0 });
    expect(wasted).toHaveLength(1);
    expect(how.times.wasted).toBeGreaterThan(0.5);
  });

  it('counts a falling ball turned back up by a low wall, and not one turned back by the paddle', () => {
    const { world, watch, step, ball } = flight(['1............']);
    step();
    // Down into the left wall, just above the paddle's height.
    const { left } = world.boundary.bounds;
    let turned = false;
    for (let y = world.paddle.y + 1; y < world.paddle.y + 5 && !turned; y += 0.25) {
      Object.assign(ball, { x: left + 4, y, dx: -0.8, dy: -0.6 });
      step(world.paddle.x);
      for (let i = 0; i < 60 && ball.active && !turned; i++) {
        step(20);
        turned = ball.dy > 0;
      }
    }
    expect(turned).toBe(true);
    for (let i = 0; i < 30; i++) step(20);
    const { play: how } = watch.finish();
    expect(how.rebounds).toBe(1);
    expect(how.times.rebounds).toBeCloseTo(30 * SIM.step, 1);
  });

  it('averages attempts, with the median longest gap', () => {
    const mean = averagePlay([play({ gap: 2, losses: 0 }), play({ gap: 4, losses: 1 }), play({ gap: 30, losses: 2 })]);
    expect(mean).toMatchObject({ gap: 4, losses: 1, shots: 50 });
    expect(timePlayed(mean)).toBe(100);
  });
});

describe('what an attempt’s figures say', () => {
  it('names what costs the most', () => {
    expect(mainCause(play()).name).toBe('Brick count');
    expect(mainCause(play({ losses: 1.4 })).name).toBe('Danger');
    expect(mainCause(play({}, { hitting: 60, wasted: 25 })).name).toBe('Wasted shots');
    expect(mainCause(play({}, { hitting: 50, finish: 40 })).name).toBe('Slow finish');
    expect(mainCause(play({}, { hitting: 65, rebounds: 20 })).name).toBe('Low rebounds');
  });

  it('finds the simulated player most like you', () => {
    const simulated = {
      beginner: play({ losses: 2 }, { hitting: 100 }),
      intermediate: play({ losses: 1 }),
      expert: play({ wasted: 15 }, { hitting: 60 }),
    };
    expect(closestSkill(play({ losses: 1.9 }, { hitting: 98 }), simulated)).toBe('beginner');
    expect(closestSkill(play({ wasted: 14 }, { hitting: 62 }), simulated)).toBe('expert');
  });
});
