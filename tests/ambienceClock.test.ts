import { describe, expect, it } from 'vitest';
import { SIM } from '../src/gameplay/config';
import { EventBus } from '../src/engine/core/EventBus';
import { Random } from '../src/engine/core/Random';
import type { GameEvents } from '../src/gameplay/events';
import type { HazardSystem } from '../src/gameplay/hazards/hazards';
import { HazardTriggers } from '../src/gameplay/hazards/HazardTriggers';
import { AmbienceClock } from '../src/gameplay/ambience/AmbienceClock';
import { validateAmbience, type AmbienceSettings } from '../src/gameplay/ambience/settings';
import { World } from '../src/gameplay/World';
import { SHIPPED_CAMPAIGN } from './support/worlds';

const SNOW: AmbienceSettings = {
  kind: 'snow',
  paths: [
    {
      points: [
        { x: -5, y: 10 },
        { x: 5, y: 10 },
      ],
    },
  ],
  every: [20, 30],
};

/** A hazard a cue can set off, counting how often it is. */
function cueable(): HazardSystem & { triggered: number } {
  return {
    cueable: 'scarabs',
    cued: false,
    triggered: 0,
    trigger() {
      this.triggered++;
    },
    load: () => {},
    reset: () => {},
    update: () => 0,
  };
}

/** Runs the clock for `seconds` and returns the time of each pulse. */
function pulses(clock: AmbienceClock, events: EventBus<GameEvents>, seconds: number, live = true): number[] {
  const at: number[] = [];
  let t = 0;
  const off = events.on('ambiencePulse', () => at.push(t));
  for (; t < seconds; t += SIM.step) clock.update(SIM.step, live);
  off?.();
  return at;
}

function clock(onPulse?: () => void) {
  const events = new EventBus<GameEvents>();
  return { events, clock: new AmbienceClock(new Random(4), events, onPulse) };
}

describe('ambience clock', () => {
  it("pulses within the ambience's wait, the first sooner, and later levels more often", () => {
    const first = clock();
    first.clock.load(SNOW, 0);
    const times = pulses(first.clock, first.events, 600);
    expect(times[0]).toBeGreaterThanOrEqual(10 - SIM.step);
    expect(times[0]).toBeLessThanOrEqual(15 + SIM.step);
    for (let i = 1; i < times.length; i++) {
      expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(20 - SIM.step);
      expect(times[i] - times[i - 1]).toBeLessThanOrEqual(30 + SIM.step);
    }
    const last = clock();
    last.clock.load(SNOW, 1);
    const later = pulses(last.clock, last.events, 600);
    for (let i = 1; i < later.length; i++) expect(later[i] - later[i - 1]).toBeLessThanOrEqual(30 * 0.65 + SIM.step);
    expect(later.length).toBeGreaterThan(times.length);
  });

  it('waits while the ball is out of play, and never pulses in clear ambience', () => {
    const { clock: c, events } = clock();
    c.load(SNOW, 0);
    expect(pulses(c, events, 300, false)).toHaveLength(0);
    c.load(undefined, 0);
    expect(pulses(c, events, 300)).toHaveLength(0);
  });

  it('sets off the hazards cued by pulses on each one, and no others, without the ambience knowing of them', () => {
    const hazard = cueable();
    const triggers = new HazardTriggers([hazard]);
    const { clock: c, events } = clock(() => triggers.cue('pulse'));
    c.load(SNOW, 0);
    triggers.load(undefined);
    expect(hazard.cued).toBe(false);
    pulses(c, events, 100);
    expect(hazard.triggered).toBe(0);
    triggers.load({ scarabs: 'pulse' });
    expect(hazard.cued).toBe(true);
    const times = pulses(c, events, 100);
    expect(hazard.triggered).toBe(times.length);
    expect(times.length).toBeGreaterThan(2);
  });
});

