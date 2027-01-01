import { describe, expect, it, vi } from 'vitest';
import forest from './support/verdant-hollow.json';
import space from '../public/worlds/outer-space.json';
import {
  assess,
  clearsWithin,
  differs,
  fromArchive,
  fromResults,
  interval,
  timeForShare,
  yourScore,
  type Source,
} from '../editor/src/assessment';
import { layouts } from '../editor/src/layouts';
import { mergeResults, outdatedLevels, resultsKey, type Results } from '../editor/src/SimulationRunner';
import { gapSeconds, tailSeconds, traceRecording, traceRun, type Trace } from '../editor/src/runTrace';
import { authoredEntry, validateWorld, type AuthoredWorld } from '../src/content/authoredWorlds';
import { Campaign } from '../src/content/campaign';
import { RecordingWorld } from '../src/gameplay/Replay';
import { STANDARD } from '../tools/difficulty/player';
import { onlyPlayer, score, type Experiment } from '../tools/difficulty/score';
import { simulate, trial } from '../tools/difficulty/simulate';

// The editor ships no reports at present: these are earlier ones, of the world in support/, as `npm run measure:verdant -- --publish` writes them.
vi.mock('../editor/src/playtests.json', () => import('./support/playtests.json'));

/** As the worlds were when reported on: before levels had drops of their own. */
function recorded(data: unknown): AuthoredWorld {
  const file = validateWorld(data);
  const drops = [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 4, 4];
  file.levels = file.levels.map((l, i) => ({ ...l, powerUpDrops: drops[i], extraLife: false, slow: false }));
  return file;
}

const report = (file: AuthoredWorld, source?: Source) => assess(file, layouts(file), source);

describe('level assessment', () => {
  it('breaks the shipped scores into the parts they were made of', () => {
    const file = recorded(forest);
    const levels = report(file, fromArchive(file)!);
    expect(levels.every((l) => l.parts && !l.stale)).toBe(true);
    expect(levels[14].parts!.hp).toBe(Math.max(...levels.map((l) => l.parts!.hp)));
    expect(levels[0].parts!.speed).toBe(0);
    expect(levels[14].parts!.speed).toBe(1);
  });

  it('scores your attempts on the simulation’s scale', () => {
    const file = recorded(forest);
    const source = fromArchive(file)!;
    const levels = report(file, source);
    levels.forEach(({ row, layout }, stage) => {
      const yours = (clears: number, time: number) =>
        yourScore(levels, source.runs, stage, { clears, time, runs: source.runs })!;
      // The same results make the same score, however easy or hard the level.
      expect(yours(row!.clears, row!.time)).toBeCloseTo(row!.score, 10);
      expect(yours(row!.clears, row!.time - 5)).toBeLessThan(row!.score);
      expect(yours(row!.clears - 5, row!.time)).toBeGreaterThan(row!.score);
      expect(yours(0, layout.seconds)).toBeGreaterThan(row!.score);
    });
    const yours = { clears: 1, time: 30, runs: 1 };
    expect(yourScore(report(file), 0, 0, yours)).toBeUndefined();
    file.levels[3] = { ...file.levels[3], powerUpDrops: 0 };
    const edited = report(file, source);
    expect(yourScore(edited, source.runs, 3, yours)).toBeUndefined();
    expect(yourScore(edited, source.runs, 4, yours)).toBeDefined();
  });

  it('keeps an edited level’s old results, marked out of date', () => {
    const file = recorded(forest);
    const source = fromArchive(file)!;
    file.levels[3] = { ...file.levels[3], powerUpDrops: 0 };
    const levels = report(file, source);
    expect(levels.filter((l) => l.stale).map((l) => l.stage)).toEqual([3]);
    expect(levels[3].row?.score).toBe(4.6);
    expect(levels[3].flags).toEqual([]);
    // Without all of them up to date, the parts would not add up to the scores shown.
    expect(levels[0].parts).toBeUndefined();
    file.world = { ...file.world, tier: 4 };
    expect(report(file, source).every((l) => l.stale)).toBe(true);
  });

  it('works from reports without hazards, and with none at all', () => {
    const file = recorded(space);
    const levels = report(file, fromArchive(file)!);
    expect(levels.every((l) => l.row && !l.parts)).toBe(true);
    expect(report(file).every((l) => !l.row && !l.stale && !l.flags.length)).toBe(true);
  });

  it('points out dips, but not ones a few seeds could make by luck', () => {
    const file = recorded(forest);
    const source = structuredClone({ ...fromArchive(file)!, matches: undefined });
    source.rows[7].score = source.rows[6].score - 0.5;
    const dips = (runs: number) =>
      report(file, { ...source, runs, matches: () => true })[7].flags.filter((f) => f.text.startsWith('Easier'));
    expect(dips(123)).toHaveLength(1);
    expect(dips(9)).toHaveLength(0);
  });

  it('knows how little a few attempts say', () => {
    expect(interval(3, 3)[0]).toBeLessThan(0.5);
    expect(interval(123, 123)[0]).toBeGreaterThan(0.95);
    expect(differs(6, 9, 4, 9)).toBe(false);
    expect(differs(100, 123, 60, 123)).toBe(true);
    expect(differs(9, 9, 9, 9)).toBe(false);
  });

  it('estimates shorter time goals from when attempts cleared, and never longer ones', () => {
    const times = [20, 30, 40, 50];
    const row = { score: 5, clears: 4, time: 40, outcomes: { clock: 1, lives: 0, left: 2, losses: 0, times } };
    expect(clearsWithin(row, 5, 40, 60)).toBe(0.6);
    expect(clearsWithin(row, 5, 90, 60)).toBeNull();
    expect(timeForShare(row, 5, 0.5)).toBe(40);
    expect(timeForShare(row, 5, 0.9)).toBeNull();
  });
});

