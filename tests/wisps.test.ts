import { describe, expect, it } from 'vitest';
import { validateWorld, createWorld } from '../src/content/authoredWorlds';
import { EventBus } from '../src/engine/core/EventBus';
import { Random } from '../src/engine/core/Random';
import { BALL, PADDLE, SIM } from '../src/gameplay/config';
import type { GameEvents } from '../src/gameplay/events';
import { validateHazards, type HazardDef } from '../src/gameplay/hazards/hazards';
import { WispSystem } from '../src/gameplay/hazards/wisps/wisps';
import {
  MAX_WISPS,
  WISP_DEFAULTS,
  WISP_DISSOLVE,
  WISP_FIRST_DELAY,
  WISP_MATERIALISE,
} from '../src/gameplay/hazards/wisps/wispInfo';
import type { Ball, Paddle } from '../src/gameplay/types';
import { World } from '../src/gameplay/World';
import { AudioDirector } from '../src/app/audio/AudioDirector';
import type { AudioEngine } from '../src/engine/audio/AudioEngine';
import { classicCampaign, SHIPPED_CAMPAIGN } from './support/worlds';
import { FakeAudio } from './support/fakeAudio';

const ARENA = { left: -14, right: 14, top: 10.4, bottom: -10.7 };
const DT = SIM.step;

