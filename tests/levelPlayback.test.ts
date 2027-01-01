import { it, expect } from 'vitest';
import forest from '../public/worlds/verdant-hollow.json';
import { authoredEntry, validateWorld } from '../src/content/authoredWorlds';
import { Campaign } from '../src/content/campaign';
import { RecordingWorld, ReplayWorld } from '../src/gameplay/Replay';
import { SIM } from '../src/gameplay/config';
import { PowerUpKind } from '../src/gameplay/types';
import type { World } from '../src/gameplay/World';
import { Player } from '../tools/difficulty/player';
import { simulate, trial } from '../tools/difficulty/simulate';

const campaign = new Campaign([authoredEntry(validateWorld(forest))]);
function events(world: World) {
  const log: string[] = [];
  world.events.on('brickHit', ({ brick }) => log.push([world.time, brick.index, brick.hp].join('/')));
  world.events.on('brickDestroyed', ({ brick, cause }) => log.push([world.time, brick.index, cause].join('/')));
  world.events.on('wispPull', ({ x }) => log.push('wisp' + x));
  return log;
}
function state(w: World) {
  return [
    w.time,
    w.paddle.x,
    w.lives,
    w.score,
    w.bricksRemaining,
    ...w.balls.items.filter((b) => b.active).flatMap((b) => [b.x, b.y, b.dx, b.dy]),
  ];
}
it('reconstructs every ball position and brick event from a later level and restarts independently', () => {
  const live = new RecordingWorld(campaign);
  live.newGame(23);
  const player = new Player('intermediate', 'fresh', 23);
  for (let i = 0; i < 500; i++) live.step(SIM.step, player.step(live, i));
  live.loadLevel(7);
  live.setLoadout([PowerUpKind.Multi, PowerUpKind.Fire, PowerUpKind.Life]);
  const log = events(live);
  const frames = [];
  for (let i = 0; i < 10800 && live.phase !== 'over' && live.phase !== 'cleared'; i++) {
    live.step(SIM.step, player.step(live, i + 500));
    frames.push(state(live));
  }
  const replay = new ReplayWorld(campaign);
  const reproduced = events(replay);
  const tape = JSON.parse(JSON.stringify(live.recording));
  for (let pass = 0; pass < 2; pass++) {
    reproduced.length = 0;
    replay.begin(tape);
    for (const [i, expected] of frames.entries()) {
      replay.advance();
      if (JSON.stringify(expected) !== JSON.stringify(state(replay))) throw Error('Replay mismatch at tick ' + i);
    }
    expect(reproduced).toEqual(log);
    expect(log.length).toBeGreaterThan(10);
    expect(replay.tick).toBe(frames.length);
  }
});
it('matches a selected calibrated simulator trial', () => {
  const timing = { delayMs: 220, jitterMs: 133 };
  const run = simulate(forest, 'fresh', 2, [5], timing)[0][3];
  const recorder = new RecordingWorld(campaign);
  trial(recorder, 5, 'fresh', 'intermediate', 1, timing);
  const world = new ReplayWorld(campaign);
  world.begin(recorder.recording);
  while (world.tick < recorder.recording.ticks) world.advance();
  expect(world.bricksRemaining).toBe(run.remaining);
  expect(world.phase === 'cleared').toBe(run.clear);
  expect(state(world)).toEqual(state(recorder));
});
