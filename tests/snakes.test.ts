import { describe, expect, it } from 'vitest';
import jungle from '../public/worlds/jungle-ruins.json';
import { BITE, PADDLE, SIM, SNAKE } from '../src/gameplay/config';
import { validateWorld } from '../src/content/authoredWorlds';
import { EventBus } from '../src/engine/core/EventBus';
import { Random } from '../src/engine/core/Random';
import type { GameEvents } from '../src/gameplay/events';
import { validateHazards, type HazardDef } from '../src/gameplay/hazards/hazards';
import { SnakeSystem } from '../src/gameplay/hazards/snakes/snakes';
import type { Paddle } from '../src/gameplay/types';
import { World } from '../src/gameplay/World';
import { CLASSIC, classicCampaign } from './support/worlds';

const LEFT: HazardDef = { kind: 'snake', x: -14, y: -7.4, reach: 7 };

function paddleAt(x: number): Paddle {
  return {
    x,
    px: x,
    y: PADDLE.y,
    width: PADDLE.width,
    vx: 0,
    shove: 0,
    tilt: 0,
    slide: 0,
    lean: 0,
    hitTime: -10,
  };
}

/** A system with one snake that has just begun its warning, aimed at a paddle at `aimX`. */
function warned(aimX: number): { sys: SnakeSystem; paddle: Paddle; bites: number[] } {
  const events = new EventBus<GameEvents>();
  const bites: number[] = [];
  events.on('paddleBitten', ({ x }) => bites.push(x));
  const sys = new SnakeSystem(new Random(7), events);
  sys.load([LEFT], 0);
  const paddle = paddleAt(aimX);
  sys.items[0].timer = 0;
  sys.update(SIM.step, paddle, [], true);
  expect(sys.items[0].state).toBe('warn');
  return { sys, paddle, bites };
}

function run(sys: SnakeSystem, paddle: Paddle, seconds: number, live = true): void {
  for (let t = 0; t < seconds; t += SIM.step) sys.update(SIM.step, paddle, [], live);
}

describe('wall snakes', () => {
  it('bites a paddle that stays where it was aimed, once per strike, and shoves it towards the centre', () => {
    const { sys, paddle, bites } = warned(-9);
    run(sys, paddle, SNAKE.warn[0] + SNAKE.strike + SNAKE.hold + 0.05);
    expect(bites).toHaveLength(1);
    expect(paddle.shove).toBe(BITE.distance);
  });

  it('misses a paddle that moves away during the warning', () => {
    const { sys, paddle, bites } = warned(-9);
    paddle.x = 0;
    run(sys, paddle, SNAKE.warn[0] + SNAKE.strike + SNAKE.hold + SNAKE.retract + 0.1);
    expect(bites).toHaveLength(0);
    expect(paddle.shove).toBe(0);
    expect(sys.items[0].state).toBe('idle');
  });

  it('never reaches further than its reach', () => {
    const { sys, paddle } = warned(10);
    const h = sys.items[0];
    expect(Math.hypot(h.targetX - LEFT.x, h.targetY - LEFT.y)).toBeLessThanOrEqual(LEFT.reach + 1e-9);
    let furthest = 0;
    for (let t = 0; t < 2; t += SIM.step) {
      sys.update(SIM.step, paddle, [], true);
      furthest = Math.max(furthest, Math.hypot(h.headX - LEFT.x, h.headY - LEFT.y));
    }
    expect(furthest).toBeLessThanOrEqual(LEFT.reach + 1e-9);
  });

  it('only counts down while the ball is in play', () => {
    const sys = new SnakeSystem(new Random(1), new EventBus<GameEvents>());
    sys.load([LEFT], 0);
    const before = sys.items[0].timer;
    run(sys, paddleAt(-9), 5, false);
    expect(sys.items[0].timer).toBe(before);
    expect(sys.items[0].state).toBe('idle');
  });

  it('lets only one snake strike at a time', () => {
    const sys = new SnakeSystem(new Random(3), new EventBus<GameEvents>());
    sys.load([LEFT, { ...LEFT, x: 14 }], 1);
    const paddle = paddleAt(0);
    for (let t = 0; t < 60; t += SIM.step) {
      sys.update(SIM.step, paddle, [], true);
      expect(sys.items.filter((h) => h.state !== 'idle').length).toBeLessThanOrEqual(1);
    }
  });

  it('a bite pushes the paddle towards the centre, ignoring input, then returns control', () => {
    const world = new World(CLASSIC);
    world.newGame(1);
    world.paddle.x = world.paddle.px = -8;
    world.paddle.shove = BITE.distance;
    // Input pulling the other way is ignored while the shove plays out.
    let steps = 0;
    while (world.paddle.shove !== 0 && steps++ < 1000) world.step(SIM.step, { targetX: -12, axis: 0, action: false });
    expect(steps * SIM.step).toBeLessThan(0.45);
    expect(world.paddle.x).toBeCloseTo(-8 + BITE.distance, 9);
    world.step(SIM.step, { targetX: -12, axis: 0, action: false });
    expect(world.paddle.x).toBeLessThan(-8 + BITE.distance);
  });
});

