import type { Attempt } from '../../src/app/recordAttempts';
import { Campaign } from '../../src/content/campaign';
import { authoredEntry, type AuthoredWorld } from '../../src/content/authoredWorlds';
import { SIM } from '../../src/gameplay/config';
import { ReplayWorld, type Recording } from '../../src/gameplay/Replay';
import { POWERUPS } from '../../src/gameplay/powerups/powerUps';
import { TAIL, watchPlay, type Play, type Span } from '../../tools/difficulty/play';
import { BrickKind } from '../../src/gameplay/types';
import type { World } from '../../src/gameplay/World';

/** What happened in one attempt, for the replay's list and timeline. Times are in simulation ticks. */
export interface Trace {
  outcome: Attempt['outcome'];
  /** Seconds on the level's clock. */
  seconds: number;
  ticks: number;
  total: number;
  left: number;
  returns: number;
  /** Bricks left each time it changed, from the start. */
  bricks: [tick: number, left: number][];
  moments: { tick: number; kind: 'life' | 'power'; label: string }[];
  /** The longest stretch of play without a breakable brick being hit. */
  gap: Span;
  /** How it was played, and when: shots that hit nothing, and balls on their way from a low wall. */
  play: Play;
  wasted: Span[];
  rebounds: Span[];
}

/**
 * Follows an attempt on `world` from just after its level loads. `tick`: the step being played. Call `step` after every
 * step, and `finish` at the end.
 */
export function traceRun(world: World, tick: () => number): { step: () => void; finish: () => Trace } {
  const watch = watchPlay(world, tick);
  const bricks: Trace['bricks'] = [[0, world.bricksRemaining]];
  const moments: Trace['moments'] = [];
  const total = world.bricksRemaining;
  let returns = 0;
  let served = false;
  let last = 0;
  let gap: Span = [0, 0];
  const since = (now: number): void => {
    if (served && now - last > gap[1] - gap[0]) gap = [last, now];
    last = now;
  };
  const count = (): void => {
    if (world.bricksRemaining !== bricks[bricks.length - 1][1]) bricks.push([tick(), world.bricksRemaining]);
  };
  const off = [
    world.events.on('ballLaunched', () => {
      if (!served) last = tick();
      served = true;
    }),
    world.events.on('ballPaddle', () => void returns++),
    world.events.on('brickHit', ({ brick }) => {
      if (brick.kind !== BrickKind.Steel) since(tick());
    }),
    world.events.on('brickDestroyed', () => {
      since(tick());
      count();
    }),
    world.events.on('brickSpawned', count),
    world.events.on('powerUpCollected', ({ kind }) =>
      moments.push({ tick: tick(), kind: 'power', label: POWERUPS[kind].name.toLowerCase() }),
    ),
    world.events.on('lifeLost', ({ cause }) => {
      since(tick());
      // The wait for the next serve is not play.
      served = false;
      moments.push({ tick: tick(), kind: 'life', label: cause === 'time' ? 'time up' : 'ball lost' });
    }),
  ];
  const finish = (): Trace => {
    since(tick());
    for (const stop of off) stop();
    return {
      outcome: world.phase === 'cleared' ? 'clear' : world.timeLeft > 0 ? 'lost' : 'timeout',
      seconds: Math.min(world.levelTime, world.timeLimit),
      ticks: tick(),
      total,
      left: world.bricksRemaining,
      returns,
      bricks,
      moments,
      gap,
      ...watch.finish(),
    };
  };
  return { step: watch.step, finish };
}

/** Plays a recording through without drawing it, to see what happened in it. */
export function traceRecording(file: AuthoredWorld, tape: Recording): Trace {
  const world = new ReplayWorld(new Campaign([authoredEntry(file)]));
  world.begin(tape);
  // A step is counted as it starts, as the recorder does.
  let tick = 0;
  const trace = traceRun(world, () => tick);
  while (world.tick < tape.ticks) {
    tick = world.tick + 1;
    world.advance();
    trace.step();
  }
  return trace.finish();
}

/** Seconds from there being TAIL bricks left to the end; null when it never got that far (or started there). */
export function tailSeconds(trace: Trace): number | null {
  if (trace.total <= TAIL) return null;
  const from = trace.bricks.find(([, left]) => left <= TAIL);
  return from ? (trace.ticks - from[0]) * SIM.step : null;
}
export const gapSeconds = (trace: Trace): number => (trace.gap[1] - trace.gap[0]) * SIM.step;
