import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import sunken from '../public/worlds/sunken-citadel.json';
import { createWorld, validateWorld } from '../src/content/authoredWorlds';
import { EventBus } from '../src/engine/core/EventBus';
import { Random } from '../src/engine/core/Random';
import { BALL, PADDLE, SIM } from '../src/gameplay/config';
import type { GameEvents } from '../src/gameplay/events';
import { KrakenBubbles } from '../src/gameplay/hazards/kraken/KrakenBubbles';
import { KRAKEN, KRAKEN_DEFAULTS, type KrakenSettings } from '../src/gameplay/hazards/kraken/krakenInfo';
import { KrakenSystem, type TentacleState } from '../src/gameplay/hazards/kraken/kraken';
import { KrakenSound } from '../src/gameplay/hazards/kraken/KrakenSound';
import { TentacleMesh } from '../src/gameplay/hazards/kraken/TentacleMesh';
import { HINT_GRABS, WrenchHint } from '../src/gameplay/hazards/kraken/WrenchHint';
import { validateHazards } from '../src/gameplay/hazards/hazards';
import type { CueResponses } from '../src/gameplay/hazards/hazardCues';
import type { Ball } from '../src/gameplay/types';
import { World } from '../src/gameplay/World';
import { FakeAudio } from './support/fakeAudio';
import { SHIPPED_CAMPAIGN } from './support/worlds';

const DT = SIM.step;
const ARENA = { left: -14, right: 14, top: 10, bottom: -10 };
const CUES = { warning: 'stir', action: 'attack', exit: 'withdraw' } as const;
/** From the boil starting to the blow landing, on a first level. */
const BLOW = KRAKEN_DEFAULTS.warnFirst + KRAKEN.rise + KRAKEN.poise + KRAKEN.slam + 4 * DT;

function ball(x: number, y: number, dx = 0, dy = -1): Ball {
  return { active: true, x, y, px: x, py: y, dx, dy, stuck: false, stuckOffset: 0, stuckTime: 0 };
}

function setup(def: Partial<KrakenSettings> = {}, cues: CueResponses = CUES, seed = 1, difficulty = 0) {
  const events = new EventBus<GameEvents>();
  const heard: string[] = [];
  for (const name of [
    'krakenStir',
    'krakenBoil',
    'krakenBurst',
    'krakenSlam',
    'krakenGrab',
    'krakenWrench',
    'krakenRelease',
    'krakenBrushed',
  ] as const)
    events.on(name, () => heard.push(name.slice(6)));
  const paddle = { ...new World(SHIPPED_CAMPAIGN).paddle, y: PADDLE.y, x: 0, vx: 0, steer: 0 };
  const sys = new KrakenSystem(new Random(seed), events);
  sys.cues.load(cues);
  sys.load([{ kind: 'kraken', ...def }], difficulty, ARENA);
  const run = (seconds: number, balls: Ball[] = [], live = true, each: () => void = () => {}) => {
    for (let t = 0; t < seconds; t += DT) {
      sys.update(DT, paddle, balls, live);
      each();
    }
  };
  /** A player who gets clear as each one bursts up. */
  const dodge = () =>
    events.on('krakenBurst', ({ x }) => {
      paddle.x = x > 0 ? x - 7 : x + 7;
    });
  const out = () => sys.tentacles.filter((t) => t.active);
  return { sys, events, heard, paddle, run, out, dodge };
}

/** An attack whose first tentacle is on its way, the paddle standing where it will strike. */
function under(def: Partial<KrakenSettings> = {}) {
  const h = setup({ gapFirst: 10, ...def });
  h.sys.respond('attack');
  h.run(KRAKEN.first + 2 * DT);
  h.paddle.x = h.out()[0].x;
  h.paddle.steer = h.paddle.x;
  return h;
}

