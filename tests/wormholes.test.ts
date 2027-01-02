import { describe, expect, it } from 'vitest';
import space from '../public/worlds/outer-space.json';
import { AudioDirector } from '../src/app/audio/AudioDirector';
import { createWorld, validateWorld } from '../src/content/authoredWorlds';
import type { AudioEngine } from '../src/engine/audio/AudioEngine';
import { EventBus } from '../src/engine/core/EventBus';
import { Random } from '../src/engine/core/Random';
import { BALL, GRID, PADDLE, SIM } from '../src/gameplay/config';
import type { GameEvents } from '../src/gameplay/events';
import { validateHazards } from '../src/gameplay/hazards/hazards';
import { SOLAR_WIND } from '../src/gameplay/ambience/stardust/stardustInfo';
import {
  WORMHOLE,
  WORMHOLE_CHALLENGE,
  WORMHOLE_DEFAULTS,
  type WormholeSettings,
} from '../src/gameplay/hazards/wormholes/wormholeInfo';
import { WormholeSound } from '../src/gameplay/hazards/wormholes/WormholeSound';
import { WormholeSystem } from '../src/gameplay/hazards/wormholes/wormholes';
import { BrickKind, type Ball, type Brick } from '../src/gameplay/types';
import { World } from '../src/gameplay/World';
import { FakeAudio } from './support/fakeAudio';
import { SHIPPED_CAMPAIGN } from './support/worlds';
import { testPaddle } from './support/paddle';

const ARENA = { left: -14, right: 14, top: 10.4, bottom: -10.7 };
const DT = SIM.step;
const REACH = WORMHOLE_DEFAULTS.size * WORMHOLE.body;
const CUES = { action: 'open', exit: 'close' } as const;

const SPEED = 12;
/** Seconds a ball is gone, held to one length here. */
const GONE = 0.35;
/** No surprises unless a test asks for them: each opens as soon as it can, and they keep coming. */
const STEADY = { goneMin: GONE, goneMax: GONE, gapMin: 0, gapMax: 2, after: 0, catchesMin: 99, catchesMax: 99 };

const paddle = testPaddle();

function ball(x: number, y: number, dx: number, dy: number): Ball {
  const len = Math.hypot(dx, dy);
  const [ux, uy] = [dx / len, dy / len];
  // Flying at SPEED: where it was a step ago says so.
  const [px, py] = [x - ux * SPEED * DT, y - uy * SPEED * DT];
  return { active: true, x, y, px, py, dx: ux, dy: uy, stuck: false, stuckOffset: 0, stuckTime: 0 };
}

function brick(col: number, row: number, kind = BrickKind.Glass): Brick {
  return {
    index: row * GRID.cols + col,
    col,
    row,
    x: (col - (GRID.cols - 1) / 2) * GRID.cellW,
    y: GRID.topY - row * GRID.cellH,
    kind,
    color: -1,
    hp: 1,
    maxHp: 1,
    alive: true,
    solid: true,
    fuse: 0,
    spawnTime: 0,
    hitTime: 0,
  };
}

function setup(
  o: { def?: Partial<WormholeSettings>; bricks?: Brick[]; seed?: number; own?: boolean; difficulty?: number } = {},
) {
  const events = new EventBus<GameEvents>();
  const log: string[] = [];
  events.on('wormholeAppear', ({ exit }) => log.push(exit ? 'exit opens' : 'entrance opens'));
  events.on('wormholeVanish', ({ exit }) => log.push(exit ? 'exit shuts' : 'entrance shuts'));
  events.on('wormholeCatch', () => log.push('catch'));
  events.on('wormholeSpit', () => log.push('spit'));
  const sys = new WormholeSystem(new Random(o.seed ?? 7), events, o.bricks ?? []);
  sys.cues.load(o.own ? {} : CUES);
  sys.load([{ kind: 'wormholes', ...STEADY, ...o.def }], o.difficulty ?? 0, ARENA);
  const run = (seconds: number, balls: Ball[] = [], live = true) => {
    for (let t = 0; t < seconds; t += DT) sys.update(DT, paddle, balls, live);
  };
  /** An entrance out and open, ahead of a ball in flight (held in mid-air here). */
  const open = () => {
    sys.respond('open');
    run(WORMHOLE.opening + 0.05, [flying()]);
    expect(sys.phase).toBe('open');
  };
  /** A ball swallowed by it. */
  const caught = (dx = 0.6, dy = -0.8) => {
    open();
    const b = ball(sys.x, sys.y, dx, dy);
    run(DT, [b]);
    expect(b.away).toBe(true);
    return b;
  };
  return { sys, log, run, open, caught };
}