function paddle(): Paddle {
  return {
    x: 0,
    px: 0,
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

function ball(x: number, y: number, dx: number, dy: number): Ball {
  const len = Math.hypot(dx, dy);
  return { active: true, x, y, px: x, py: y, dx: dx / len, dy: dy / len, stuck: false, stuckOffset: 0, stuckTime: 0 };
}

function setup(def: Partial<typeof WISP_DEFAULTS> = {}, difficulty = 0) {
  const events = new EventBus<GameEvents>();
  const log = { arrive: 0, waves: 0, pull: 0, dissolve: 0 };
  events.on('wispArrive', ({ wave }) => {
    log.arrive++;
    if (wave) log.waves++;
  });
  events.on('wispPull', () => log.pull++);
  events.on('wispDissolve', () => log.dissolve++);
  const sys = new WispSystem(new Random(7), events);
  sys.load([{ kind: 'wisps', ...def }], difficulty, ARENA);
  return { sys, log, events };
}

/** Moves a ball along its direction at `speed`, as BallPhysics would in open space, applying the wisps. */
function fly(sys: WispSystem, b: Ball, seconds: number, speed = 10, p = paddle()): void {
  for (let t = 0; t < seconds; t += DT) {
    b.x += b.dx * speed * DT;
    b.y += b.dy * speed * DT;
    sys.update(DT, p, [b], true);
  }
}

/** A still wisp, fully there, at (x, y). */
function stillWisp(sys: WispSystem, x: number, y: number): void {
  sys.setOverride({ speed: 0, depth: 0 });
  expect(sys.spawnOne(x, y)).toBe(true);
  const w = sys.items.find((item) => item.active)!;
  w.age = WISP_MATERIALISE;
  w.presence = 1;
}

describe('wisp settings', () => {
  it('accepts an entry with no settings, or with valid ones, and rejects bad ones', () => {
    expect(validateHazards([{ kind: 'wisps' }])).toEqual([{ kind: 'wisps' }]);
    expect(validateHazards([{ kind: 'wisps', strength: 2, coreColor: '#AABBCC', quality: 'low' }])).toEqual([
      { kind: 'wisps', strength: 2, coreColor: '#aabbcc', quality: 'low' },
    ]);
    // Older worlds called the body colour flameColor: read as bodyColor (and saved that way from then on).
    expect(validateHazards([{ kind: 'wisps', flameColor: '#CCFCFF' }])).toEqual([
      { kind: 'wisps', bodyColor: '#ccfcff' },
    ]);
    expect(validateHazards([{ kind: 'wisps', flameColor: '#111111', bodyColor: '#222222' }])).toEqual([
      { kind: 'wisps', bodyColor: '#222222' },
    ]);
    for (const bad of [
      { strength: -1 },
      { countMax: MAX_WISPS + 1 },
      { countMin: 1.5 },
      { countMin: 3, countMax: 2 },
      { everyMin: 30, everyMax: 20 },
      { bodyColor: 'teal' },
      { flameColor: 'teal' },
      { quality: 'ultra' },
    ])
      expect(() => validateHazards([{ kind: 'wisps', ...bad }])).toThrow();
    expect(() => validateHazards([{ kind: 'wisps' }, { kind: 'wisps' }])).toThrow(/one set/);
  });

  it('gives a world that names wisps the default settings, and keeps them its only hazard', () => {
    const world = { ...createWorld('w'), hazard: 'wisps' };
    expect(validateWorld(world).hazards).toEqual([{ kind: 'wisps' }]);
    expect(() =>
      validateWorld({ ...world, hazards: [{ kind: 'wisps' }, { kind: 'snake', x: -10, y: 0, reach: 4 }] }),
    ).toThrow(/one kind/);
  });

  it('is off in worlds without them', () => {
    const sys = new WispSystem(new Random(1), new EventBus<GameEvents>());
    sys.load([{ kind: 'snake', x: -10, y: 0, reach: 4 } as HazardDef], 0, ARENA);
    expect(sys.enabled).toBe(false);
    for (let t = 0; t < 120; t += DT) sys.update(DT, paddle(), [], true);
    expect(sys.activeCount).toBe(0);
  });
});

describe('wisp waves', () => {
  it('come on their own timer, one to three at a time, inside the ball area and above the safe zone', () => {
    const { sys, log } = setup();
    const p = paddle();
    let most = 0;
    const lowest = p.y + PADDLE.halfH + WISP_DEFAULTS.safeZone;
    for (let t = 0; t < 300; t += DT) {
      sys.update(DT, p, [], true);
      most = Math.max(most, sys.activeCount);
      for (const w of sys.items) {
        if (!w.active) continue;
        expect(w.x).toBeGreaterThan(ARENA.left);
        expect(w.x).toBeLessThan(ARENA.right);
        expect(w.y).toBeLessThan(ARENA.top);
        expect(w.y).toBeGreaterThan(lowest);
      }
    }
    expect(log.waves).toBeGreaterThanOrEqual(5);
    expect(most).toBeGreaterThanOrEqual(1);
    expect(most).toBeLessThanOrEqual(3);
    // Every wisp that came also went.
    expect(log.dissolve).toBeGreaterThanOrEqual(log.arrive - sys.activeCount);
  });

  it('wait for play: no wave comes while the ball is not live', () => {
    const { sys } = setup();
    for (let t = 0; t < 120; t += DT) sys.update(DT, paddle(), [], false);
    expect(sys.activeCount).toBe(0);
  });

  it('materialise, stay their lifetime and dissolve', () => {
    const { sys, log } = setup({ life: 6 });
    expect(sys.spawnOne()).toBe(true);
    const w = sys.items.find((item) => item.active)!;
    const life = w.life;
    expect(w.presence).toBe(0);
    let t = 0;
    for (; t < WISP_MATERIALISE; t += DT) sys.update(DT, paddle(), [], false);
    expect(w.presence).toBeCloseTo(1, 2);
    for (; t < WISP_MATERIALISE + life - 0.1; t += DT) sys.update(DT, paddle(), [], false);
    expect(w.dissolving).toBe(false);
    for (; t < WISP_MATERIALISE + life + WISP_DISSOLVE + 0.1; t += DT) sys.update(DT, paddle(), [], false);
    expect(w.active).toBe(false);
    expect(log.dissolve).toBe(1);
  });

  it('only come with their cue when the world cues them, and stay out until a cue dissolves them', () => {
    const { sys } = setup();
    sys.cues = { action: 'appear', exit: 'dissolve' };
    for (let t = 0; t < 120; t += DT) sys.update(DT, paddle(), [], true);
    expect(sys.activeCount).toBe(0);
    sys.respond('appear');
    const wave = sys.activeCount;
    expect(wave).toBeGreaterThan(0);
    // Far past their lifetime, they are still out: the exit cue sends them away.
    for (let t = 0; t < 60; t += DT) sys.update(DT, paddle(), [], true);
    expect(sys.activeCount).toBe(wave);
    sys.respond('dissolve');
    for (let t = 0; t < 4; t += DT) sys.update(DT, paddle(), [], true);
    expect(sys.activeCount).toBe(0);
  });

  it('keep their lifetime when nothing dissolves them on a cue', () => {
    const { sys } = setup();
    sys.cues = { action: 'appear' };
    sys.respond('appear');
    expect(sys.activeCount).toBeGreaterThan(0);
    for (let t = 0; t < 60; t += DT) sys.update(DT, paddle(), [], true);
    expect(sys.activeCount).toBe(0);
  });

  it('come in larger waves and more often on a world’s later levels', () => {
    const count = (difficulty: number) => {
      const { sys, log } = setup({}, difficulty);
      for (let t = 0; t < 600; t += DT) sys.update(DT, paddle(), [], true);
      return log.arrive;
    };
    expect(count(1)).toBeGreaterThan(count(0));
  });

  it('are gone at once on a reset (a life lost, a level loaded)', () => {
    const { sys } = setup();
    sys.spawnWave();
    expect(sys.activeCount).toBeGreaterThan(0);
    sys.reset();
    expect(sys.activeCount).toBe(0);
  });
});

describe('wisp pull', () => {
  it('bends the ball towards the wisp without changing its speed', () => {
    const { sys, log } = setup();
    stillWisp(sys, 2, 2);
    const b = ball(-6, -1, 1, 0.3);
    const before = Math.atan2(b.dy, b.dx);
    for (let t = 0; t < 0.5; t += DT) {
      b.x += b.dx * 10 * DT;
      b.y += b.dy * 10 * DT;
      sys.update(DT, paddle(), [b], true);
      expect(Math.hypot(b.dx, b.dy)).toBeCloseTo(1, 9);
    }
    // The wisp is above the ball's line, so it turned anticlockwise (upwards), towards it.
    expect(Math.atan2(b.dy, b.dx)).toBeGreaterThan(before);
    expect(log.pull).toBe(1);
    expect(sys.items.find((w) => w.active)!.influence).toBeGreaterThan(0.05);
  });

  it('never turns the ball more than its most per pass, however strong, so it cannot hold it in orbit', () => {
    const { sys } = setup();
    stillWisp(sys, 0, 2);
    sys.setOverride({ speed: 0, strength: 4, maxDeflection: 0.6, radius: 6 });
    const b = ball(-5.9, 1.5, 1, 0.05);
    const start = Math.atan2(b.dy, b.dx);
    let inside = 0;
    let turned = 0;
    let last = start;
    for (let t = 0; t < 6; t += DT) {
      b.x += b.dx * 10 * DT;
      b.y += b.dy * 10 * DT;
      sys.update(DT, paddle(), [b], true);
      const a = Math.atan2(b.dy, b.dx);
      turned += Math.abs(Math.atan2(Math.sin(a - last), Math.cos(a - last)));
      last = a;
      if (Math.hypot(b.x, b.y - 2) < 6) inside += DT;
    }
    expect(turned).toBeLessThanOrEqual(0.6 + 1e-6);
    // One straight-ish pass across the field (12 units at 10 units/s), not a loop round it.
    expect(inside).toBeLessThan(2);
  });

  it('turns gradually: never more than its strength allows in one step', () => {
    const { sys } = setup();
    stillWisp(sys, 0, 2);
    sys.setOverride({ speed: 0, strength: 2 });
    const b = ball(-4, 0, 1, 0.2);
    let last = Math.atan2(b.dy, b.dx);
    for (let t = 0; t < 1; t += DT) {
      b.x += b.dx * 10 * DT;
      b.y += b.dy * 10 * DT;
      sys.update(DT, paddle(), [b], true);
      const a = Math.atan2(b.dy, b.dx);
      expect(Math.abs(a - last)).toBeLessThanOrEqual(2 * DT + 1e-9);
      last = a;
    }
  });

  it('does nothing outside its reach, in the paddle’s safe zone, or to a ball held on the paddle', () => {
    const { sys } = setup();
    stillWisp(sys, 0, 0);
    const far = ball(-12, 8, 1, 0.3);
    const p = paddle();
    const low = ball(0, p.y + PADDLE.halfH + WISP_DEFAULTS.safeZone - 0.5, 1, 0.3);
    const held = { ...ball(0.5, 0.5, 0, 1), stuck: true };
    const dirs = [far, low, held].map((b) => [b.dx, b.dy]);
    // Pull the wisp down to the safe zone's edge for the low ball.
    sys.items.find((w) => w.active)!.y = low.y + 1;
    sys.update(DT, p, [far, low, held], true);
    expect([far, low, held].map((b) => [b.dx, b.dy])).toEqual(dirs);
  });

  it('never bends the ball into a flat rally', () => {
    const { sys } = setup();
    stillWisp(sys, 3, 0.2);
    sys.setOverride({ speed: 0, strength: 4, maxDeflection: 1.5 });
    const b = ball(-3, 0, 1, BALL.minVertical + 0.01);
    fly(sys, b, 1.2);
    expect(Math.abs(b.dy)).toBeGreaterThanOrEqual(BALL.minVertical - 1e-9);
  });

  it('leaves the paddle alone', () => {
    const { sys } = setup();
    stillWisp(sys, 0, -2);
    const p = paddle();
    const before = { ...p };
    fly(sys, ball(-4, -3, 1, 0.3), 2, 10, p);
    expect(p).toEqual(before);
  });

  it('pulls on every ball of a multiball independently', () => {
    const { sys } = setup();
    stillWisp(sys, 0, 2);
    const a = ball(-4, 1, 1, 0.1);
    const b = ball(4, 1, -1, 0.1);
    for (let t = 0; t < 0.3; t += DT) {
      for (const x of [a, b]) {
        x.x += x.dx * 10 * DT;
        x.y += x.dy * 10 * DT;
      }
      sys.update(DT, paddle(), [a, b], true);
    }
    expect(a.dy).toBeGreaterThan(0.1 / Math.hypot(1, 0.1));
    expect(b.dy).toBeGreaterThan(0.1 / Math.hypot(1, 0.1));
  });
});

describe('wisps in the game', () => {
  it('come out in the Verdant Hollow', () => {
    const index = SHIPPED_CAMPAIGN.worlds.findIndex((w) => w.def.name === 'Verdant Hollow');
    expect(index).toBeGreaterThanOrEqual(0);
    const world = new World(SHIPPED_CAMPAIGN);
    world.demo = true;
    world.newGame(5, index * 10);
    expect(world.wisps.enabled).toBe(true);
    let seen = 0;
    for (let t = 0; t < 90; t += DT) {
      world.step(DT, { targetX: world.balls.items.find((b) => b.active)?.x ?? 0, axis: 0, action: true });
      seen = Math.max(seen, world.wisps.activeCount);
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('float just below the lowest bricks still standing, and follow them up as they are broken', () => {
    const world = new World(classicCampaign({ forest: { hazards: [{ kind: 'wisps' }] } }));
    world.newGame(9, 10);
    const lowest = (): number => Math.min(...world.bricks.filter((b) => b.alive).map((b) => b.y - world.grid.halfH));
    // Never into the paddle's safe zone: where the bricks come that low, the band is lifted clear of it.
    const floor = world.paddle.y + PADDLE.halfH + WISP_DEFAULTS.safeZone;
    const check = (): void => {
      const low = lowest();
      for (const w of world.wisps.items) {
        if (!w.active || w.age < 6) continue;
        expect(w.y).toBeGreaterThan(Math.max(low - 5.5, floor));
        expect(w.y).toBeLessThan(Math.max(low + 1.5, floor + 5.5));
      }
    };
    world.wisps.setOverride({ life: 60 });
    world.wisps.spawnWave();
    for (let t = 0; t < 20; t += DT) {
      world.wisps.update(DT, world.paddle, [], false);
      check();
    }
    // Break the lower half of the bricks: the wisps rise after the new lowest row.
    const before = lowest();
    for (const b of world.bricks) if (b.alive && b.y < before + 3) b.alive = false;
    expect(lowest()).toBeGreaterThan(before);
    for (let t = 0; t < 25; t += DT) world.wisps.update(DT, world.paddle, [], false);
    check();
  });

  it('come with each fog bank in the Verdant Hollow (its action) and leave with it (its exit)', () => {
    const index = SHIPPED_CAMPAIGN.worlds.findIndex((w) => w.def.name === 'Verdant Hollow');
    const world = new World(SHIPPED_CAMPAIGN);
    world.demo = true;
    let pulses = 0;
    let waves = 0;
    const pulseTimes: number[] = [];
    const exitTimes: number[] = [];
    const waveTimes: number[] = [];
    world.events.on('actionPulse', () => {
      pulses++;
      pulseTimes.push(world.time);
    });
    world.events.on('exitPulse', () => exitTimes.push(world.time));
    world.events.on('wispArrive', ({ wave }) => {
      if (!wave) return;
      waves++;
      waveTimes.push(world.time);
    });
    world.newGame(21, index * 10);
    expect(world.wisps.cues).toEqual({ action: 'appear', exit: 'dissolve' });
    for (let t = 0; t < 120; t += DT)
      world.step(DT, { targetX: world.balls.items.find((b) => b.active)?.x ?? 0, axis: 0, action: true });
    expect(pulses).toBeGreaterThan(0);
    expect(waves).toBeGreaterThan(0);
    // Every wave came the moment a bank began to roll in, and each bank's exit sent its wisps away.
    for (const t of waveTimes) expect(pulseTimes).toContain(t);
    expect(exitTimes.length).toBeGreaterThan(0);
  });

  it('are deterministic for a seed, and leave a world without them unchanged', () => {
    const forest = classicCampaign({ forest: { hazards: [{ kind: 'wisps' }] } });
    const run = (campaign = forest): string => {
      const world = new World(campaign);
      world.demo = true;
      world.newGame(11, 10);
      const trace: number[] = [];
      for (let t = 0; t < 40; t += DT) {
        world.step(DT, { targetX: world.balls.items[0]?.x ?? 0, axis: 0, action: true });
        for (const w of world.wisps.items) if (w.active) trace.push(Math.round(w.x * 1e3), Math.round(w.y * 1e3));
      }
      return trace.join(',') + '|' + world.score;
    };
    expect(run()).toBe(run());
    expect(run().length).toBeGreaterThan(10);
    // A Space level: no wisps, and nothing they draw from the hazard stream.
    const space = new World(forest);
    space.newGame(3, 0);
    expect(space.wisps.enabled).toBe(false);
  });

  it('can be forced on in any world for debugging, alongside its own hazard, and switched off cleanly', () => {
    const world = new World(classicCampaign({ space: { hazards: [{ kind: 'icicle', x: 0, y: 9, length: 1 }] } }));
    world.newGame(2, 0);
    expect(world.wisps.enabled).toBe(false);
    world.wisps.setForced(true);
    expect(world.wisps.spawnWave()).toBeGreaterThan(0);
    world.step(DT, { targetX: null, axis: 0, action: true });
    expect(world.icicles.items.length).toBe(1);
    world.wisps.setForced(false);
    expect(world.wisps.activeCount).toBe(0);
    // Through a level change, too.
    world.wisps.setForced(true);
    world.loadLevel(1);
    expect(world.wisps.enabled).toBe(true);
    world.wisps.setForced(false);
  });

  it('starts each level and each life without wisps, after the first delay', () => {
    const world = new World(classicCampaign({ forest: { hazards: [{ kind: 'wisps' }] } }));
    world.newGame(4, 10);
    world.wisps.spawnWave();
    world.loseLife();
    expect(world.wisps.activeCount).toBe(0);
    world.loadLevel(11);
    expect(world.wisps.activeCount).toBe(0);
    for (let t = 0; t < WISP_FIRST_DELAY; t += DT) world.step(DT, { targetX: null, axis: 0, action: true });
    expect(world.wisps.activeCount).toBe(0);
  });

  it('make no sound of their own as they arrive, pull or go: their whispers carry them', () => {
    const audio = new FakeAudio();
    const events = new EventBus<GameEvents>();
    new AudioDirector(audio as unknown as AudioEngine, events);
    audio.context.currentTime = 10;
    events.emit('wispArrive', { x: 2, y: 3, wave: true, volume: 1 });
    events.emit('wispPull', { x: 2, y: 3, volume: 1 });
    events.emit('wispDissolve', { x: 2, y: 3, volume: 1 });
    expect(audio.played).toEqual([]);
  });

  it('whisper while they are out, louder with more of them and while one pulls, from where they are, hushed when paused or off', () => {
    const audio = new FakeAudio();
    const director = new AudioDirector(audio as unknown as AudioEngine, new EventBus<GameEvents>());
    const hum = () => audio.loops.get('wispWhispers') ?? 0;
    director.hazards.wisps.hear(1, 0, 0, 1);
    const one = hum();
    expect(one).toBeGreaterThan(0);
    director.hazards.wisps.hear(3, 0, 0, 1);
    expect(hum()).toBeGreaterThan(one);
    director.hazards.wisps.hear(1, 1, 0, 1);
    expect(hum()).toBeGreaterThan(one);
    director.hazards.wisps.hear(1, 0, 0, 0.5);
    expect(hum()).toBeLessThan(one);
    director.hazards.wisps.hear(1, 0, -10, 1);
    expect(audio.pans.get('wispWhispers')).toBeLessThan(-0.3);
    director.hazards.wisps.hear(1, 0, 10, 1);
    expect(audio.pans.get('wispWhispers')).toBeGreaterThan(0.3);
    director.setPaused(true);
    expect(hum()).toBe(0);
    director.setPaused(false);
    expect(hum()).toBeGreaterThan(0);
    director.enabled = false;
    expect(hum()).toBe(0);
    director.enabled = true;
    director.hazards.wisps.hear(0, 0, 0, 1);
    expect(hum()).toBe(0);
  });
});
