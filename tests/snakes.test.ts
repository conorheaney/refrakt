import { describe, expect, it } from 'vitest';
import jungle from '../public/worlds/jungle-ruins.json';
import { PADDLE, SIM, SNAKE } from '../src/gameplay/config';
import { SNAKE_DEFAULTS } from '../src/gameplay/hazards/snakes/snakeInfo';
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
    held: false,
    heldX: 0,
    heldGive: 0,
    steer: 0,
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
    run(sys, paddle, SNAKE_DEFAULTS.warn + SNAKE.strike + SNAKE.hold + 0.05);
    expect(bites).toHaveLength(1);
    expect(paddle.shove).toBe(SNAKE_DEFAULTS.shove);
  });

  it("tints the paddle with the world's venom colour while a bite's shove plays out, and only then", () => {
    const { sys, paddle } = warned(-9);
    expect(sys.paddleTint).toBeNull();
    run(sys, paddle, SNAKE_DEFAULTS.warn + SNAKE.strike + SNAKE.hold + 0.05);
    expect(sys.paddleTint?.color).toBe(SNAKE_DEFAULTS.venomColor);
    sys.settings = { ...sys.settings, venomColor: '#ff00ff' };
    expect(sys.paddleTint?.color).toBe('#ff00ff');
    // The shove settled (World eases it to 0): the tint goes with it.
    paddle.shove = 0;
    run(sys, paddle, SIM.step);
    expect(sys.paddleTint).toBeNull();
    // A shove from something else (an icicle) is not a bite.
    paddle.shove = 2;
    run(sys, paddle, SIM.step);
    expect(sys.paddleTint).toBeNull();
  });

  it('misses a paddle that moves away during the warning', () => {
    const { sys, paddle, bites } = warned(-9);
    paddle.x = 0;
    run(sys, paddle, SNAKE_DEFAULTS.warn + SNAKE.strike + SNAKE.hold + SNAKE.retract + 0.1);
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
    world.paddle.shove = SNAKE_DEFAULTS.shove;
    // Input pulling the other way is ignored while the shove plays out.
    let steps = 0;
    while (world.paddle.shove !== 0 && steps++ < 1000) world.step(SIM.step, { targetX: -12, axis: 0, action: false });
    expect(steps * SIM.step).toBeLessThan(0.45);
    expect(world.paddle.x).toBeCloseTo(-8 + SNAKE_DEFAULTS.shove, 9);
    world.step(SIM.step, { targetX: -12, axis: 0, action: false });
    expect(world.paddle.x).toBeLessThan(-8 + SNAKE_DEFAULTS.shove);
  });
});

