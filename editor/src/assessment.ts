import type { AuthoredWorld } from '../../src/content/authoredWorlds';
import type { Attempt } from '../../src/app/recordAttempts';
import { TAIL, timePlayed, type Play, type Times } from '../../tools/difficulty/play';
import { rate, weights, type Components, type Part } from '../../tools/difficulty/score';
import { archived, levelFingerprint, worldFingerprint, type Layout, type Measurement } from './layouts';
import type { Results } from './SimulationRunner';

export const SKILLS = ['beginner', 'intermediate', 'expert'] as const;

/** A set of simulated results for the world: one of its simulations, or the report shipped with the editor. */
export interface Source {
  label: string;
  /** Attempts per level, over the three skills. */
  runs: number;
  rows: Measurement[];
  /** What was simulated: the world's settings, and whether a level's layout is still the one measured. */
  settings: string;
  matches: (layout: Layout) => boolean;
  /** The same for two sources of the same version of the world. */
  version: string;
}

/** What a simulation was run on, from its stored key (SimulationRunner.resultsKey). */
export function parseKey(key: string): { settings: string; levels: string[] } | null {
  try {
    const value: unknown = JSON.parse(key);
    if (!Array.isArray(value) || typeof value[1] !== 'string' || !Array.isArray(value[2])) return null;
    return { settings: value[1], levels: value[2] as string[] };
  } catch {
    return null;
  }
}

/** When something was recorded, briefly: "1 Jan, 21:30". */
export const shortDate = (date: string): string =>
  new Date(date).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

export function fromResults(results: Results, date?: string): Source | null {
  const key = parseKey(results.key);
  if (!key || key.levels.length !== results.rows.length) return null;
  const when = date ? shortDate(date) : '';
  const name = results.slot === 'baseline' ? 'Baseline' : '';
  return {
    label: [name, when, results.label.replace(/^World /, '')].filter(Boolean).join(' · '),
    runs: results.runs,
    rows: results.rows,
    settings: key.settings,
    matches: ({ level, stage }) => key.levels[stage] === levelFingerprint(level, level.timeLimit ?? 0),
    version: results.key,
  };
}

/** The shipped report on this world (playtests.json), if it has one with as many levels. */
export function fromArchive(file: AuthoredWorld): Source | null {
  const report = archived(file);
  if (!report || report.levels.length !== file.levels.length) return null;
  return {
    label: 'Shipped report',
    runs: report.runs,
    rows: report.levels,
    settings: report.settings,
    matches: ({ level, stage, seconds }) => report.levels[stage].layout === levelFingerprint(level, seconds),
    version: 'report:' + report.settings,
  };
}

export interface Flag {
  /** warn: worth a look; note: explains the level. */
  tone: 'warn' | 'note';
  text: string;
  hint: string;
}

export interface Report {
  stage: number;
  layout: Layout;
  row?: Measurement;
  /** The level, or the world around it, changed after it was simulated: its numbers describe the older version. */
  stale: boolean;
  /** What the score is made of; absent when the results lack some of it, or are out of date. */
  parts?: Components;
  flags: Flag[];
}

export const capital = (text: string): string => text[0].toUpperCase() + text.slice(1);

export const TIME_NAMES: Record<keyof Times, { name: string; hint: string }> = {
  hitting: { name: 'Hitting bricks', hint: 'Shots that hit at least one breakable brick, until they came back' },
  wasted: { name: 'Wasted shots', hint: 'Serves and returns that came back, or were lost, without hitting one' },
  rebounds: {
    name: 'Low rebounds',
    hint: 'A falling ball turned back up off a low wall before the paddle could play it, until it next hit something that counts',
  },
  finish: { name: `Last ${TAIL} bricks`, hint: `Everything from ${TAIL} breakable bricks left to the end` },
  held: { name: 'Ball held', hint: 'The magnet holding the ball on the paddle' },
};

export interface Cause {
  name: string;
  detail: string;
  hint: string;
}
/**
 * What costs the most at a level. Each thing is measured against what would be a lot of it: a life lost an attempt, a
 * tenth of the time on wasted shots or low rebounds, or a fifth on the last bricks. When none gets there, the time goes
 * on breaking the bricks.
 */
