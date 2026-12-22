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
import {
  WORMHOLE_BODY,
  WORMHOLE_CLOSING,
  WORMHOLE_DEFAULTS,
  WORMHOLE_DESCENT,
  WORMHOLE_LINGER,
  WORMHOLE_OPENING,
  WORMHOLE_SPIT,
  WORMHOLE_TRAVEL,
  type WormholeSettings,
} from '../src/gameplay/hazards/wormholes/wormholeInfo';
import { WormholeSystem } from '../src/gameplay/hazards/wormholes/wormholes';
import { BrickKind, type Ball, type Brick, type Paddle } from '../src/gameplay/types';
import { World } from '../src/gameplay/World';
import { FakeAudio } from './support/fakeAudio';
import { SHIPPED_CAMPAIGN } from './support/worlds';

const ARENA = { left: -14, right: 14, top: 10.4, bottom: -10.7 };
const DT = SIM.step;
const REACH = WORMHOLE_DEFAULTS.size * WORMHOLE_BODY;
const CUES = { action: 'open', exit: 'close' } as const;

const paddle: Paddle = {
  x: 0,
  px: 0,
  y: PADDLE.y,
  width: PADDLE.width,
  vx: 0,
  shove: 0,
  tilt: 0,
  slide: 0,
  lean: 0,
  hitTime: -10,
};

