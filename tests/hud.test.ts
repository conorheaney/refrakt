import { describe, expect, it } from 'vitest';
import { clock, parseClock } from '../src/app/clock';
import { PLAYER, SIM, TIME_LIMIT } from '../src/gameplay/config';
import { POWERUPS } from '../src/gameplay/powerups/powerUps';
import { PowerUpKind } from '../src/gameplay/types';
import { timeLimitOf } from '../src/content/levels';
import { World } from '../src/gameplay/World';
import { CLASSIC } from './support/worlds';

const IDLE = { targetX: 0, axis: 0, action: false };

describe('HUD level timer', () => {
  it('reads m:ss, and h:mm:ss past an hour', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(9.9)).toBe('0:09');
    expect(clock(75)).toBe('1:15');
    expect(clock(3600 + 62)).toBe('1:01:02');
  });

  it('reads a typed time back, as m:ss or plain seconds', () => {
    expect(['1:30', ' 0:05 ', '90', '59:59'].map(parseClock)).toEqual([90, 5, 90, 3599]);
    expect(['', '1:75', '1:5', '-3', '1.5', 'abc'].map(parseClock)).toEqual([null, null, null, null, null, null]);
  });

  it('counts game time on the level, starts again on the next, and stops once the level is cleared', () => {
    const world = new World(CLASSIC);
    world.newGame(1);
    for (let t = 0; t < 2; t += SIM.step) world.step(SIM.step, IDLE);
    expect(world.levelTime).toBeCloseTo(2, 1);
    world.phase = 'cleared';
    const cleared = world.levelTime;
    for (let t = 0; t < 1; t += SIM.step) world.step(SIM.step, IDLE);
    expect(world.levelTime).toBe(cleared);
    world.loadLevel(world.levelIndex + 1);
    expect(world.levelTime).toBe(0);
  });
});

describe('time goal', () => {
  const step = (world: World, seconds: number): void => {
    for (let t = 0; t < seconds; t += SIM.step) world.step(SIM.step, IDLE);
  };

  it('is 1:00 on levels 1-5 of legacy worlds and 2:00 on 6-10, unless the level sets its own', () => {
    const limits = Array.from({ length: 20 }, (_, i) => CLASSIC.timeLimit(i));
    const world = [60, 60, 60, 60, 60, 120, 120, 120, 120, 120];
    expect(limits).toEqual([...world, ...world]);
    expect(timeLimitOf({ name: 'A', rows: [], timeLimit: 45 }, 7)).toBe(45);
  });

  it('stops everything once at 0, except in the demo or once the level is cleared', () => {
    for (const exempt of ['none', 'demo', 'cleared']) {
      const world = new World(CLASSIC);
      world.demo = exempt === 'demo';
      world.newGame(1);
      let ups = 0;
      world.events.on('timeUp', () => ups++);
      world.levelTime = 59.5;
      if (exempt === 'cleared') world.phase = 'cleared';
      const { time } = world;
      step(world, 2);
      expect(ups).toBe(exempt === 'none' ? 1 : 0);
      expect(world.time - time).toBeCloseTo(exempt === 'none' ? 0.5 : 2, 1);
    }
  });

  it('counts a last brick broken as the time runs out', () => {
    const world = new World(CLASSIC);
    world.newGame(1);
    world.levelTime = 60;
    world.brickField.remaining = 0;
    step(world, 0.1);
    expect([world.phase, world.timedOut]).toEqual(['cleared', false]);
  });

  it('sells time for any life but the last', () => {
    const world = new World(CLASSIC);
    world.newGame(1);
    expect(world.buyTime()).toBe(false);
    for (const lives of [2, 1]) {
      world.levelTime = world.timeLimit;
      step(world, 0.1);
      expect(world.buyTime()).toBe(true);
      expect(world.lives).toBe(lives);
      expect(world.timeLeft).toBeCloseTo(TIME_LIMIT.extra);
    }
    world.levelTime = world.timeLimit;
    step(world, 0.1);
    expect(world.buyTime()).toBe(false);
    expect([world.lives, world.timedOut]).toEqual([1, true]);
  });

  it('restarts with the score the level began with, and never more lives', () => {
    const world = new World(CLASSIC);
    world.newGame(1);
    world.score = 700;
    world.loadLevel(1);
    for (const [now, after] of [
      [5, 3],
      [2, 2],
    ]) {
      world.lives = now;
      world.score = 9000;
      world.restartLevel();
      expect([world.levelIndex, world.score, world.lives]).toEqual([1, 700, after]);
    }
  });
});

describe('lives', () => {
  it('start at 3 and never go above 5', () => {
    expect(PLAYER.lives).toBe(3);
    expect(PLAYER.maxLives).toBe(5);
    const world = new World(CLASSIC);
    world.newGame(1);
    for (let i = 0; i < 6; i++) POWERUPS[PowerUpKind.Life].onCollect?.(world, 0, 0);
    expect(world.lives).toBe(5);
  });
});