describe('a warning before each pulse', () => {
  const WARNED: AmbienceSettings = { ...SNOW, lead: 4 };
  /** Runs the clock, returning the times of each warning and pulse, and when the cued hazard came out. */
  function run(settings: AmbienceSettings, seconds: number, live: (t: number) => boolean = () => true) {
    const hazard = cueable();
    const triggers = new HazardTriggers([hazard]);
    const warnings: number[] = [];
    const arrivals: number[] = [];
    const cued: number[] = [];
    let t = 0;
    const events = new EventBus<GameEvents>();
    const c = new AmbienceClock(new Random(4), events, () => {
      triggers.cue('pulse');
      cued.push(t);
    });
    events.on('ambienceWarning', ({ lead }) => {
      expect(lead).toBe(4);
      warnings.push(t);
    });
    events.on('ambiencePulse', () => arrivals.push(t));
    c.load(settings, 0);
    triggers.load({ scarabs: 'pulse' });
    for (; t < seconds; t += SIM.step) c.update(SIM.step, live(t));
    return { warnings, arrivals, cued, hazard, clock: c };
  }

  it('warns, and the pulse (and the hazards it sets off) comes the lead later', () => {
    const { warnings, arrivals, cued, hazard } = run(WARNED, 600);
    expect(warnings.length).toBeGreaterThan(5);
    expect(arrivals.length).toBeGreaterThanOrEqual(warnings.length - 1);
    for (let i = 0; i < arrivals.length; i++) expect(arrivals[i] - warnings[i]).toBeCloseTo(4, 1);
    expect(cued).toEqual(arrivals);
    expect(hazard.triggered).toBe(arrivals.length);
    // The wait for the next warning starts once the pulse has come.
    for (let i = 1; i < warnings.length; i++) {
      expect(warnings[i] - arrivals[i - 1]).toBeGreaterThanOrEqual(20 - SIM.step);
      expect(warnings[i] - arrivals[i - 1]).toBeLessThanOrEqual(30 + SIM.step);
    }
  });

  it('keeps the same waits as without a warning, and no warning at all without a lead', () => {
    const plain = run(SNOW, 600);
    const warned = run(WARNED, 600);
    expect(plain.warnings).toHaveLength(0);
    expect(warned.warnings[0]).toBeCloseTo(plain.arrivals[0], 6);
    expect(warned.warnings[1] - warned.arrivals[0]).toBeCloseTo(plain.arrivals[1] - plain.arrivals[0], 6);
  });

  it('holds the lead while the ball is out of play, keeps it through a lost life, and a new level calls it off', () => {
    // Out of play for 10 s straight after the first warning: the pulse comes 10 s later than it would.
    const first = run(WARNED, 60).warnings[0];
    const held = run(WARNED, 60, (t) => t < first + 1 || t >= first + 11);
    expect(held.arrivals[0] - held.warnings[0]).toBeCloseTo(14, 1);
    const lost = run(WARNED, first + 1);
    lost.clock.reset();
    for (let t = 0; t < 3.1; t += SIM.step) lost.clock.update(SIM.step, true);
    expect(lost.arrivals).toHaveLength(1);
    const level = run(WARNED, first + 1);
    level.clock.reset(true);
    for (let t = 0; t < 4; t += SIM.step) level.clock.update(SIM.step, true);
    expect(level.arrivals).toHaveLength(0);
  });

  it('waits out a pulse that lasts (a fog bank) before the next wait begins, through a lost life too', () => {
    const FOGGY: AmbienceSettings = { ...WARNED, kind: 'fog' };
    const { warnings, arrivals } = run(FOGGY, 900);
    expect(arrivals.length).toBeGreaterThan(5);
    for (let i = 1; i < warnings.length; i++) {
      expect(warnings[i] - arrivals[i - 1]).toBeGreaterThanOrEqual(18 + 20 - SIM.step);
      expect(warnings[i] - arrivals[i - 1]).toBeLessThanOrEqual(18 + 30 + SIM.step);
    }
    // A life lost in the middle of a bank: the next warning still waits for the bank to clear first.
    const one = run(FOGGY, 120);
    const after = one.arrivals[0];
    const lost = run(FOGGY, after + 5);
    lost.clock.reset();
    let next = Infinity;
    const events = lost.warnings.length;
    for (let t = 0; t < 60 && next === Infinity; t += SIM.step) {
      lost.clock.update(SIM.step, true);
      if (lost.warnings.length > events) next = t;
    }
    expect(next).toBeGreaterThanOrEqual(13 + 20 - 0.1);
  });

  it('is a setting of 0-30 seconds, left out when 0', () => {
    expect(validateAmbience({ ...SNOW, lead: 4.5 }).lead).toBe(4.5);
    expect('lead' in validateAmbience({ ...SNOW, lead: 0 })).toBe(false);
    for (const lead of [-1, 31, Number.NaN, '4']) expect(() => validateAmbience({ ...SNOW, lead })).toThrow(/warning/);
  });
});

describe('ambience in the game', () => {
  it("the tomb's pulses bring its scarabs; other worlds' scarabs would keep their own time", () => {
    const world = new World(SHIPPED_CAMPAIGN);
    const index = SHIPPED_CAMPAIGN.worlds.findIndex((w) => w.def.name === 'Pharoughs Tomb');
    world.newGame(3, index * 10);
    expect(world.scarabs.nests.length).toBeGreaterThan(0);
    expect(world.scarabs.cued).toBe(true);
    const kinds: string[] = [];
    world.events.on('ambiencePulse', ({ kind }) => kinds.push(kind));
    world.phase = 'live';
    for (let t = 0; t < 15 && kinds.length === 0; t += SIM.step) world.ambience.update(SIM.step, true);
    expect(kinds).toEqual(['dust']);
    expect(world.scarabs.nests.some((n) => n.state === 'warn')).toBe(true);
  });

  it('gives every shipped world with ambience a clock, and none without', () => {
    const world = new World(SHIPPED_CAMPAIGN);
    SHIPPED_CAMPAIGN.worlds.forEach((entry, i) => {
      world.newGame(1, i * 10);
      expect(Number.isFinite(world.ambience.untilNext), entry.def.name).toBe(!!entry.ambience);
    });
  });
});