describe('simulating only what changed', () => {
  const run = (file: AuthoredWorld, stages?: number[]): Experiment => ({
    file,
    rounds: 1,
    batches: Object.fromEntries(
      (['fresh', 'noWisps'] as const).map((c) => [c, simulate(file, c, 1, stages, undefined, [STANDARD])]),
    ) as unknown as Experiment['batches'],
  });
  const short = validateWorld(forest);
  short.levels = short.levels.map((l) => ({ ...l, timeLimit: 6 }));

  it('gives the same results as simulating the whole world again', { timeout: 30000 }, () => {
    const all = short.levels.map((_, i) => i);
    const before = mergeResults(short, run(short), all, []);
    expect(before.map((r) => r.score)).toEqual(score(run(short)).map((r) => r.score));
    const last: Results = { key: resultsKey(short), label: '', runs: 1, rows: before };
    expect(outdatedLevels(short, last, 1, undefined)).toEqual([]);

    const edited = structuredClone(short);
    edited.levels[2] = { ...edited.levels[2], timeLimit: 9 };
    const outdated = outdatedLevels(edited, last, 1, undefined)!;
    expect(outdated).toEqual([2]);
    expect(mergeResults(edited, run(edited, outdated), outdated, before)).toEqual(
      mergeResults(edited, run(edited), all, []),
    );
    expect(report(edited, fromResults(last)!).filter((l) => l.stale)).toHaveLength(1);

    // Other seeds, another timing or another world need every level again.
    expect(outdatedLevels(short, last, 123, undefined)).toBeNull();
    expect(outdatedLevels(short, last, 1, { delayMs: 200, jitterMs: 0 })).toBeNull();
    const faster = { ...short, world: { ...short.world, tier: 4 as const } };
    expect(outdatedLevels(faster, last, 1, undefined)).toBeNull();
  });
});

it('rates one player the same when the command line simulated the others as well', { timeout: 30000 }, () => {
  const file = validateWorld(forest);
  file.levels = file.levels.map((l) => ({ ...l, timeLimit: 6 }));
  const batches = (skills?: (typeof STANDARD)[]) => ({
    fresh: simulate(file, 'fresh', 1, undefined, undefined, skills),
    noWisps: simulate(file, 'noWisps', 1, undefined, undefined, skills),
  });
  const alone: Experiment = { file, rounds: 1, batches: batches([STANDARD]) };
  expect(score(onlyPlayer({ file, rounds: 1, batches: batches() }, STANDARD))).toEqual(score(alone));
});

describe('what happened in an attempt', () => {
  it('is the same watched live and read back from its recording', () => {
    const file = validateWorld(forest);
    const world = new RecordingWorld(new Campaign([authoredEntry(file)]));
    let attempt: ReturnType<typeof traceRun> | undefined;
    world.events.on('levelLoaded', () => (attempt = traceRun(world, () => world.recording.ticks)));
    trial(world, 13, 'fresh', 'beginner', 0, undefined, () => attempt?.step());
    const live = attempt!.finish();
    expect(traceRecording(file, world.recording)).toEqual(live);
    expect(live.ticks).toBe(world.recording.ticks);
    expect(live.bricks[0]).toEqual([0, live.total]);
    expect(live.bricks.at(-1)![1]).toBe(live.left);
    expect(live.returns).toBeGreaterThan(0);
    expect(gapSeconds(live)).toBeGreaterThan(0);
    expect(gapSeconds(live)).toBeLessThan(live.ticks / 120);
  });

  it('times the last bricks only when the attempt got to them', () => {
    const trace = {
      total: 10,
      left: 0,
      ticks: 1200,
      bricks: [
        [0, 10],
        [240, 5],
        [600, 3],
        [1200, 0],
      ],
    } as unknown as Trace;
    expect(tailSeconds(trace)).toBe(5);
    expect(tailSeconds({ ...trace, bricks: trace.bricks.slice(0, 2) })).toBeNull();
    expect(tailSeconds({ ...trace, total: 3 })).toBeNull();
  });
});