function ball(x: number, y: number, dx: number, dy: number): Ball {
  const len = Math.hypot(dx, dy);
  return { active: true, x, y, px: x, py: y, dx: dx / len, dy: dy / len, stuck: false, stuckOffset: 0, stuckTime: 0 };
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

function setup(o: { def?: Partial<WormholeSettings>; bricks?: Brick[]; seed?: number; own?: boolean } = {}) {
  const events = new EventBus<GameEvents>();
  const log: string[] = [];
  events.on('wormholeAppear', ({ exit }) => log.push(exit ? 'exit opens' : 'entrance opens'));
  events.on('wormholeVanish', ({ exit }) => log.push(exit ? 'exit shuts' : 'entrance shuts'));
  events.on('wormholeCatch', () => log.push('catch'));
  events.on('wormholeSpit', () => log.push('spit'));
  const sys = new WormholeSystem(new Random(o.seed ?? 7), events, o.bricks ?? []);
  sys.cues = o.own ? {} : CUES;
  sys.load([{ kind: 'wormholes', ...o.def }], 0, ARENA);
  const run = (seconds: number, balls: Ball[] = [], live = true) => {
    for (let t = 0; t < seconds; t += DT) sys.update(DT, paddle, balls, live);
  };
  /** An entrance out and open. */
  const open = () => {
    sys.respond('open');
    run(WORMHOLE_OPENING + 0.05);
    expect(sys.phase).toBe('open');
  };
  /** A ball swallowed by it. */
  const caught = (dx = 0.6, dy = 0.8) => {
    open();
    const b = ball(sys.x, sys.y, dx, dy);
    run(DT, [b]);
    expect(b.away).toBe(true);
    return b;
  };
  return { sys, log, run, open, caught };
}

/** From a ball being caught to it being spat out. */
const INSIDE = WORMHOLE_CLOSING + WORMHOLE_TRAVEL + WORMHOLE_OPENING + WORMHOLE_SPIT;

/** How far a point is from a brick's edge. */
const gap = (b: Brick, x: number, y: number) =>
  Math.hypot(Math.max(0, Math.abs(x - b.x) - GRID.halfW), Math.max(0, Math.abs(y - b.y) - GRID.halfH));

describe('coming and going', () => {
  it('opens an entrance at once, shuts it moments later, and opens another somewhere else', () => {
    const { sys, log, run } = setup();
    sys.respond('open');
    run(DT * 2);
    expect(log).toEqual(['entrance opens']);
    const first = [sys.x, sys.y];
    run(WORMHOLE_OPENING + WORMHOLE_DEFAULTS.stay + WORMHOLE_CLOSING + 0.1);
    expect(log).toEqual(['entrance opens', 'entrance shuts']);
    expect(sys.phase).toBe('hidden');
    run(WORMHOLE_DEFAULTS.gapMax);
    expect(log).toEqual(['entrance opens', 'entrance shuts', 'entrance opens']);
    expect([sys.x, sys.y]).not.toEqual(first);
  });

  it('never shows an exit unless a ball was caught', () => {
    const { sys, log, run } = setup();
    sys.respond('open');
    run(60);
    expect(log.length).toBeGreaterThan(20);
    expect(log.some((entry) => entry.startsWith('exit'))).toBe(false);
  });

  it('stops with its cue: the one out shuts and no more come', () => {
    const { sys, log, run, open } = setup();
    open();
    sys.respond('close');
    run(30);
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
  it('is swallowed, then spat out of an exit that appears only then, with the heading it had', () => {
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
    expect(b.dx).toBeCloseTo(0.6);
    expect(b.dy).toBeCloseTo(0.8);
    run(WORMHOLE_LINGER + WORMHOLE_CLOSING, [b]);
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

  it('is never spat out falling steeply', () => {
    for (const dx of [0, 0.1, -0.1]) {
      const { run, caught } = setup();
      const b = caught(dx, -1);
      run(INSIDE + 0.05, [b]);
      expect(b.dy).toBeCloseTo(-WORMHOLE_DESCENT);
      expect(Math.hypot(b.dx, b.dy)).toBeCloseTo(1);
      if (dx) expect(Math.sign(b.dx)).toBe(Math.sign(dx));
    }
  });

  it('goes in one at a time, and not while held on the paddle', () => {
    const { sys, run, open } = setup();
    open();
    const held = { ...ball(sys.x, sys.y, 0, 1), stuck: true };
    const two = [held, ball(sys.x, sys.y, 0, 1), ball(sys.x, sys.y, 0, 1)];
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
        run(WORMHOLE_CLOSING + WORMHOLE_TRAVEL + 0.1, [b]);
        expect(sys.exit).toBe(true);
      } else open();
      return { x: sys.x, y: sys.y };
    });

  it('keeps clear of bricks, walls and the paddle', () => {
    const bricks = Array.from({ length: 13 * 6 }, (_, i) => brick(i % 13, 2 + Math.floor(i / 13))).filter(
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

  it('puts exits anywhere in the arena', () => {
    const at = spots([], true);
    const span = (values: number[]) => Math.max(...values) - Math.min(...values);
    expect(span(at.map((p) => p.x))).toBeGreaterThan(20);
    expect(span(at.map((p) => p.y))).toBeGreaterThan(9);
  });

  it('never opens an entrance on top of a ball', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { sys, run } = setup({ seed });
      const b = ball(0, -2, 0, 1);
      sys.respond('open');
      run(DT * 2, [b]);
      if (sys.phase === 'open')
        expect(Math.hypot(sys.x - b.x, sys.y - b.y)).toBeGreaterThanOrEqual(WORMHOLE_DEFAULTS.clear);
    }
  });

  it('opens over where a falling ball will land, but never catches it on the way down', () => {
    let opened = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { sys, run } = setup({ seed });
      const b = ball(-8 + (seed % 17), 1, ((seed % 7) - 3) / 4, -1);
      sys.respond('open');
      const speed = 10;
      while (b.y > PADDLE.y) {
        b.x += b.dx * speed * DT;
        b.y += b.dy * speed * DT;
        if (Math.abs(b.x) > ARENA.right - BALL.radius) b.dx = -b.dx;
        run(DT / 2, [b]);
        expect(!!b.away).toBe(false);
      }
      if (sys.phase === 'hidden') continue;
      opened++;
      expect(Math.abs(sys.x - b.x)).toBeLessThan(6);
    }
    expect(opened).toBeGreaterThan(40);
  });

  it('waits for a rising ball to come back down, but not for ever', () => {
    const { sys, run } = setup();
    const b = ball(0, 5, 0, 1);
    sys.respond('open');
    run(1, [b]);
    expect(sys.phase).toBe('hidden');
    run(0.6, [b]);
    expect(sys.phase).toBe('open');
  });

  it('never opens in a pocket sealed by steel', () => {
    const bricks: Brick[] = [];
    for (let col = 2; col <= 10; col++)
      for (let row = 1; row <= 8; row++)
        if (col === 2 || col === 10 || row === 1 || row === 8) bricks.push(brick(col, row, BrickKind.Steel));
    const [a, z] = [brick(2, 1), brick(10, 8)];
    for (const exit of [false, true])
      for (const { x, y } of spots(bricks, exit)) expect(x > a.x && x < z.x && y < a.y && y > z.y).toBe(false);
  });
});

describe('in the game', () => {
  it('Outer Space has them, on its solar wind', () => {
    const world = validateWorld(space);
    expect(world.hazard).toBe('wormholes');
    expect(world.hazards).toEqual([{ kind: 'wormholes' }]);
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
        expect(away).toBeLessThan(INSIDE + 0.05);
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
    world.ballPhysics.splitAll();
    const copies = world.balls.items.filter((item) => item.active && item !== b);
    expect(copies).toHaveLength(2);
    for (const c of copies) {
      expect(c.dy).toBeGreaterThan(0);
      expect(Math.abs(c.x - world.paddle.x)).toBeLessThan(0.01);
      expect(!!c.away).toBe(false);
    }
  });

  it('whooshes as each opens and shuts, and is silent on the menu', () => {
    const at = { x: -5, y: 0, volume: 1 };
    const heard = (enabled: boolean) => {
      const events = new EventBus<GameEvents>();
      const audio = new FakeAudio();
      new AudioDirector(audio as unknown as AudioEngine, events).enabled = enabled;
      return ([true, false] as const).flatMap((exit) =>
        (['wormholeAppear', 'wormholeVanish'] as const).map((name) => {
          audio.context.currentTime += 1;
          const before = audio.swells.length;
          events.emit(name, { ...at, exit });
          return audio.swells.length - before;
        }),
      );
    };
    expect(heard(true).every((n) => n > 0)).toBe(true);
    expect(heard(false)).toEqual([0, 0, 0, 0]);
  });
});

it('is always wider than the ball', () => {
  expect(0.9 * WORMHOLE_BODY).toBeGreaterThan(BALL.radius);
});
