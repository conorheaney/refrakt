import type { AuthoredWorld } from '../../src/content/authoredWorlds';
import { areaContour, type Point } from '../../src/gameplay/arena/playAreas';
import { BALL, BRICK_HP, GLASS_COLOURS, glassColourByRow, GRID, isSandstone } from '../../src/gameplay/config';
import { BrickKind } from '../../src/gameplay/types';
import type { Condition } from '../../tools/difficulty/player';
import { measure, scoreOn, type Scale } from '../../tools/difficulty/score';
import type { Batch } from '../../tools/difficulty/simulate';
import { components, measurementOf } from './assessment';
import { layouts, type Measurement } from './layouts';

/** Attempts at the layout a remodel settles on, and at each of the many it tries on the way there. */
export const REMODEL_SEEDS = 200;
const SCREEN_SEEDS = 40;
const CANDIDATES = 8;
const ROUNDS = 5;
/** A score this near the target will do: as close as the scores are shown. */
export const NEAR = 0.1;
/** Roughly what a level's score rises by for each HP added. The rounds after the first correct for it. */
const SCORE_PER_HP = 0.2;

type Rows = readonly string[];
type Runs = Batch[number];
/** Attempts for a worker to make at a variation of the level: those from `first` on. */
export interface Job {
  rows: Rows;
  condition: Extract<Condition, 'fresh' | 'noWisps'>;
  first: number;
  rounds: number;
}
/** A variation that has been simulated, and how it scores on the scale of the world's current results. */
export interface Trial {
  rows: Rows;
  seeds: number;
  score: number;
  measurement: Measurement;
}

const HP: Readonly<Record<string, number>> = {
  '.': 0,
  S: 0,
  '2': BRICK_HP[BrickKind.Ceramic],
  '3': BRICK_HP[BrickKind.Armoured],
};
const hpOf = (symbol: string): number => HP[symbol] ?? 1;
export const layoutHP = (rows: Rows): number =>
  Array.from(rows.join('')).reduce((sum, symbol) => sum + hpOf(symbol), 0);
const isGlass = (symbol: string): boolean => !'.23SXPG'.includes(symbol);
const padded = (rows: Rows): string[] =>
  Array.from({ length: GRID.rows }, (_, i) => (rows[i] ?? '').padEnd(GRID.cols, '.'));

/** The most bricks of one kind, and of one colour of it, that a level has (tests/campaign.test.ts holds the shipped ones to it). */
export const PER_COLOUR = 10;

/** A brick's kind and the colour it shows. */
function look(symbol: string, index: number): string {
  const row = Math.floor(index / GRID.cols);
  if (symbol === '1') return GLASS_COLOURS[glassColourByRow(row)].letter;
  return symbol === '2' ? `2${Number(isSandstone(index % GRID.cols, row))}` : symbol;
}
function looks(cells: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  cells.forEach((symbol, i) => {
    if (symbol !== '.') counts.set(look(symbol, i), (counts.get(look(symbol, i)) ?? 0) + 1);
  });
  return counts;
}
/** Recolours glass there is too much of in one colour, `spots` at a time. Colour makes no difference to play. */
function evenColours(cells: string[], spots: readonly (readonly number[])[]): void {
  for (let n = 0; n < cells.length; n++) {
    const counts = looks(cells);
    const of = (letter: string) => counts.get(letter) ?? 0;
    const over = GLASS_COLOURS.find(({ letter }) => of(letter) > PER_COLOUR)?.letter;
    const spot = spots.find(([i]) => over && isGlass(cells[i]) && look(cells[i], i) === over);
    if (!spot) return;
    // A colour the level has already, if one has room.
    const used = GLASS_COLOURS.filter(({ letter }) => of(letter) > 0 && of(letter) + spot.length <= PER_COLOUR);
    const from = used.length ? used : GLASS_COLOURS;
    const { letter } = from.reduce((a, b) => (of(b.letter) < of(a.letter) ? b : a));
    for (const i of spot) cells[i] = letter;
  }
}

/**
 * A target for a level that keeps the run climbing evenly: on the line from the hardest level before it to the first
 * one after it that is harder still.
 */
export function defaultTarget(scores: readonly number[], stage: number): number {
  if (stage === 0) return scores[0];
  const before = Math.max(...scores.slice(0, stage));
  const next = scores.findIndex((score, i) => i > stage && score > before);
  if (next < 0) return Math.max(before, scores[stage]);
  return +(before + (scores[next] - before) / (next - stage + 1)).toFixed(1);
}

/** Whether a ball can pass all round a brick in this cell without leaving the ball area. */
function clearOfWalls(index: number, contour: readonly Point[]): boolean {
  const x = ((index % GRID.cols) - (GRID.cols - 1) / 2) * GRID.cellW;
  const y = GRID.topY - Math.floor(index / GRID.cols) * GRID.cellH;
  return [-1, 1].every((a) =>
    [-1, 1].every((b) => {
      const px = x + a * (GRID.halfW + BALL.radius);
      const py = y + b * (GRID.halfH + BALL.radius);
      let inside = false;
      contour.forEach((p, i) => {
        const q = contour[(i || contour.length) - 1];
        if (p.y > py !== q.y > py && px < ((q.x - p.x) * (py - p.y)) / (q.y - p.y) + p.x) inside = !inside;
      });
      return inside;
    }),
  );
}