describe('Jungle Ruins snakes', () => {
  it('ships with a snake on each side', () => {
    const data = validateWorld(jungle);
    expect(data.hazards).toHaveLength(2);
    expect(data.hazards!.map((h) => (h.kind === 'snake' ? Math.sign(h.x) : 0)).sort((a, b) => a - b)).toEqual([-1, 1]);
  });

  it('loads the world hazards into the simulation and clears them for worlds without any', () => {
    const world = new World(classicCampaign({ space: { hazards: validateHazards(jungle.hazards) } }));
    world.newGame(5, 0);
    expect(world.snakes.items).toHaveLength(2);
    world.loadLevel(10);
    expect(world.snakes.items).toHaveLength(0);
  });

  it('rejects malformed hazards', () => {
    expect(() => validateHazards([{ kind: 'dragon', x: 1, y: 1, reach: 3 }])).toThrow('unknown kind');
    expect(() => validateHazards([{ kind: 'snake', x: 1, y: 1, reach: 100 }])).toThrow('invalid reach');
    expect(() => validateWorld({ ...jungle, hazards: 'snakes' })).toThrow('Hazards must be a list');
    expect(() => validateHazards([{ ...LEFT, body: [] }])).toThrow('body must be');
    expect(() => validateHazards([{ ...LEFT, body: [{ x: 'a', y: 1 }] }])).toThrow('body must be');
  });

  it('keeps each Jungle snake draped over its own side of the arena', () => {
    for (const h of validateHazards(jungle.hazards)) {
      if (h.kind !== 'snake') continue;
      expect(h.body!.length).toBeGreaterThan(2);
      // The body runs from off to the side towards the den, so a lunge pulls it along the rocks.
      for (const p of h.body!) expect(Math.sign(p.x)).toBe(Math.sign(h.x));
      expect(Math.abs(h.body![0].x)).toBeGreaterThan(Math.abs(h.x) + h.reach);
    }
  });
});

describe('snakes on the ambience cycle', () => {
  const CUES = { warning: 'slideIn', action: 'strike', exit: 'slideOut' } as const;

  function cued(): { sys: SnakeSystem; paddle: Paddle; strikes: () => number } {
    const events = new EventBus<GameEvents>();
    let strikes = 0;
    events.on('snakeStrike', () => strikes++);
    const sys = new SnakeSystem(new Random(3), events);
    sys.cues = { ...CUES };
    sys.load([LEFT], 0);
    // In reach, so every attempt is a strike.
    return { sys, paddle: paddleAt(-11), strikes: () => strikes };
  }

  it('starts a level out of sight and never strikes before it is cued', () => {
    const { sys, paddle, strikes } = cued();
    expect(sys.items[0].presence).toBe(0);
    run(sys, paddle, 30);
    expect(sys.items[0].presence).toBe(0);
    expect(strikes()).toBe(0);
  });

  it('slides in on the warning, strikes from the action until the exit, then slides out once its strike is over', () => {
    const { sys, paddle, strikes } = cued();
    sys.respond('slideIn');
    run(sys, paddle, SNAKE.slide / 2);
    expect(sys.items[0].presence).toBeGreaterThan(0.3);
    expect(sys.items[0].presence).toBeLessThan(0.7);
    run(sys, paddle, SNAKE.slide);
    expect(sys.items[0].presence).toBe(1);
    // In, but not striking until the action.
    run(sys, paddle, 10);
    expect(strikes()).toBe(0);
    sys.respond('strike');
    // Until its first strike lands, which is soon after the cue.
    let waited = 0;
    while (strikes() === 0 && waited < SNAKE.firstStrike[1] + SNAKE.warn[0] + 0.1) {
      sys.update(SIM.step, paddle, [], true);
      waited += SIM.step;
    }
    expect(strikes()).toBe(1);
    // The exit mid-strike    expect(sys.items[0].state).not.toBe('idle');
    sys.respond('slideOut');
    expect(sys.items[0].presence).toBe(1);
    run(sys, paddle, SNAKE.strike + SNAKE.hold + SNAKE.retract + SNAKE.slide + 0.1);
    expect(sys.items[0].presence).toBe(0);
    run(sys, paddle, 20);
    expect(strikes()).toBe(1);
  });

  it('with no warning, slides in on the action and strikes once it is in', () => {
    const { sys, paddle, strikes } = cued();
    sys.respond('strike');
    run(sys, paddle, SNAKE.slide - 0.1);
    expect(strikes()).toBe(0);
    run(sys, paddle, 0.2 + SNAKE.firstStrike[1] + SNAKE.warn[0]);
    expect(strikes()).toBe(1);
  });

  it('keeps its place in the cycle when a life is lost, and starts each level out of sight', () => {
    const { sys, paddle } = cued();
    sys.respond('slideIn');
    run(sys, paddle, SNAKE.slide + 0.1);
    sys.reset();
    expect(sys.items[0].presence).toBe(1);
    sys.reset(true);
    expect(sys.items[0].presence).toBe(0);
  });

  it('is always in, striking on its own timer, without cues', () => {
    const events = new EventBus<GameEvents>();
    const sys = new SnakeSystem(new Random(3), events);
    sys.load([LEFT], 0);
    expect(sys.items[0].presence).toBe(1);
    sys.respond('slideOut');
    // Responses only matter to a world that cues them; without cues it keeps striking as before.
    expect(sys.items[0].presence).toBe(1);
  });

  it('Jungle Ruins slides its snakes in on the warning, strikes on the action and slides them out on the exit', () => {
    const data = validateWorld(jungle);
    expect(data.hazardCues).toEqual({ snakes: CUES });
  });
});
