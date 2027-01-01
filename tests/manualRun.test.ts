import { it, expect } from 'vitest';
import { recordAttempts, type Attempt } from '../src/app/recordAttempts';
import { parseLaunchOptions } from '../src/app/launchOptions';
import { World } from '../src/gameplay/World';
import { SHIPPED_CAMPAIGN } from './support/worlds';
import { manualStats, reached } from '../editor/src/manual';

it('records each original deadline once and starts a fresh attempt on restart', () => {
  expect(parseLaunchOptions('?editorPreview&manualRun&stage=7').editorPreview).toEqual({ stage: 0, manualRun: true });
  const world = new World(SHIPPED_CAMPAIGN);
  const rows: Attempt[] = [];
  recordAttempts(world, (r) => rows.push(r));
  world.newGame(1, 0);
  world.levelTime = world.timeLimit;
  world.loseLife('time');
  world.events.emit('gameOver', { score: 0 });
  expect(rows).toHaveLength(1);
  expect(rows[0].outcome).toBe('timeout');
  world.restartLevel();
  world.levelTime = 12;
  world.lives = 1;
  world.loseLife('ball');
  expect(rows[1]).toMatchObject({ stage: 0, seconds: 12, outcome: 'lost' });
  world.loadLevel(1);
  expect(rows).toHaveLength(2);
  expect(manualStats(rows, 60)).toEqual({ score: 9, clears: 0, time: 60 });
});

it('uses the original clock as the cost of a failed attempt', () => {
  const attempt: Attempt = { stage: 0, outcome: 'clear', seconds: 30, returns: 12, losses: 0 };
  const results = manualStats([attempt, { ...attempt, outcome: 'lost', seconds: 15 }], 60);
  expect(results.time).toBe(45);
  expect(results.clears).toBe(1);
  expect(results.score).toBeCloseTo(6.68, 2);
});

it('knows how far a run got from its last attempt', () => {
  const attempt = { seconds: 40, returns: 5, losses: 0 };
  expect(reached({ ...attempt, stage: 6, outcome: 'timeout' }, 15)).toEqual({ stage: 6, finished: false });
  expect(reached({ ...attempt, stage: 6, outcome: 'lost' }, 15)).toEqual({ stage: 6, finished: false });
  expect(reached({ ...attempt, stage: 6, outcome: 'clear' }, 15)).toEqual({ stage: 7, finished: false });
  expect(reached({ ...attempt, stage: 14, outcome: 'clear' }, 15)).toEqual({ stage: 14, finished: true });
});