describe('Jungle Ruins snakes', () => {
  it('ships with a snake on each side', () => {
    const data = validateWorld(jungle);
    const snakes = data.hazards!.filter((h) => h.kind === 'snake');
    expect(snakes).toHaveLength(2);
    expect(snakes.map((h) => Math.sign(h.x)).sort((a, b) => a - b)).toEqual([-1, 1]);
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

describe('snake settings', () => {
  /** A system loaded with LEFT (and any more) under the given settings, in reach of a paddle at x -11. */
  function tuned(settings: Record<string, unknown>, more: HazardDef[] = [], difficulty = 0) {
    const events = new EventBus<GameEvents>();
    const bites: number[] = [];
    events.on('paddleBitten', ({ volume }) => bites.push(volume));
    const sys = new SnakeSystem(new Random(5), events);
    sys.load(validateHazards([{ kind: 'snakes', ...settings }, LEFT, ...more]), difficulty);
    return { sys, bites };
  }

  it('reads the world settings entry over the defaults, and goes back to the defaults without one', () => {
    const { sys } = tuned({ shove: 2, warn: 1.2 });
    expect(sys.settings.shove).toBe(2);
    expect(sys.settings.feint).toBe(SNAKE_DEFAULTS.feint);
    expect(sys.items).toHaveLength(1);
    sys.load([LEFT], 0);
    expect(sys.settings).toEqual(SNAKE_DEFAULTS);
  });

  it('warns for the set time, and bites with the set shove and volume', () => {
    const { sys, bites } = tuned({ warn: 1.5, shove: 2, volume: 0.4 });
    const paddle = paddleAt(-9);
    sys.items[0].timer = 0;
    sys.update(SIM.step, paddle, [], true);
    expect(sys.items[0].duration).toBeCloseTo(1.5, 9);
    run(sys, paddle, 1.5 + SNAKE.strike + SNAKE.hold);
    expect(bites).toEqual([0.4]);
    expect(paddle.shove).toBe(2);
  });

  it('shortens the waits and the warning on later levels by the difficulty ramp', () => {
    const warnAt = (ramp: number, difficulty: number): number => {
      const { sys } = tuned({ ramp }, [], difficulty);
      sys.items[0].timer = 0;
      sys.update(SIM.step, paddleAt(-9), [], true);
      return sys.items[0].duration;
    };
    expect(warnAt(1, 0)).toBeCloseTo(SNAKE_DEFAULTS.warn, 9);
    expect(warnAt(0, 1)).toBeCloseTo(SNAKE_DEFAULTS.warn, 9);
    expect(warnAt(1, 1)).toBeLessThan(SNAKE_DEFAULTS.warn * 0.75);
    expect(warnAt(2, 1)).toBeLessThan(warnAt(1, 1));
    expect(warnAt(2, 1)).toBeGreaterThan(0);
  });

  it('lets snakes strike together when set to', () => {
    const together = (on: boolean): number => {
      // Out of reach of both, so feint every time: each tries to strike as soon as it can.
      const { sys } = tuned({ together: on, feint: 1 }, [{ ...LEFT, x: 14 }]);
      const paddle = paddleAt(0);
      for (const h of sys.items) h.timer = 0.01;
      run(sys, paddle, 0.1);
      return sys.items.filter((h) => h.state !== 'idle').length;
    };
    expect(together(false)).toBe(1);
    expect(together(true)).toBe(2);
  });

  it('never feints at feint chance 0', () => {
    const { sys } = tuned({ feint: 0 });
    const paddle = paddleAt(14);
    for (let i = 0; i < 40; i++) {
      sys.items[0].timer = 0;
      sys.update(SIM.step, paddle, [], true);
      expect(sys.items[0].state).toBe('idle');
    }
  });

  it('grows the bite with the drawn size', () => {
    expect(tuned({ size: 1.5 }).sys.headRadius).toBeCloseTo(SNAKE.headRadius * 1.5, 9);
  });

  it('rejects bad settings, and a second settings entry', () => {
    expect(() => validateHazards([{ kind: 'snakes', warn: 9 }])).toThrow('warning');
    expect(() => validateHazards([{ kind: 'snakes', waitMin: 10, waitMax: 5 }])).toThrow('wait');
    expect(() => validateHazards([{ kind: 'snakes', eyeColor: 'red' }])).toThrow('must be a colour like');
    expect(() => validateHazards([{ kind: 'snakes', together: 'yes' }])).toThrow('true or false');
    expect(() => validateHazards([{ kind: 'snakes' }, { kind: 'snakes' }])).toThrow('one set');
  });

  it('Jungle Ruins carries its own snake settings', () => {
    const data = validateWorld(jungle);
    const settings = data.hazards!.filter((h) => h.kind === 'snakes');
    expect(settings).toHaveLength(1);
    expect(data.hazard).toBe('snakes');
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
    run(sys, paddle, SNAKE_DEFAULTS.slide / 2);
    expect(sys.items[0].presence).toBeGreaterThan(0.3);
    expect(sys.items[0].presence).toBeLessThan(0.7);
    run(sys, paddle, SNAKE_DEFAULTS.slide);
    expect(sys.items[0].presence).toBe(1);
    // In, but not striking until the action.
    run(sys, paddle, 10);
    expect(strikes()).toBe(0);
    sys.respond('strike');
    // Until its first strike lands, which is soon after the cue.
    let waited = 0;
    while (strikes() === 0 && waited < SNAKE.firstStrike[1] + SNAKE_DEFAULTS.warn + 0.1) {
      sys.update(SIM.step, paddle, [], true);
      waited += SIM.step;
    }
    expect(strikes()).toBe(1);
    // The exit mid-strike    expect(sys.items[0].state).not.toBe('idle');
    sys.respond('slideOut');
    expect(sys.items[0].presence).toBe(1);
    run(sys, paddle, SNAKE.strike + SNAKE.hold + SNAKE.retract + SNAKE_DEFAULTS.slide + 0.1);
    expect(sys.items[0].presence).toBe(0);
    run(sys, paddle, 20);
    expect(strikes()).toBe(1);
  });

  it('with no warning, slides in on the action and strikes once it is in', () => {
    const { sys, paddle, strikes } = cued();
    sys.respond('strike');
    run(sys, paddle, SNAKE_DEFAULTS.slide - 0.1);
    expect(strikes()).toBe(0);
    run(sys, paddle, 0.2 + SNAKE.firstStrike[1] + SNAKE_DEFAULTS.warn);
    expect(strikes()).toBe(1);
  });

  it('keeps its place in the cycle when a life is lost, and starts each level out of sight', () => {
    const { sys, paddle } = cued();
    sys.respond('slideIn');
    run(sys, paddle, SNAKE_DEFAULTS.slide + 0.1);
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