/** A ball on its way down to the paddle, at `x`. */
const flying = (x = 0) => ball(x, PADDLE.y + 8.9, 0.2, -1);

/** From a ball being caught to it being spat out. */
const INSIDE = WORMHOLE.closing + GONE + WORMHOLE.opening + WORMHOLE.spit;

/** How far a point is from a brick's edge. */
const gap = (b: Brick, x: number, y: number) =>
  Math.hypot(Math.max(0, Math.abs(x - b.x) - GRID.halfW), Math.max(0, Math.abs(y - b.y) - GRID.halfH));

describe('coming and going', () => {
  it('opens an entrance at once, shuts it moments later, and opens another somewhere else', () => {
    const { sys, log, run } = setup();
    const b = flying();
    sys.respond('open');
    run(DT * 2, [b]);
    expect(log).toEqual(['entrance opens']);
    const first = [sys.x, sys.y];
    Object.assign(b, flying(1));
    run(WORMHOLE.opening + WORMHOLE_DEFAULTS.stay + WORMHOLE.closing + 0.1, [b]);
    expect(log).toEqual(['entrance opens', 'entrance shuts']);
    expect(sys.phase).toBe('hidden');
    run(STEADY.gapMax, [b]);
    expect(log).toEqual(['entrance opens', 'entrance shuts', 'entrance opens']);
    expect([sys.x, sys.y]).not.toEqual(first);
  });

  it('never shows an exit unless a ball was caught', () => {
    const { sys, log, run } = setup();
    sys.respond('open');
    run(60, [flying()]);
    expect(log.length).toBeGreaterThan(20);
    expect(log.some((entry) => entry.startsWith('exit'))).toBe(false);
  });

  it('stops with its cue: the one out stays its time and no more come', () => {
    const { sys, log, run, open } = setup();
    open();
    sys.respond('close');
    run(1, [flying()]);
    expect(sys.phase).toBe('open');
    run(30, [flying()]);
    expect(log).toEqual(['entrance opens', 'entrance shuts']);
    expect(sys.phase).toBe('hidden');
  });

  it('comes only on its cue in a world that cues it, and on its own time in one that does not', () => {
    const cued = setup();
    cued.run(60);
    expect(cued.log).toEqual([]);
    const own = setup({ own: true, def: { everyMin: 5, everyMax: 5, life: 4 } });
    own.run(20, [], false);
    expect(own.log).toEqual([]);
    own.run(5.1);
    expect(own.sys.active).toBe(true);
    own.run(4.1);
    expect(own.sys.active).toBe(false);
  });
});

