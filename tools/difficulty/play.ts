import type { Ball } from '../../src/gameplay/types';
import { BrickKind } from '../../src/gameplay/types';
import type { World } from '../../src/gameplay/World';

/** How many bricks count as the finish of a level: the last few are often what the clock is lost on. */
export const TAIL = 3;

/**
 * Where an attempt's seconds on the level's clock went. Each second counts once, so they add up to the time played:
 * with TAIL bricks or fewer left it is the finish, whatever else happens. With several balls in play it is hitting.
 */
export const TIMES = ['hitting', 'wasted', 'rebounds', 'finish', 'held'] as const;
export type Times = Record<(typeof TIMES)[number], number>;

/** How an attempt went, or how several did on average. */
export interface Play {
  /** Serves and returns, and those that came back, or were lost, without hitting a breakable brick. */
  shots: number;
  wasted: number;
  /** Times a falling ball turned back up off a low wall, before the paddle could play it. */
  rebounds: number;
  /** Lives lost to a dropped ball. */
  losses: number;
  /** The longest spell without hitting a breakable brick, in seconds (the median, over several attempts). */
  gap: number;
  times: Times;
}
/** From and to, in the units of the clock given to watchPlay. */
export type Span = [from: number, to: number];

interface Flight {
  ball: Ball;
  from: number;
  /** Going down at the end of the last step. */
  falling: boolean;
  /** Started by the paddle, rather than split from another ball. */
  shot: boolean;
  hits: number;
  seconds: number;
  /** Since when it has been on its way from a low wall. */
  rebound?: number;
}

/**
 * Follows an attempt on `world`, from just after its level loads. Call `step` after every step and `finish` at the end.
 * `now` is the clock for the spans, which the replay's timeline shows.
 */