export function mainCause(play: Play): Cause {
  const total = timePlayed(play) || 1;
  const share = (part: keyof Times): number => play.times[part] / total;
  const time = (part: keyof Times): string => `${Math.round(100 * share(part))}%`;
  const causes: (Cause & { weight: number })[] = [
    {
      name: 'Danger',
      detail: `${play.losses.toFixed(1)} lives`,
      hint: 'Lives are lost here more than time. Look at the ball speed, the hazard and how the ball comes down.',
      weight: play.losses,
    },
    {
      name: 'Wasted shots',
      detail: time('wasted'),
      hint: 'Many shots hit nothing breakable. Look for steel, phase bricks and gaps the ball slips through.',
      weight: share('wasted') / 0.1,
    },
    {
      name: 'Low rebounds',
      detail: time('rebounds'),
      hint: 'The lower walls keep sending the ball back up before it can be played. Look at the ball area in Arena.',
      weight: share('rebounds') / 0.1,
    },
    {
      name: 'Slow finish',
      detail: time('finish'),
      hint: 'The time goes on chasing the last few bricks. Look at where the stragglers are left.',
      weight: share('finish') / 0.2,
    },
  ];
  const [most] = causes.sort((a, b) => b.weight - a.weight);
  if (most.weight >= 1) return most;
  return {
    name: 'Brick count',
    detail: time('hitting'),
    hint: 'Nothing else costs much: the time goes on breaking the bricks. Their HP and the time goal set the difficulty.',
  };
}

/** The simulated player whose time, lives lost and wasted shots are nearest to `you`. */
export function closestSkill(you: Play, simulated: Record<string, Play>): (typeof SKILLS)[number] {
  const wasted = (play: Play): number => play.wasted / (play.shots || 1);
  const distance = (them: Play): number =>
    Math.abs(timePlayed(you) - timePlayed(them)) / (timePlayed(them) || 1) +
    Math.abs(you.losses - them.losses) / 3 +
    Math.abs(wasted(you) - wasted(them));
  return [...SKILLS].sort((a, b) => distance(simulated[a]) - distance(simulated[b]))[0];
}

/** Share of attempts cleared, 0 to 1. */
export const clearRate = (clears: number, runs: number): number => (runs ? clears / runs : 0);

