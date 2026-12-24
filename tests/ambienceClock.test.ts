import { describe, expect, it } from 'vitest';
import { SIM } from '../src/gameplay/config';
import { EventBus } from '../src/engine/core/EventBus';
import { Random } from '../src/engine/core/Random';
import type { GameEvents } from '../src/gameplay/events';
import type { HazardSystem } from '../src/gameplay/hazards/hazards';
import { CueSet, validateHazardCues, type HazardCue, type HazardResponse } from '../src/gameplay/hazards/hazardCues';
import { HazardTriggers } from '../src/gameplay/hazards/HazardTriggers';
import { AmbienceClock } from '../src/gameplay/ambience/AmbienceClock';
import { validateAmbience, type AmbienceSettings } from '../src/gameplay/ambience/settings';
import { World } from '../src/gameplay/World';
import { SHIPPED_CAMPAIGN } from './support/worlds';

/** Snow with a 20-30 s calm and no warning or action time: one pulse each cycle, as all ambiences once had. */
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
  calm: [20, 30],
  warning: [0, 0],
  action: [0, 0],
};
/** The same with a full cycle: a 4 s warning and a 10 s action. */
const CYCLE: AmbienceSettings = { ...SNOW, warning: [4, 4], action: [10, 10] };

/** A hazard recording what it is asked to do on each cue. */
function cueable(): HazardSystem & { done: HazardResponse[] } {
  return {
    cues: new CueSet('wisps'),
    done: [],
    respond(response: HazardResponse) {
      this.done.push(response);
    },
    load: () => {},
    reset: () => {},
    update: () => 0,
  };
}

/** Runs a clock over `settings`, returning when each pulse came (and the cues it handed on, in order). */
function run(settings: AmbienceSettings, seconds: number, live: (t: number) => boolean = () => true) {
  const events = new EventBus<GameEvents>();
  const cues: [HazardCue, number][] = [];
  let t = 0;
  const clock = new AmbienceClock(new Random(4), events, (cue) => cues.push([cue, t]));
  const at = { warning: [] as number[], action: [] as number[], exit: [] as number[] };
  events.on('warningPulse', ({ warning }) => {
    expect(warning).toBeGreaterThanOrEqual(settings.warning[0]);
    expect(warning).toBeLessThanOrEqual(settings.warning[1]);
    at.warning.push(t);
  });
  events.on('actionPulse', ({ action }) => {
    expect(action).toBeGreaterThanOrEqual(settings.action[0]);
    expect(action).toBeLessThanOrEqual(settings.action[1]);
    at.action.push(t);
  });
  events.on('exitPulse', () => at.exit.push(t));
  clock.load(settings, 0);
  const step = (until: number) => {
    for (; t < until; t += SIM.step) clock.update(SIM.step, live(t));
  };
  step(seconds);
  return { clock, at, cues, step };
}