export function watchPlay(world: World, now: () => number = () => 0) {
  const times: Times = { hitting: 0, wasted: 0, rebounds: 0, finish: 0, held: 0 };
  const flights = new Map<Ball, Flight>();
  const wasted: Span[] = [];
  const rebounds: Span[] = [];
  const total = world.bricksRemaining;
  /** Balls that met a wall in this step, and those that met anything else. */
  const walls = new Set<Ball>();
  const others = new Set<Ball>();
  let shots = 0;
  let losses = 0;
  let clock = world.levelTime;
  let left = total;
  let hitAt = clock;
  let gap = 0;

  /** The ball an event at (x, y) is about: it touches that point. */
  function at(x: number, y: number): Ball | undefined {
    let best: Ball | undefined;
    let distance = Infinity;
    for (const ball of world.balls.items) {
      if (!ball.active) continue;
      const d = Math.hypot(ball.x - x, ball.y - y);
      if (d < distance) [best, distance] = [ball, d];
    }
    return best;
  }
  function start(ball: Ball, shot: boolean): void {
    flights.set(ball, { ball, from: now(), falling: ball.dy < 0, shot, hits: 0, seconds: 0 });
  }
  function settle(flight: Flight): void {
    if (flight.rebound !== undefined) rebounds.push([flight.rebound, now()]);
    flight.rebound = undefined;
  }
  /** `over`: the attempt ended with the ball still on its way, so a shot without a hit yet is not a wasted one. */
  function end(flight: Flight, over = false): void {
    settle(flight);
    flights.delete(flight.ball);
    times[flight.hits ? 'hitting' : 'wasted'] += flight.seconds;
    if (!flight.shot || (over && !flight.hits)) return;
    shots++;
    if (!flight.hits) wasted.push([flight.from, now()]);
  }
  function rest(): void {
    gap = Math.max(gap, world.levelTime - hitAt);
    hitAt = world.levelTime;
  }
  function struck(x: number, y: number): void {
    const ball = at(x, y);
    const flight = ball && flights.get(ball);
    if (!flight) return;
    flight.hits++;
    settle(flight);
  }

  const off = [
    world.events.on('ballLaunched', ({ x, y }) => {
      const ball = at(x, y);
      if (ball) start(ball, true);
    }),
    world.events.on('ballPaddle', ({ x, y, caught }) => {
      const ball = at(x, y);
      if (!ball) return;
      others.add(ball);
      const flight = flights.get(ball);
      if (flight) end(flight);
      if (!caught) start(ball, true);
    }),
    world.events.on('ballWall', ({ x, y }) => {
      const ball = at(x, y);
      if (ball) walls.add(ball);
    }),
    world.events.on('shieldHit', ({ x }) => {
      for (const ball of world.balls.items) if (ball.active && ball.x === x) others.add(ball);
    }),
    world.events.on('brickHit', ({ brick, x, y }) => {
      const ball = at(x, y);
      if (ball) others.add(ball);
      if (brick.kind === BrickKind.Steel) return;
      rest();
      struck(x, y);
    }),
    world.events.on('brickDestroyed', ({ brick, cause }) => {
      rest();
      if (cause !== 'ball') return;
      const ball = at(brick.x, brick.y);
      if (ball) others.add(ball);
      struck(brick.x, brick.y);
    }),
    world.events.on('lifeLost', ({ cause }) => {
      rest();
      if (cause === 'ball') losses++;
    }),
  ];

  /** Halfway from the paddle to the lowest brick: a ball turned back below this was as good as at the paddle. */
  function lowLine(): number {
    let lowest = Infinity;
    for (const brick of world.bricks) if (brick.alive && brick.y < lowest) lowest = brick.y;
    return lowest === Infinity ? -Infinity : (world.paddle.y + lowest) / 2;
  }

  function step(): void {
    const elapsed = world.levelTime - clock;
    clock = world.levelTime;
    let inPlay = 0;
    let only: Ball | undefined;
    for (const ball of world.balls.items) {
      const flight = flights.get(ball);
      if (!ball.active || ball.stuck) {
        if (flight) end(flight);
        if (!ball.active) continue;
      } else if (!flight) start(ball, false);
      inPlay++;
      only = ball;
    }
    for (const ball of walls) {
      const flight = flights.get(ball);
      if (flight?.falling && ball.dy > 0 && !others.has(ball) && flight.rebound === undefined && ball.y < lowLine())
        flight.rebound = now();
    }
    const flight = only && flights.get(only);
    if (left <= TAIL && total > TAIL) times.finish += elapsed;
    else if (inPlay !== 1) times.hitting += elapsed;
    else if (!flight) times.held += elapsed;
    else if (flight.rebound !== undefined) times.rebounds += elapsed;
    else flight.seconds += elapsed;
    for (const each of flights.values()) each.falling = each.ball.dy < 0;
    left = world.bricksRemaining;
    walls.clear();
    others.clear();
  }

  function finish(): { play: Play; wasted: Span[]; rebounds: Span[] } {
    rest();
    for (const flight of flights.values()) end(flight, true);
    for (const stop of off) stop();
    return { play: { shots, wasted: wasted.length, rebounds: rebounds.length, losses, gap, times }, wasted, rebounds };
  }
  return { step, finish };
}

/** Several attempts as one: the average of each figure, and the median longest gap. */
export function averagePlay(plays: readonly Play[]): Play {
  const mean = (of: (play: Play) => number): number =>
    +(plays.reduce((sum, play) => sum + of(play), 0) / plays.length).toFixed(2);
  const gaps = plays.map((play) => play.gap).sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  return {
    shots: mean((p) => p.shots),
    wasted: mean((p) => p.wasted),
    rebounds: mean((p) => p.rebounds),
    losses: mean((p) => p.losses),
    gap: +((gaps[mid] + gaps[gaps.length - 1 - mid]) / 2).toFixed(2),
    times: Object.fromEntries(TIMES.map((name) => [name, mean((p) => p.times[name])])) as Times,
  };
}
/** Seconds on the level's clock. */
export const timePlayed = ({ times }: Play): number => TIMES.reduce((sum, name) => sum + times[name], 0);