/**
 * Makes variations of one level. They keep its character: the kinds of brick it has, its explosives, prisms and steel
 * (moved at most), its lowest row, and its symmetry if it is symmetrical.
 */
export function varier(file: AuthoredWorld, stage: number, random: () => number) {
  const original = padded(file.levels[stage].rows);
  const kindAt = (symbol: string) => (isGlass(symbol) ? '1' : symbol);
  const mirrored = original.every((row) => {
    const kinds = Array.from(row, kindAt);
    return kinds.join('') === [...kinds].reverse().join('');
  });
  const ball = file.playAreas?.ball;
  const contour = ball && areaContour(ball);
  const room = Array.from({ length: GRID.cols * GRID.rows }, (_, i) => !contour || clearOfWalls(i, contour));
  /** The cells that change together: a cell and its mirror image, or one alone. */
  const spots: number[][] = [];
  for (let row = 0; row < GRID.rows; row++)
    for (let col = 0; col < (mirrored ? Math.ceil(GRID.cols / 2) : GRID.cols); col++) {
      const other = GRID.cols - 1 - col;
      spots.push((mirrored && other !== col ? [col, other] : [col]).map((c) => row * GRID.cols + c));
    }
  const kinds = new Set(original.join(''));
  const hard = ['2', '3', 'G'].filter((symbol) => kinds.has(symbol));
  const lowest = (cells: readonly string[]) =>
    Math.floor(cells.reduce((last, symbol, i) => (symbol === '.' ? last : i), -1) / GRID.cols);
  const bottom = lowest(Array.from(original.join('')));
  const most = looks(Array.from(original.join('')));
  const pick = <T>(from: readonly T[]): T | undefined => from[Math.floor(random() * from.length)];

  /** `rows` with about `hp` more durability (or less), and `moves` changes of place that leave it as it is. */
  return function vary(rows: Rows, hp: number, moves: number): string[] {
    const cells = Array.from(padded(rows).join(''));
    const beside = (index: number) => {
      const col = index % GRID.cols;
      return [index - GRID.cols, index + GRID.cols, col > 0 ? index - 1 : -1, col < GRID.cols - 1 ? index + 1 : -1]
        .map((i) => cells[i] ?? '.')
        .filter((symbol) => symbol !== '.');
    };
    const put = (spot: readonly number[], symbols: readonly string[]) =>
      spot.forEach((index, i) => (cells[index] = symbols[i] ?? symbols[0]));
    const at = (spot: readonly number[]) => spot.map((index) => cells[index]);
    /** Glass in the colour of its neighbours, so what is added looks as if it belongs. */
    const glassAt = (spot: readonly number[]) => {
      const row = Math.floor(spot[0] / GRID.cols) * GRID.cols;
      return pick(beside(spot[0]).filter(isGlass)) ?? pick(cells.slice(row, row + GRID.cols).filter(isGlass)) ?? '1';
    };
    const withSymbol = (test: (symbol: string) => boolean) => spots.filter((spot) => test(cells[spot[0]]));
    const empty = () =>
      spots.filter(
        (spot) => cells[spot[0]] === '.' && spot.every((index) => room[index]) && beside(spot[0]).length > 0,
      );
    /** One change towards `left` HP; what is then left. */
    const step = (left: number): number => {
      const fits = (spot: readonly number[]) => spot.length <= Math.abs(left);
      const options: [number[][], (spot: number[]) => string][] =
        left > 0
          ? [
              [empty(), glassAt],
              [hard.includes('2') ? withSymbol(isGlass) : [], () => '2'],
              [hard.includes('3') ? withSymbol((s) => s === '2') : [], () => '3'],
            ]
          : [
              [withSymbol(isGlass), () => '.'],
              [withSymbol((s) => s === '2'), glassAt],
              [withSymbol((s) => s === '3'), () => '2'],
            ];
      const usable = options.map(([from, to]) => [from.filter(fits), to] as const).filter(([from]) => from.length > 0);
      const option = pick(usable);
      if (!option) return 0;
      const spot = pick(option[0])!;
      put(spot, [option[1](spot)]);
      return left - Math.sign(left) * spot.length;
    };
    for (let left = Math.round(hp); left !== 0;) left = step(left);
    for (let n = 0; n < moves; n++) {
      const from = pick(withSymbol((symbol) => symbol !== '.'));
      if (!from) break;
      const to = pick([...withSymbol((symbol) => symbol !== '.'), ...empty()].filter((s) => s.length === from.length));
      if (!to) continue;
      const moved = at(from);
      // Glass for glass would only shuffle the colours.
      if (at(to).every((symbol, i) => symbol === moved[i] || (isGlass(symbol) && isGlass(moved[i])))) continue;
      put(from, at(to));
      put(to, moved);
    }
    evenColours(cells, spots);
    const kept = hard.every((symbol) => cells.includes(symbol));
    const many = Array.from(looks(cells)).some(([key, n]) => n > Math.max(PER_COLOUR, most.get(key) ?? 0));
    if (!kept || many || lowest(cells) !== bottom) return padded(rows);
    return Array.from({ length: GRID.rows }, (_, i) => cells.slice(i * GRID.cols, (i + 1) * GRID.cols).join(''));
  };
}