describe('ambience cycle', () => {
  it('with no warning or action time: action and exit together, the first sooner, later levels more often', () => {
    const { at } = run(SNOW, 600);
    expect(at.warning).toHaveLength(0);
    expect(at.exit).toEqual(at.action);
    expect(at.action[0]).toBeGreaterThanOrEqual(10 - SIM.step);
    expect(at.action[0]).toBeLessThanOrEqual(15 + SIM.step);
    for (let i = 1; i < at.action.length; i++) {
      expect(at.action[i] - at.action[i - 1]).toBeGreaterThanOrEqual(20 - SIM.step);
      expect(at.action[i] - at.action[i - 1]).toBeLessThanOrEqual(30 + SIM.step);
    }
    const events = new EventBus<GameEvents>();
    const later = new AmbienceClock(new Random(4), events);
    const times: number[] = [];
    let t = 0;
    events.on('actionPulse', () => times.push(t));
    later.load(SNOW, 1);
    for (; t < 600; t += SIM.step) later.update(SIM.step, true);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeLessThanOrEqual(30 * 0.65 + SIM.step);
    expect(times.length).toBeGreaterThan(at.action.length);
  });

  it('runs warning, action, exit, calm: each after its time, the calm counted from the exit', () => {
    const { at, cues } = run(CYCLE, 900);
    expect(at.warning.length).toBeGreaterThan(5);
    for (let i = 0; i < at.exit.length; i++) {
      expect(at.action[i] - at.warning[i]).toBeCloseTo(4, 1);
      expect(at.exit[i] - at.action[i]).toBeCloseTo(10, 1);
    }
    for (let i = 1; i < at.warning.length; i++) {
      expect(at.warning[i] - at.exit[i - 1]).toBeGreaterThanOrEqual(20 - SIM.step);
      expect(at.warning[i] - at.exit[i - 1]).toBeLessThanOrEqual(30 + SIM.step);
    }
    // The hazards hear each pulse as it comes, in order.
    expect(cues.slice(0, 6).map(([cue]) => cue)).toEqual(['warning', 'action', 'exit', 'warning', 'action', 'exit']);
  });

  it('picks each cycle its own warning and action times within their ranges, so cycles vary', () => {
    const { at } = run({ ...SNOW, warning: [2, 6], action: [8, 14] }, 1500);
    const warnings = at.action.map((t, i) => t - at.warning[i]);
    const actions = at.exit.map((t, i) => t - at.action[i]);
    expect(warnings.length).toBeGreaterThan(10);
    for (const w of warnings) {
      expect(w).toBeGreaterThanOrEqual(2 - SIM.step);
      expect(w).toBeLessThanOrEqual(6 + SIM.step);
    }
    for (const a of actions) {
      expect(a).toBeGreaterThanOrEqual(8 - SIM.step);
      expect(a).toBeLessThanOrEqual(14 + SIM.step);
    }
    // Spread across the ranges, not one value.
    expect(Math.max(...warnings) - Math.min(...warnings)).toBeGreaterThan(2);
    expect(Math.max(...actions) - Math.min(...actions)).toBeGreaterThan(3);
  });

  it('keeps the same calm as with no warning or action, and moves on only while the ball is in play', () => {
    const plain = run(SNOW, 300);
    const cycle = run(CYCLE, 300);
    expect(cycle.at.warning[0]).toBeCloseTo(plain.at.action[0], 6);
    expect(run(CYCLE, 300, () => false).at.warning).toHaveLength(0);
    // Out of play for 10 s straight after the first warning: the action comes 10 s later than it would.
    const first = cycle.at.warning[0];
    const held = run(CYCLE, 60, (t) => t < first + 1 || t >= first + 11);
    expect(held.at.action[0] - held.at.warning[0]).toBeCloseTo(14, 1);
  });

  it('carries a warning or action through a lost life; a new level starts again in calm', () => {
    const first = run(CYCLE, 300).at.warning[0];
    const lost = run(CYCLE, first + 1);
    lost.clock.reset();
    lost.step(first + 1 + 3.1);
    expect(lost.at.action).toHaveLength(1);
    lost.clock.reset();
    lost.step(first + 1 + 3.1 + 10);
    expect(lost.at.exit).toHaveLength(1);
    const level = run(CYCLE, first + 1);
    level.clock.reset(true);
    level.step(first + 6);
    expect(level.at.action).toHaveLength(0);
  });

  it('hands each pulse to the hazards, each doing what the world asks of it, without the ambience knowing', () => {
    const hazard = cueable();
    const triggers = new HazardTriggers([hazard]);
    const events = new EventBus<GameEvents>();
    const clock = new AmbienceClock(new Random(4), events, (cue) => triggers.cue(cue));
    clock.load(CYCLE, 0);
    triggers.load(undefined);
    expect(hazard.cues?.responses).toEqual({});
    for (let t = 0; t < 100; t += SIM.step) clock.update(SIM.step, true);
    expect(hazard.done).toEqual([]);
    triggers.load({ wisps: { action: 'appear', exit: 'dissolve' } });
    expect(hazard.cues?.responses).toEqual({ action: 'appear', exit: 'dissolve' });
    for (let t = 0; t < 200; t += SIM.step) clock.update(SIM.step, true);
    expect(hazard.done.length).toBeGreaterThan(4);
    // They come and go in turn (switched on mid-cycle, the first may be a going).
    for (let i = 1; i < hazard.done.length; i++) expect(hazard.done[i]).not.toBe(hazard.done[i - 1]);
  });

  it('never runs in clear ambience', () => {
    const events = new EventBus<GameEvents>();
    const clock = new AmbienceClock(new Random(4), events);
    let pulses = 0;
    for (const name of ['warningPulse', 'actionPulse', 'exitPulse'] as const) events.on(name, () => pulses++);
    clock.load(undefined, 0);
    for (let t = 0; t < 300; t += SIM.step) clock.update(SIM.step, true);
    expect(pulses).toBe(0);
    expect(clock.calmLeft).toBe(Infinity);
  });
});