describe('the kraken', () => {
  it('stirs, then sends up tentacles until it withdraws', () => {
    const { sys, heard, run, out, dodge } = setup();
    dodge();
    sys.respond('stir');
    run(4);
    expect([sys.phase, heard, out()]).toEqual(['stirring', ['Stir'], []]);
    sys.respond('attack');
    run(8);
    expect(heard.filter((h) => h === 'Boil').length).toBeGreaterThanOrEqual(3);
    sys.respond('withdraw');
    run(4);
    const so = heard.length;
    run(10);
    expect([sys.phase, out(), heard.length]).toEqual(['calm', [], so]);
  });

  it('boils first, long enough to get clear, and hits nothing that has moved away', () => {
    const { heard, paddle, run, out } = under();
    const x = out()[0].x;
    run(KRAKEN_DEFAULTS.warnFirst - 0.05);
    expect(out()[0].state).toBe('boil');
    paddle.x = x + PADDLE.width / 2 + KRAKEN.reach + 0.01;
    run(3);
    expect(heard).toEqual(['Boil', 'Burst', 'Slam']);
    expect(paddle.held).toBe(false);
    expect(out()).toEqual([]);
  });

  it('holds a paddle it comes down on, then lets go, and strikes it no more for a moment', () => {
    const { sys, heard, paddle, run } = under();
    run(BLOW);
    expect(heard).toEqual(['Boil', 'Burst', 'Slam', 'Grab']);
    expect(paddle.held).toBe(true);
    expect(sys.paddleTint).not.toBeNull();
    run(KRAKEN_DEFAULTS.hold - 0.2);
    expect(paddle.held).toBe(true);
    run(0.3);
    expect([paddle.held, heard.at(-1), sys.paddleTint]).toEqual([false, 'Release', null]);
  });

  it('is wrenched off sooner by steering left and right, but not by holding one way', () => {
    const heldFor = (steer: (t: number) => number) => {
      const { paddle, run } = under();
      run(BLOW);
      let t = 0;
      run(3, [], true, () => {
        if (!paddle.held) return;
        t += DT;
        paddle.steer = steer(t);
      });
      return t;
    };
    const still = heldFor(() => 0);
    expect(heldFor((t) => t * 8)).toBeGreaterThan(still - KRAKEN_DEFAULTS.wrench - 0.05);
    expect(heldFor((t) => 3 * Math.sin(t * 25))).toBeLessThan(still * 0.6);
  });

  it('works loose as it is wrenched, and is flung off lashing, or slides away if it is left to tire', () => {
    const outcome = (steer: (t: number) => number) => {
      const { events, paddle, run, out } = under();
      run(BLOW);
      const loose: number[] = [];
      let forced: boolean | null = null;
      events.on('krakenWrench', (e) => loose.push(e.loose));
      events.on('krakenRelease', (e) => (forced = e.forced));
      const first = paddle.heldGive;
      let most = first;
      let t = 0;
      run(4, [], true, () => {
        if (!paddle.held) return;
        paddle.steer = steer((t += DT));
        most = Math.max(most, paddle.heldGive);
      });
      expect(loose).toEqual([...loose].sort((a, b) => a - b));
      expect(first).toBeCloseTo(KRAKEN.give[0], 1);
      expect(most).toBeGreaterThan(first * 1.4);
      expect(most).toBeLessThanOrEqual(KRAKEN.give[1]);
      expect(out()).toEqual([]);
      return [forced, loose.length > KRAKEN.forced];
    };
    expect(outcome((t) => 3 * Math.sin(t * 25))).toEqual([true, true]);
    expect(outcome(() => 0)).toEqual([false, false]);
  });

  it('takes no harm from the ball, which flies through it: it strikes, and keeps its hold, all the same', () => {
    const { heard, paddle, run, out } = under();
    run(KRAKEN_DEFAULTS.warnFirst + KRAKEN.rise + 0.05);
    expect(out()[0].state).toBe('poise');
    const b = ball(out()[0].x + 0.5, PADDLE.y + 3, 0.6, -0.8);
    run(0.1, [b]);
    expect([b.dx, b.dy, out()[0].state]).toEqual([0.6, -0.8, 'poise']);
    run(BLOW - KRAKEN_DEFAULTS.warnFirst - KRAKEN.rise - 0.1);
    expect(paddle.held).toBe(true);
    // Felt once for as long as it is there.
    run(0.5, [ball(paddle.x, PADDLE.y + PADDLE.halfH + BALL.radius)]);
    expect([paddle.held, out()[0].state]).toEqual([true, 'grip']);
    expect(heard).toEqual(['Boil', 'Burst', 'Brushed', 'Slam', 'Grab', 'Brushed']);
  });

  it('never boils where the ball will land, so the ball can always be taken from one side of it', () => {
    for (let seed = 1; seed < 60; seed++) {
      const { sys, events, paddle, run } = setup({}, CUES, seed, 1);
      paddle.x = (seed % 9) - 4;
      const b = ball(((seed * 7) % 20) - 10, 4, seed % 2 ? 0.5 : -0.5, -0.866);
      const landing = b.x + (b.dx / -b.dy) * (b.y - (PADDLE.y + PADDLE.halfH + BALL.radius));
      if (Math.abs(landing) > 13) continue;
      events.on('krakenBoil', ({ x }) => {
        expect(Math.abs(x)).toBeLessThanOrEqual(14 - KRAKEN.edge);
        expect(Math.abs(x - landing)).toBeGreaterThanOrEqual(KRAKEN.beside[0] - 0.02);
      });
      sys.respond('attack');
      run(0.3, [b]);
    }
  });

  it('comes faster on later levels, never more than its limit at once', () => {
    const count = (difficulty: number) => {
      const { sys, heard, run, out, dodge } = setup({}, CUES, 3, difficulty);
      dodge();
      sys.respond('attack');
      run(30, [], true, () => {
        expect(out().length).toBeLessThanOrEqual(KRAKEN.most);
      });
      return heard.filter((h) => h === 'Boil').length;
    };
    expect(count(1)).toBeGreaterThan(count(0) * 1.3);
  });

  it('sinks away and lets go when play stops, or a life is lost', () => {
    for (const stop of ['dead', 'reset'] as const) {
      const { sys, paddle, run, out } = under();
      run(BLOW);
      expect(paddle.held).toBe(true);
      if (stop === 'reset') sys.reset();
      run(KRAKEN.retreat + 0.1, [], stop === 'reset');
      expect([paddle.held, out()]).toEqual([false, []]);
    }
  });

  it('comes and goes on its own timer when nothing cues it', () => {
    const { sys, run } = setup({ everyMin: 4, everyMax: 4, life: 3 }, {});
    const phases: string[] = [];
    run(12, [], true, () => {
      if (phases.at(-1) !== sys.phase) phases.push(sys.phase);
    });
    expect(phases).toEqual(['calm', 'stirring', 'attacking', 'calm']);
  });

  it('draws nothing from the shared hazard stream in a world without it', () => {
    const rng = new Random(5);
    const sys = new KrakenSystem(rng, new EventBus<GameEvents>());
    sys.load([{ kind: 'wisps' }], 0, ARENA);
    sys.respond('attack');
    sys.update(1, new World(SHIPPED_CAMPAIGN).paddle, [], true);
    sys.reset();
    expect(rng.next()).toBe(new Random(5).next());
  });

  it('is Sunken Citadel’s hazard, on its undersea cycle, and is checked when loaded', () => {
    const world = validateWorld(sunken);
    expect([world.hazard, world.hazardCues, world.ambience?.kind]).toEqual(['kraken', { kraken: CUES }, 'undersea']);
    expect(validateHazards([{ kind: 'kraken', hold: 1, junk: 1 }])).toEqual([{ kind: 'kraken', hold: 1 }]);
    expect(() => validateHazards([{ kind: 'kraken', hold: 9 }])).toThrow();
    expect(() => validateHazards([{ kind: 'kraken' }, { kind: 'kraken' }])).toThrow(/one set of kraken/);
    expect(validateWorld({ ...createWorld('x'), hazard: 'kraken' }).hazards).toEqual([{ kind: 'kraken' }]);
  });
});