describe('the ball', () => {
  it('is swallowed, then spat out of an exit that appears only then, on its way down', () => {
    const { sys, log, run, caught } = setup();
    const b = caught();
    expect(log).toEqual(['entrance opens', 'catch', 'entrance shuts']);
    const from = [sys.x, sys.y];
    run(INSIDE - 0.05, [b]);
    expect(b.away).toBe(true);
    expect(sys.exit).toBe(true);
    run(0.1, [b]);
    expect(b.away).toBe(false);
    expect([b.x, b.y]).toEqual([sys.x, sys.y]);
    expect([b.px, b.py]).toEqual([b.x, b.y]);
    expect([sys.x, sys.y]).not.toEqual(from);
    expect(Math.hypot(b.dx, b.dy)).toBeCloseTo(1);
    expect(b.dy).toBeCloseTo(-WORMHOLE.descent);
    run(WORMHOLE.linger + WORMHOLE.closing, [b]);
    expect(log.slice(3)).toEqual(['exit opens', 'spit', 'exit shuts']);
    expect(sys.phase).toBe('hidden');
  });

  it('always comes out, even if their time ends or play stops while it is inside', () => {
    for (const live of [true, false]) {
      const { sys, run, caught } = setup();
      const b = caught();
      sys.respond('close');
      run(INSIDE + 0.05, [b], live);
      expect(b.away).toBe(false);
    }
  });

  it('always comes out on its way down, never steeply', () => {
    for (const [dx, dy] of [
      [0, -1],
      [0.1, -1],
      [-1, -0.4],
    ]) {
      const { run, caught } = setup();
      const b = caught(dx, dy);
      run(INSIDE + 0.05, [b]);
      expect(b.dy).toBeLessThan(0);
      expect(b.dy).toBeGreaterThanOrEqual(-WORMHOLE.descent - 1e-9);
      expect(Math.hypot(b.dx, b.dy)).toBeCloseTo(1);
    }
  });

  it('goes in one at a time, and not while held on the paddle', () => {
    const { sys, run, open } = setup();
    open();
    const held = { ...ball(sys.x, sys.y, 0, -1), stuck: true };
    const two = [held, ball(sys.x, sys.y, 0, -1), ball(sys.x, sys.y, 0, -1)];
    run(0.1, two);
    expect(two.map((b) => !!b.away)).toEqual([false, true, false]);
  });

  it('is let go when a life is lost', () => {
    const { sys, caught } = setup();
    const b = caught();
    sys.reset();
    expect(b.away).toBe(false);
    expect(sys.phase).toBe('hidden');
  });
});