/** The world with other bricks in one of its levels. */
export function withRows(file: AuthoredWorld, stage: number, rows: Rows): AuthoredWorld {
  return { ...file, levels: file.levels.map((level, i) => (i === stage ? { ...level, rows: [...rows] } : level)) };
}

/**
 * The HP a remodelled level may have: from the level before's to the level after's, so HP never drops from one level to
 * the next. A level already outside that may keep what it has. Never past the world's toughest level, which the scale
 * is set by. Levels without bricks don't count.
 */
export function hpRange(hps: readonly number[], stage: number): { min: number; max: number } {
  const own = hps[stage];
  const before = hps[stage - 1] || 1;
  const after = hps[stage + 1] || Math.max(...hps);
  return { min: Math.min(own, before), max: Math.max(own, after) };
}

export interface RemodelOptions {
  file: AuthoredWorld;
  stage: number;
  target: number;
  /** The scale of the world's current results, and the level's score on it. */
  scale: Scale;
  score: number;
  /** The HP it may have (hpRange). */
  hp: { min: number; max: number };
  simulate: (job: Job) => Promise<Runs>;
  progress: (attempts: number, best: Trial | undefined) => void;
  random?: () => number;
}

/**
 * Looks for a variation of a level that scores `target`. Each round tries several on a few attempts, makes the full
 * number at the two nearest, and goes on from the best so far. Returns the nearest fully simulated one.
 */
export async function remodel(options: RemodelOptions): Promise<Trial | undefined> {
  const { file, stage, target, scale, hp, simulate, progress, random = Math.random } = options;
  const vary = varier(file, stage, random);
  const conditions: Job['condition'][] = file.hazard ? ['fresh', 'noWisps'] : ['fresh'];
  const original = padded(file.levels[stage].rows);
  const tried = new Set([original.join('')]);
  const runs = new Map<Rows, Record<Job['condition'], Runs>>();
  let attempts = 0;
  let best: Trial | undefined;
  const miss = (trial: { score: number }) => Math.abs(trial.score - target);

  /** Brings a variation's attempts up to `seeds`, then scores it on all of them. */
  async function trial(rows: Rows, seeds: number): Promise<Trial> {
    const batch = runs.get(rows) ?? { fresh: [], noWisps: [] };
    runs.set(rows, batch);
    await Promise.all(
      conditions.map(async (condition) => {
        const jobs: Promise<Runs>[] = [];
        for (let first = batch[condition].length; first < seeds; first += SCREEN_SEEDS) {
          const rounds = Math.min(SCREEN_SEEDS, seeds - first);
          const job = simulate({ rows, condition, first, rounds }).then((made) => {
            progress((attempts += made.length), best);
            return made;
          });
          jobs.push(job);
        }
        batch[condition] = [...batch[condition], ...(await Promise.all(jobs)).flat()];
      }),
    );
    const world = withRows(file, stage, rows);
    const noWisps = file.hazard ? batch.noWisps : batch.fresh;
    const experiment = { file: world, rounds: seeds, batches: { fresh: [batch.fresh], noWisps: [noWisps] } };
    const measurement = measurementOf(measure(experiment, [stage])[0]);
    const score = scoreOn(scale, components(measurement, layouts(world)[stage], seeds));
    return { rows, seeds, score, measurement: { ...measurement, score: +score.toFixed(1) } };
  }

  let parents: { rows: Rows; score: number }[] = [{ rows: original, score: options.score }];
  for (let round = 0; round < ROUNDS; round++) {
    const candidates: Rows[] = [];
    for (let tries = 0; candidates.length < CANDIDATES && tries < CANDIDATES * 40; tries++) {
      const parent = parents[tries % parents.length];
      const has = layoutHP(parent.rows);
      const wanted = has + ((target - parent.score) / SCORE_PER_HP) * (0.25 + 1.5 * random());
      const change = Math.round(Math.max(hp.min, Math.min(hp.max, wanted))) - has;
      const rows = vary(parent.rows, change, Math.floor(random() * 3) + (change ? 0 : 1));
      const total = layoutHP(rows);
      if (tried.has(rows.join('')) || total < hp.min || total > hp.max) continue;
      tried.add(rows.join(''));
      candidates.push(rows);
    }
    if (!candidates.length) break;
    const screened = await Promise.all(candidates.map((rows) => trial(rows, SCREEN_SEEDS)));
    screened.sort((a, b) => miss(a) - miss(b));
    const full = await Promise.all(screened.slice(0, 2).map(({ rows }) => trial(rows, REMODEL_SEEDS)));
    for (const each of full) if (!best || miss(each) < miss(best)) best = each;
    progress(attempts, best);
    if (miss(best!) <= NEAR / 2 || (round > 0 && miss(best!) <= NEAR)) break;
    parents = [best!, ...full.filter((each) => each !== best)];
  }
  return best;
}