describe('ambience cycle settings', () => {
  it('are a calm range and warning and action times, within limits', () => {
    expect(validateAmbience({ ...SNOW, warning: [2, 4.5], action: [12, 20] })).toMatchObject({
      warning: [2, 4.5],
      action: [12, 20],
    });
    // A single number is that long every time.
    expect(validateAmbience({ ...SNOW, warning: 4.5, action: 12 })).toMatchObject({
      warning: [4.5, 4.5],
      action: [12, 12],
    });
    expect(() => validateAmbience({ ...SNOW, warning: [5, 3] })).toThrow(/warning/);
    expect(() => validateAmbience({ ...SNOW, action: [0, 61] })).toThrow(/action/);
    for (const warning of [-1, 31, Number.NaN, '4'])
      expect(() => validateAmbience({ ...SNOW, warning })).toThrow(/warning/);
    for (const action of [-1, 61, '4']) expect(() => validateAmbience({ ...SNOW, action })).toThrow(/action/);
    expect(() => validateAmbience({ ...SNOW, calm: [30, 20] })).toThrow(/calm/);
    expect(() => validateAmbience({ ...SNOW, calm: [1, 20] })).toThrow(/calm/);
  });

  it('read older files: `every` as the calm, `lead` as the warning, the action as the ambience usually has it', () => {
    const { kind, paths } = SNOW;
    expect(validateAmbience({ kind, paths, every: [12, 18] })).toMatchObject({
      calm: [12, 18],
      warning: [0, 0],
      action: [0, 0],
    });
    expect(validateAmbience({ kind: 'fog', paths, every: [10, 24], lead: 4 })).toMatchObject({
      calm: [10, 24],
      warning: [4, 4],
      action: [18, 18],
    });
    // Without a warning saved, the ambience's own (review 003 Q4: fog's 4 s foghorn lead was lost to 0).
    expect(validateAmbience({ kind: 'fog', paths, every: [10, 24] })).toMatchObject({
      warning: [4, 4],
      action: [18, 18],
    });
  });

  it("read older hazard cues as the hazard's first response on the action", () => {
    expect(validateHazardCues({ scarabs: 'pulse', wisps: 'storm' })).toEqual({
      scarabs: { action: 'swarm' },
      wisps: { action: 'appear' },
    });
    expect(validateHazardCues({ wisps: { action: 'appear', exit: 'dissolve' } })).toEqual({
      wisps: { action: 'appear', exit: 'dissolve' },
    });
    expect(() => validateHazardCues({ wisps: { action: 'swarm' } })).toThrow();
    expect(() => validateHazardCues({ wisps: { later: 'appear' } })).toThrow();
  });
});

describe('ambience cycle in the game', () => {
  it("the tomb's action brings its scarabs; other worlds' scarabs would keep their own time", () => {
    const world = new World(SHIPPED_CAMPAIGN);
    const index = SHIPPED_CAMPAIGN.worlds.findIndex((w) => w.def.name === 'Pharoughs Tomb');
    world.newGame(3, SHIPPED_CAMPAIGN.firstLevel(index));
    expect(world.scarabs.nests.length).toBeGreaterThan(0);
    expect(world.scarabs.cues.responses).toEqual({ action: 'swarm' });
    const kinds: string[] = [];
    world.events.on('actionPulse', ({ kind }) => kinds.push(kind));
    world.phase = 'live';
    for (let t = 0; t < 15 && kinds.length === 0; t += SIM.step) world.ambience.update(SIM.step, true);
    expect(kinds).toEqual(['dust']);
    expect(world.scarabs.nests.some((n) => n.state === 'warn')).toBe(true);
  });

  it('gives every shipped world with ambience a cycle, and none without', () => {
    const world = new World(SHIPPED_CAMPAIGN);
    SHIPPED_CAMPAIGN.worlds.forEach((entry, i) => {
      world.newGame(1, SHIPPED_CAMPAIGN.firstLevel(i));
      expect(Number.isFinite(world.ambience.calmLeft), entry.def.name).toBe(!!entry.ambience);
    });
  });
});