describe('where they open', () => {
  /** Where entrances (or, catching a ball each time, exits) open over many seeds. */
  const spots = (bricks: Brick[], exit: boolean) =>
    Array.from({ length: 60 }, (_, seed) => {
      const { sys, run, open, caught } = setup({ bricks, seed: seed + 1 });
      if (exit) {
        const b = caught();
        run(WORMHOLE.closing + GONE + 0.1, [b]);
        expect(sys.exit).toBe(true);
      } else open();
      return { x: sys.x, y: sys.y };
    });

  it('keeps clear of bricks, walls and the paddle', () => {
    const bricks = Array.from({ length: 13 * 6 }, (_, i) => brick(i % 13, Math.floor(i / 13))).filter(
      (b) => (b.col + b.row) % 5 !== 0,
    );
    for (const exit of [false, true])
      for (const { x, y } of spots(bricks, exit)) {
        for (const b of bricks) expect(gap(b, x, y)).toBeGreaterThanOrEqual(REACH);
        expect(x - REACH).toBeGreaterThanOrEqual(ARENA.left);
        expect(x + REACH).toBeLessThanOrEqual(ARENA.right);
        expect(y + REACH).toBeLessThanOrEqual(ARENA.top);
        expect(y).toBeGreaterThanOrEqual(PADDLE.y + PADDLE.halfH + WORMHOLE_DEFAULTS.safeZone);
      }
  });

  /** How far the paddle (at 0) has to go for the balls exits let out on a level this hard, and the seconds it has. */
  const chases = (difficulty: number) =>
    Array.from({ length: 80 }, (_, seed) => {
      const { sys, run, open } = setup({ seed: seed + 1, difficulty });
      open();
      const b = ball(sys.x, sys.y, 0.6, -0.8);
      run(DT, [b]);
      run(INSIDE + 0.05, [b]);
      expect(b.away).toBe(false);
      const top = PADDLE.y + PADDLE.halfH + BALL.radius;
      const fall = (b.y - top) / -b.dy;
      const [left, right] = [ARENA.left + BALL.radius, ARENA.right - BALL.radius];
      const x = b.x + b.dx * fall;
      const land = x < left ? 2 * left - x : x > right ? 2 * right - x : x;
      return { x: b.x, y: b.y, move: Math.abs(land), time: fall / (SPEED * (1 + b.fling!)) };
    });
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

  it('makes the player run for the ball from the first level on, and further on later ones', () => {
    const [first, last] = [chases(0), chases(1)];
    expect(mean(first.map((c) => c.move))).toBeGreaterThan(6.5);
    expect(mean(last.map((c) => c.move))).toBeGreaterThan(mean(first.map((c) => c.move)) + 1);
    for (const chase of [first, last]) expect(mean(chase.map((c) => c.time))).toBeLessThan(1);
    // Somewhere different each time.
    const xs = last.map((c) => c.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(12);
  });

  it('leaves time to react however fast the ball is going', () => {
    for (const [i, difficulty] of [0, 1].entries())
      for (const fast of [1, 1.5]) {
        for (let seed = 1; seed <= 30; seed++) {
          const { sys, run, open } = setup({ seed, difficulty });
          open();
          const b = ball(sys.x, sys.y, 0.6, -0.8);
          b.px = b.x - b.dx * SPEED * fast * DT;
          b.py = b.y - b.dy * SPEED * fast * DT;
          run(DT, [b]);
          run(INSIDE + 0.05, [b]);
          const fall = (b.y - (PADDLE.y + PADDLE.halfH + BALL.radius)) / -b.dy;
          const time = fall / (SPEED * fast * (1 + b.fling!));
          // Only a ball already too fast on its own takes less; it is not flung at all.
          if (b.fling! > 0) expect(time).toBeGreaterThanOrEqual(WORMHOLE_CHALLENGE.time[i] - 1e-6);
        }
      }
  });

  it('always lets a ball out where the paddle can get to it in time', () => {
    for (const difficulty of [0, 0.5, 1])
      for (const { move, time } of chases(difficulty)) {
        // At keyboard speed, a moment after seeing the exit open.
        const seconds = WORMHOLE.opening + WORMHOLE.spit + time - WORMHOLE.reaction;
        expect(move).toBeLessThanOrEqual(PADDLE.keySpeed * seconds * 0.9);
      }
  });

  it('lets a ball out with nothing in its way down, even off the side walls', () => {
    const wall = Array.from({ length: GRID.cols * 2 }, (_, i) => brick(i % GRID.cols, 5 + Math.floor(i / GRID.cols)));
    const [left, right] = [ARENA.left + BALL.radius, ARENA.right - BALL.radius];
    for (let seed = 1; seed <= 60; seed++) {
      const { run, open, sys } = setup({ bricks: wall, seed });
      open();
      const b = ball(sys.x, sys.y, seed % 2 ? 0.6 : 3, -0.8);
      run(DT, [b]);
      run(INSIDE + 0.05, [b]);
      expect(b.away).toBe(false);
      let { x, y, dx } = b;
      let nearest = Infinity;
      for (; y > PADDLE.y; y += b.dy * 0.1) {
        for (const w of wall) nearest = Math.min(nearest, gap(w, x, y));
        x += dx * 0.1;
        if (x < left || x > right) dx = -dx;
      }
      expect(nearest).toBeGreaterThan(BALL.radius - 0.15);
    }
  });

  /** Flies a ball straight on until it is swallowed or `seconds` pass. */
  const fly = (b: Ball, bricks: Brick[] = [], seconds = 1) => {
    const { sys } = setup({ bricks });
    sys.respond('open');
    let opened = -1;
    for (let t = 0; t < seconds && !b.away; t += DT) {
      b.px = b.x;
      b.py = b.y;
      b.x += b.dx * SPEED * DT;
      b.y += b.dy * SPEED * DT;
      sys.update(DT, paddle, [b], true);
      if (opened < 0 && sys.phase === 'open') opened = t;
    }
    return { opened };
  };

  it('takes a ball on its way down, straight ahead of it, and never one on its way up', () => {
    for (let k = 1; k < 24; k++) {
      if (k === 12) continue;
      const a = (k / 24) * Math.PI * 2;
      const b = ball(0, 2, Math.cos(a), Math.sin(a));
      const falling = k > 12;
      expect(fly(b, [], 0.6).opened, `heading ${k}`).toBe(falling ? 0 : -1);
      expect(!!b.away, `heading ${k}`).toBe(falling);
    }
  });

  it('takes one or two balls a spell, then lets the player be', () => {
    const counts = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      const { sys, log, run } = setup({ seed, def: { catchesMin: 1, catchesMax: 2 } });
      sys.respond('open');
      for (let t = 0; t < 20; t += 0.1)
        run(0.1, [sys.phase === 'open' && !sys.exit ? ball(sys.x, sys.y, 0, -1) : flying()]);
      counts.add(log.filter((entry) => entry === 'catch').length);
      expect(sys.active).toBe(false);
    }
    expect([...counts].sort((a, b) => a - b)).toEqual([1, 2]);
  });

  it('waits for the solar wind to pick up before the first opens', () => {
    const { sys, run } = setup({ def: { after: WORMHOLE_DEFAULTS.after } });
    expect(WORMHOLE_DEFAULTS.after).toBeGreaterThan(SOLAR_WIND.rise);
    sys.respond('open');
    run(SOLAR_WIND.rise, [flying()]);
    expect(sys.active).toBe(true);
    expect(sys.phase).toBe('hidden');
    run(WORMHOLE_DEFAULTS.after - SOLAR_WIND.rise + 0.1, [flying()]);
    expect(sys.phase).toBe('open');
  });

  it('never takes a ball it has just let out again until it has been played back up', () => {
    const { sys, log, run, caught } = setup({ def: { gapMin: 0.1, gapMax: 0.1 } });
    const b = caught();
    run(INSIDE + 0.05, [b]);
    expect(b.away).toBe(false);
    // Still falling, for far longer than it ever would: nothing opens for it.
    [b.x, b.y] = [0, PADDLE.y + 8.9];
    run(3, [b]);
    expect(log.filter((entry) => entry === 'entrance opens').length).toBe(1);
    // Off the paddle, up, and falling again: fair game.
    b.dy = Math.abs(b.dy);
    run(DT, [b]);
    b.dy = -b.dy;
    [b.px, b.py] = [b.x - b.dx * SPEED * DT, b.y - b.dy * SPEED * DT];
    run(0.5, [b]);
    expect(sys.exit).toBe(false);
    expect(log.filter((entry) => entry === 'entrance opens').length).toBe(2);
  });

  it('opens a moment ahead of the ball, not on top of it', () => {
    const { sys, open } = setup();
    open();
    const b = flying();
    expect(Math.hypot(sys.x - b.x, sys.y - b.y)).toBeCloseTo(SPEED * WORMHOLE_DEFAULTS.lead);
  });

  it('waits while a brick or a wall is about to turn the ball', () => {
    const wall = Array.from({ length: GRID.cols }, (_, col) => brick(col, 5));
    const { sys, run } = setup({ bricks: wall });
    sys.respond('open');
    run(1, [ball(0, wall[0].y + 2, 0, -1), ball(ARENA.right - 1.5, 2, 1, -0.1)]);
    expect(sys.phase).toBe('hidden');
    run(0.1, [flying()]);
    expect(sys.phase).toBe('open');
  });

  it('keeps the ball for a time that cannot be guessed, and flings it out', () => {
    const times = Array.from({ length: 30 }, (_, seed) => {
      const { run, caught } = setup({ seed: seed + 1, def: { goneMin: 0.4, goneMax: 1.6 } });
      const b = caught();
      let t = 0;
      for (; b.away; t += DT) run(DT / 2, [b]);
      expect(b.fling).toBeGreaterThan(0);
      expect(b.fling).toBeLessThanOrEqual(WORMHOLE_DEFAULTS.fling);
      return t;
    });
    expect(Math.min(...times)).toBeLessThan(1.4);
    expect(Math.max(...times)).toBeGreaterThan(1.9);
  });

  it('never opens in a pocket sealed by steel', () => {
    const bricks: Brick[] = [];
    for (let col = 2; col <= 10; col++)
      for (let row = 1; row <= 5; row++)
        if (col === 2 || col === 10 || row === 1 || row === 5) bricks.push(brick(col, row, BrickKind.Steel));
    const [a, z] = [brick(2, 1), brick(10, 5)];
    for (const exit of [false, true])
      for (const { x, y } of spots(bricks, exit)) expect(x > a.x && x < z.x && y < a.y && y > z.y).toBe(false);
  });
});