/** 95% Wilson interval for a clear rate: what a few seeds can really say. */
export function interval(clears: number, runs: number): [number, number] {
  if (!runs) return [0, 1];
  const z = 1.96;
  const p = clears / runs;
  const scale = 1 + (z * z) / runs;
  const mid = (p + (z * z) / (2 * runs)) / scale;
  const half = (z * Math.sqrt((p * (1 - p)) / runs + (z * z) / (4 * runs * runs))) / scale;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

/** Whether two clear rates differ by more than chance usually would (two proportions, 95%). */
export function differs(a: number, runsA: number, b: number, runsB: number): boolean {
  if (!runsA || !runsB) return false;
  const pooled = (a + b) / (runsA + runsB);
  const error = Math.sqrt(pooled * (1 - pooled) * (1 / runsA + 1 / runsB));
  return error > 0 && Math.abs(a / runsA - b / runsB) / error > 1.96;
}

/** The share of attempts that would clear with a goal of `seconds`; null when it is longer than what was simulated. */
export function clearsWithin(row: Measurement, runs: number, seconds: number, simulated: number): number | null {
  if (!row.outcomes || seconds > simulated) return null;
  return clearRate(row.outcomes.times.filter((t) => t <= seconds).length, runs);
}

/** When `share` of all attempts had cleared, or null if that many never did. */
export function timeForShare(row: Measurement, runs: number, share: number): number | null {
  return row.outcomes?.times[Math.ceil(share * runs) - 1] ?? null;
}

/** With fewer attempts than this a level, a score can move by half a point or more on luck alone. */
export const ROUGH = 60;

function flagsOf(reports: Report[], i: number, runs: number): Flag[] {
  const { row, layout, stale } = reports[i];
  if (!row || stale) return [];
  const flags: Flag[] = [];
  const add = (tone: Flag['tone'], text: string, hint: string) => flags.push({ tone, text, hint });
  const before = reports[i - 1];
  if (before?.row && !before.stale) {
    const step = row.score - before.row.score;
    // An even climb from 3 to 9 rises by this much a level.
    const even = 6 / Math.max(1, reports.length - 1);
    const luck = runs < ROUGH ? 0.6 : 0;
    if (step < -0.25 - luck)
      add(
        'warn',
        `Easier than level ${i}`,
        'The curve dips here. Shorten the time goal, add HP, or swap the two levels.',
      );
    else if (step > Math.max(1, even * 2.5) + luck)
      add('warn', `Jump of ${step.toFixed(1)} from level ${i}`, 'Ease this level, or make the one before it harder.');
  }
  const fresh = row.comparisons?.fresh;
  const each = runs / SKILLS.length;
  if (fresh) {
    const { beginner, expert } = fresh;
    const { beginner: beginners, expert: experts } = row.play ?? {};
    if (beginner.clears / each < 0.4)
      add(
        'warn',
        `Beginners clear ${Math.round((100 * beginner.clears) / each)}%`,
        'Most beginners stop here. More time or an extra pickup helps them most.',
      );
    if (expert.clears < beginner.clears && differs(expert.clears, each, beginner.clears, each))
      add(
        'warn',
        'Experts clear less often than beginners',
        experts && beginners && experts.wasted / experts.shots > 1.5 * (beginners.wasted / beginners.shots)
          ? `Experts waste ${Math.round((100 * experts.wasted) / experts.shots)}% of their shots here and beginners ${Math.round((100 * beginners.wasted) / beginners.shots)}%. The simulated expert may be aiming badly: watch its failures before changing the level.`
          : 'Precise aim is not rewarded. Look for bricks only reachable by lucky bounces, and watch the failed expert replays.',
      );
  }
  const used = row.time / layout.seconds;
  if (row.clears * 2 <= runs)
    add(
      'warn',
      'Half or more of the attempts fail',
      'The median attempt never clears, so the median time is the time goal.',
    );
  else if (used > 0.9)
    add(
      'note',
      `The median attempt uses ${Math.round(used * 100)}% of the clock`,
      'Many attempts finish close to the limit, so small changes to the time goal matter here.',
    );
  else if (used < 0.45)
    add(
      'note',
      `The median attempt uses ${Math.round(used * 100)}% of the clock`,
      'The clock puts on little pressure. A shorter goal raises it.',
    );
  if (row.hazard !== undefined && Math.abs(row.hazard) >= 0.1)
    add(
      'note',
      row.hazard > 0
        ? `Hazard costs ${Math.round(row.hazard * 100)}% of clears`
        : `Hazard adds ${Math.round(-row.hazard * 100)}% more clears`,
      row.hazard > 0
        ? 'Much of the difficulty is the hazard. Its settings move this level more than its bricks.'
        : 'The hazard deflects balls into the bricks here more than it gets in the way.',
    );
  return flags;
}

/** Every level of the world beside its results in `source`, with what stands out. */
export function assess(file: AuthoredWorld, cards: Layout[], source: Source | undefined): Report[] {
  const sameWorld = source?.settings === worldFingerprint(file);
  const reports = cards.map((layout, stage): Report => {
    const row = source?.rows[stage];
    return { stage, layout, row, stale: !!row && !(sameWorld && source!.matches(layout)), flags: [] };
  });
  if (reports.every((r) => r.row && !r.stale && r.row.hazard !== undefined && r.row.blocked !== undefined)) {
    const rated = rate(reports.map((r) => components(r.row!, r.layout, source!.runs)));
    reports.forEach((r, i) => (r.parts = rated[i].parts));
  }
  for (const report of reports) report.flags = flagsOf(reports, report.stage, source?.runs ?? 0);
  return reports;
}

export function components(row: Measurement, { hp, speed, seconds }: Layout, runs: number): Components {
  return {
    failure: 1 - clearRate(row.clears, runs),
    pressure: row.time / seconds,
    hp,
    speed,
    hazard: row.hazard ?? 0,
    blocked: row.blocked ?? 0,
  };
}

export const PART_NAMES: Record<Part, string> = {
  failure: 'Failed attempts',
  pressure: 'Clock used',
  hp: 'Brick HP',
  speed: 'Ball speed',
  hazard: 'Hazard',
  blocked: 'Blocked shots',
};
export const PARTS = Object.keys(weights) as Part[];

/** What each thing the simulated players go through costs in clears, as shares of all attempts. */
export function sensitivities(row: Measurement, runs: number, hazard: boolean): { name: string; change: number }[] {
  const at = (condition: string): number => clearRate(row.comparisons?.[condition]?.all.clears ?? 0, runs);
  if (!row.comparisons) return [];
  return [
    { name: 'Reaction time', change: at('focused') - at('instant') },
    { name: 'Lapses in attention', change: at('fresh') - at('focused') },
    { name: 'Tired, after 15 min', change: at('tired') - at('fresh') },
    ...(hazard ? [{ name: 'Hazard', change: at('fresh') - at('noWisps') }] : []),
  ];
}

const OUTCOMES: Record<Attempt['outcome'], string> = { clear: 'Cleared', timeout: 'Time up', lost: 'Out of lives' };
export const outcomeName = (outcome: Attempt['outcome']): string => OUTCOMES[outcome];