it('a held paddle strains the way it is steered but goes nowhere, by pointer or keys', () => {
  const world = new World(SHIPPED_CAMPAIGN);
  world.newGame(1);
  const { paddle } = world;
  paddle.held = true;
  paddle.heldX = paddle.x;
  paddle.heldGive = KRAKEN.give[0];
  for (const input of [
    { targetX: 12, axis: 0, action: false },
    { targetX: null, axis: 1, action: false },
  ]) {
    for (let i = 0; i < 60; i++) world.step(DT, input);
    expect(paddle.x - paddle.heldX).toBeGreaterThan(0.2);
    expect(paddle.x - paddle.heldX).toBeLessThanOrEqual(KRAKEN.give[0]);
    expect(paddle.steer).toBeGreaterThan(paddle.heldX + 2);
  }
  paddle.held = false;
  for (let i = 0; i < 60; i++) world.step(DT, { targetX: 12, axis: 0, action: false });
  expect(paddle.x).toBeGreaterThan(5);
});

it('a tentacle’s drawn body is sound in every state: finite, no higher than it stands, its spine clear of the floor', () => {
  const texture = new THREE.Texture() as THREE.CanvasTexture;
  const mesh = new TentacleMesh({ map: texture, glow: texture, bump: texture }, new THREE.MeshStandardMaterial());
  const at = new THREE.Vector3();
  const t = {
    active: true,
    state: 'boil' as TentacleState,
    x: 3,
    left: 1,
    length: 1,
    from: 'boil' as const,
    id: 1,
    brushed: false,
  };
  let time = 0;
  const hold = { shift: 1.5, roll: 0.2, loose: 0.8 };
  mesh.wrenched(1);
  mesh.update(t, -10, hold, time, 1 / 60, 1, 1);
  expect(mesh.group.visible).toBe(false);
  for (const state of ['rise', 'poise', 'slam', 'lie', 'grip', 'recoil', 'retreat'] as const) {
    t.state = state;
    for (t.left = 1; t.left > 0; t.left -= 0.05) {
      mesh.update(t, -10, hold, (time += 1 / 60), 1 / 60, 1, 1);
      for (let q = 0; q <= 1; q += 0.1) {
        mesh.point(q, at);
        expect(Number.isFinite(at.x + at.y + at.z), state).toBe(true);
        expect(at.y, state).toBeGreaterThanOrEqual(-10.01);
        expect(at.y, state).toBeLessThan(-10 + 9);
        expect(Math.abs(at.x - 3), state).toBeLessThan(5);
      }
      const body = (mesh.group.children[0] as THREE.Mesh).geometry.attributes.position.array;
      expect(body.every(Number.isFinite), state).toBe(true);
    }
  }
});

