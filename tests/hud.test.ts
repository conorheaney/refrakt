import { describe, expect, it } from 'vitest';
import { clock } from '../src/app/clock';
import { PLAYER, SIM } from '../src/gameplay/config';
import { POWERUPS } from '../src/gameplay/powerups/powerUps';
import { PowerUpKind } from '../src/gameplay/types';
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
