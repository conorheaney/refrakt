import { describe, expect, it } from 'vitest';
import { clock, parseClock } from '../src/app/clock';
import { COMBO, PLAYER, SIM } from '../src/gameplay/config';
import { POWERUPS } from '../src/gameplay/powerups/powerUps';
import { PowerUpKind } from '../src/gameplay/types';
import { extraTimeOf, timeLimitOf } from '../src/content/levels';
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

  it('counts game time with a ball in play, starts again on the next, and stops once the level is cleared', () => {
    const world = new World(CLASSIC);
    world.newGame(1);
    for (let t = 0; t < 1; t += SIM.step) world.step(SIM.step, IDLE);
    expect(world.levelTime).toBe(0); // the ball is still on the paddle
    world.phase = 'live';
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

  it('sells 10 more seconds on levels 1-5, 20 on 6-10 and 30 on 11-15', () => {
    expect([0, 4, 5, 9, 10, 14].map(extraTimeOf)).toEqual([10, 10, 20, 20, 30, 30]);
  });

  it('takes one life at 0, except in the demo or once the level is cleared', () => {
    for (const exempt of ['none', 'demo', 'cleared']) {
      const world = new World(CLASSIC);
      world.demo = exempt === 'demo';
      world.newGame(1);
      const lost: string[] = [];
      world.events.on('timeUp', () => lost.push('up'));
      world.events.on('lifeLost', ({ cause, lives }) => lost.push(`${cause} ${lives}`));
      world.levelTime = 59.5;
      world.step(SIM.step, { ...IDLE, action: true });
      if (exempt === 'cleared') world.phase = 'cleared';
      step(world, 1);
      expect(lost).toEqual(exempt === 'none' ? ['up', 'time 2'] : []);
      expect(world.phase === 'respawn').toBe(exempt === 'none');
    }
  });

  it('counts a last brick broken as the time runs out', () => {
    const world = new World(CLASSIC);
    world.newGame(1);
    world.levelTime = 60;
    world.brickField.remaining = 0;
    step(world, 0.1);
    expect([world.phase, world.lives]).toEqual(['cleared', PLAYER.lives]);
  });

  it('sells more time for another life, but never the last, and only once it has run out', () => {
    for (const [lives, given] of [
      [3, true],
      [2, false],
    ] as const) {
      const world = new World(CLASSIC);
      world.newGame(1);
      world.lives = lives;
      expect(world.continueLevel()).toBe(false);
      world.levelTime = world.timeLimit;
      step(world, 0.1);
      expect([world.phase, world.lives, world.secondsLeft]).toEqual(['respawn', lives - 1, 0]);
      expect(world.continueLevel()).toBe(given);
      expect(world.continueLevel()).toBe(false);
      expect([world.lives, world.secondsLeft]).toEqual([1, given ? 10 : 0]);
    }
  });

  it('takes one life, not two, when the ball goes as the time runs out', () => {
    const world = new World(CLASSIC);
    world.newGame(1);
    world.levelTime = world.timeLimit;
    world.loseLife();
    expect([world.lives, world.canContinue]).toEqual([PLAYER.lives - 1, true]);
  });

  it('waits after a lost ball until the next is launched, adding nothing', () => {
    const world = new World(CLASSIC);
    world.newGame(1);
    world.levelTime = 59;
    world.loseLife();
    step(world, PLAYER.respawnDelay + 1);
    expect([world.phase, world.levelTime]).toEqual(['serve', 59]);
    world.step(SIM.step, { ...IDLE, action: true });
    step(world, 0.1);
    expect(world.timeLeft).toBeLessThan(1);
    expect(world.lives).toBe(PLAYER.lives - 1);
  });

  it('ends the game when it takes the last life', () => {
    const world = new World(CLASSIC);
    world.newGame(1);
    world.lives = 1;
    world.levelTime = world.timeLimit;
    step(world, 0.1);
    expect([world.phase, world.lives]).toEqual(['over', 0]);
  });

  it('forfeits a running combo like a lost ball', () => {
    const world = new World(CLASSIC);
    world.newGame(1);
    for (let i = 0; i < COMBO.start + 1; i++) world.brickBroken(50, 0, 5);
    const lost: number[] = [];
    world.events.on('comboEnded', (e) => lost.push(e.lost));
    world.events.on('lifeLost', (e) => lost.push(e.missedCombo));
    world.levelTime = world.timeLimit;
    step(world, 0.1);
    expect(lost).toEqual([COMBO.bonus + 50, COMBO.bonus + 50]);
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