it('its bubbles rise, pop and never pile up', () => {
  const bubbles = new KrakenBubbles();
  for (let i = 0; i < 20; i++) bubbles.burst(0, -9, -2, 50, 12, 1, 0.5);
  expect(bubbles.items.length).toBeLessThanOrEqual(420);
  const [one] = bubbles.items;
  const from = one.y;
  for (let i = 0; i < 20; i++) bubbles.update(1 / 60);
  expect(one.y).toBeGreaterThan(from);
  for (let i = 0; i < 180; i++) bubbles.update(1 / 60);
  expect(bubbles.items).toEqual([]);
});

it('every moment has its sound, from its own side, and a quiet world keeps quiet', () => {
  const play = (volume: number) => {
    const audio = new FakeAudio();
    const events = new EventBus<GameEvents>();
    const muffle = vi.spyOn(audio, 'muffleMusic');
    const pan = vi.fn((x: number) => x / 14);
    const kit = { audio, enabled: () => true, hushed: () => false, gate: () => true, pan };
    new KrakenSound(kit as unknown as ConstructorParameters<typeof KrakenSound>[0], events);
    events.emit('krakenStir', { volume });
    events.emit('krakenBoil', { x: 7, time: 1, volume });
    events.emit('krakenBurst', { x: 7, volume });
    events.emit('krakenSlam', { x: 7, caught: true, volume });
    events.emit('krakenGrab', { x: 7, volume });
    events.emit('krakenWrench', { x: 7, way: 1, loose: 0.5, volume });
    events.emit('krakenRelease', { x: 7, forced: true, volume });
    events.emit('krakenBrushed', { x: 7, volume });
    return { audio, muffle };
  };
  const { audio, muffle } = play(1);
  expect([...new Set(audio.samples)].sort()).toEqual(Object.keys(KrakenSound.samples).sort());
  expect(muffle).toHaveBeenCalledOnce();
  expect(play(0).audio.samples).toEqual([]);
});

it('shows how to wrench free the first couple of times the paddle is caught, and only while it is held', () => {
  const hint = new WrenchHint();
  const caught = () => {
    hint.caught();
    hint.update(true, 2, -9, 0.1);
    const shown = hint.mesh.visible;
    for (let i = 0; i < 60; i++) hint.update(false, 2, -9, 1 / 60);
    expect(hint.mesh.visible).toBe(false);
    return shown;
  };
  for (let i = 0; i < HINT_GRABS; i++) expect(caught()).toBe(true);
  expect(caught()).toBe(false);
});