describe('in the game', () => {
  it('Outer Space has them, on its solar wind', () => {
    const world = validateWorld(space);
    expect(world.hazard).toBe('wormholes');
    expect(world.hazards?.map(({ kind }) => kind)).toEqual(['wormholes']);
    expect(world.hazardCues).toEqual({ wormholes: CUES });
  });

  it('checks their settings, one set to a world, and gives a world that only names them the defaults', () => {
    expect(validateHazards([{ kind: 'wormholes', size: 1.2, junk: 1 }])).toEqual([{ kind: 'wormholes', size: 1.2 }]);
    expect(() => validateHazards([{ kind: 'wormholes', size: 9 }])).toThrow();
    expect(() => validateHazards([{ kind: 'wormholes' }, { kind: 'wormholes' }])).toThrow(/one set of wormhole/);
    expect(validateWorld({ ...createWorld('x'), hazard: 'wormholes' }).hazards).toEqual([{ kind: 'wormholes' }]);
  });

  it('plays the same for the same seed, never losing track of a ball', () => {
    const play = () => {
      const world = new World(SHIPPED_CAMPAIGN);
      const log: string[] = [];
      let away = 0;
      world.events.on('wormholeSpit', ({ x, y }) => {
        log.push(`${world.time.toFixed(3)} ${x.toFixed(3)} ${y.toFixed(3)}`);
        expect(world.boundary.contains(x, y), 'inside the walls').toBe(true);
      });
      world.newGame(3, 6);
      world.lives = 99;
      for (let i = 0; i < 120 * 150; i++) {
        const b = world.balls.items.find((item) => item.active && !item.away);
        world.step(DT, { targetX: b ? b.x + Math.sin(world.time * 2) : 0, axis: 0, action: true });
        away = world.balls.items.some((item) => item.active && item.away) ? away + DT : 0;
        expect(away).toBeLessThan(INSIDE - GONE + WORMHOLE_DEFAULTS.goneMax + 0.05);
      }
      return log;
    };
    const first = play();
    expect(first.length).toBeGreaterThan(0);
    expect(play()).toEqual(first);
  });

  it('keeps a lone ball inside one in play, and Multiball still splits it, off the paddle', () => {
    const world = new World(SHIPPED_CAMPAIGN);
    world.newGame(1, 0);
    world.step(DT, { targetX: 0, axis: 0, action: true });
    const b = world.balls.items.find((item) => item.active)!;
    b.away = true;
    const at = [b.x, b.y];
    for (let i = 0; i < 60; i++) world.step(DT, { targetX: 0, axis: 0, action: false });
    expect([b.x, b.y]).toEqual(at);
    expect(world.phase).toBe('live');
    const split: { x: number; y: number }[] = [];
    world.events.on('ballsSplit', (at) => split.push(at));
    world.ballPhysics.splitAll();
    // Seen and heard where the copies set off, not where the ball inside was swallowed.
    expect(split).toHaveLength(1);
    expect(split[0].x).toBe(world.paddle.x);
    expect(split[0].y).toBeCloseTo(world.paddle.y + PADDLE.halfH + BALL.radius);
    const copies = world.balls.items.filter((item) => item.active && item !== b);
    expect(copies).toHaveLength(2);
    for (const c of copies) {
      expect(c.dy).toBeGreaterThan(0);
      expect(Math.abs(c.x - world.paddle.x)).toBeLessThan(0.01);
      expect(!!c.away).toBe(false);
    }
  });

  it('slings a flung ball out fast, easing back to its usual speed', () => {
    const world = new World(SHIPPED_CAMPAIGN);
    world.newGame(1, 0);
    world.step(DT, { targetX: 0, axis: 0, action: true });
    const b = world.balls.items.find((item) => item.active)!;
    const moved = () => {
      Object.assign(b, { x: 0, y: -4, dx: 0, dy: 1 });
      world.ballPhysics.update(DT);
      return (b.y + 4) / DT;
    };
    const usual = moved();
    b.fling = 0.6;
    expect(moved()).toBeCloseTo(usual * 1.6, 1);
    for (let i = 0; i < 120; i++) moved();
    expect(moved()).toBeCloseTo(usual);
  });

  it('has a recording for each moment, and is silent on the menu', () => {
    const at = { x: -5, y: 0, volume: 1 };
    const heard = (enabled: boolean) => {
      const events = new EventBus<GameEvents>();
      const audio = new FakeAudio();
      new AudioDirector(audio as unknown as AudioEngine, events).enabled = enabled;
      events.emit('wormholeAppear', { ...at, exit: false });
      events.emit('wormholeCatch', { ...at, inside: 1.5 });
      events.emit('wormholeVanish', { ...at, exit: false });
      events.emit('wormholeSpit', { ...at, dirX: 0, dirY: 1 });
      return audio.samples;
    };
    expect(heard(true)).toEqual(['wormholeOpen', 'wormholeCatch', 'wormholePull', 'wormholeClose', 'wormholeSpit']);
    expect(heard(false)).toEqual([]);
  });

  it('hums while one is out, louder as a ball nears it, and not while paused', () => {
    const world = new World(SHIPPED_CAMPAIGN);
    world.newGame(1, 0);
    const audio = new FakeAudio();
    let hushed = false;
    const kit = { audio: audio as unknown as AudioEngine, enabled: () => true, hushed: () => hushed };
    const sound = new WormholeSound({ ...kit, gate: () => true, pan: (x) => x / 20 }, new EventBus<GameEvents>());
    const hum = () => {
      sound.frame(world);
      return audio.loops.get('wormholeHum') ?? 0;
    };
    expect(hum()).toBe(0);
    const b = world.balls.items.find((item) => item.active)!;
    const w = world.wormholes;
    Object.assign(w, { phase: 'open', exit: false, aperture: 1, x: -10, y: 0 });
    Object.assign(b, { stuck: false, x: 10, y: 0 });
    const far = hum();
    expect(far).toBeGreaterThan(0);
    b.x = -9;
    expect(hum()).toBeGreaterThan(far);
    expect(audio.pans.get('wormholeHum')).toBe(-0.5);
    hushed = true;
    sound.refresh(0.1);
    expect(audio.loops.get('wormholeHum')).toBe(0);
    hushed = false;
    Object.assign(w, { phase: 'hidden', aperture: 0 });
    expect(hum()).toBe(0);
  });
});

it('is always wider than the ball', () => {
  expect(0.9 * WORMHOLE.body).toBeGreaterThan(BALL.radius);
});
