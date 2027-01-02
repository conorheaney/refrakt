import type { Play } from '../../tools/difficulty/play';
import type { AuthoredWorld } from '../../src/content/authoredWorlds';
import {
  levelDropsOf,
  parseLevel,
  picksOf,
  simulatedPicks,
  timeLimitOf,
  type LevelDef,
} from '../../src/content/levels';
import { DEFAULT_TIER, speedSteps } from '../../src/content/worlds';
import { BALL, BRICK_HP, DROP } from '../../src/gameplay/config';
import { BrickKind } from '../../src/gameplay/types';
import playtests from './playtests.json';

interface Sample {
  clears: number;
  time: number;
  failedSeeds?: number[];
}

/** A simulated level's results. Older ones lack some of it. */
export interface Measurement extends Sample {
  score: number;
  blocked?: number;
  hazard?: number;
  /** How the attempts ended (tools/difficulty/score.ts). */
  outcomes?: { clock: number; lives: number; left: number; losses: number; times: number[] };
  /** How the attempts were played, on average (tools/difficulty/play.ts). */
  play?: { all: Play };
}
interface Archive {
  world: string;
  settings: string;
  runs: number;
  levels: (Measurement & { layout: string })[];
}
const archives: Archive[] = playtests;

/** The shipped report on this world, whether or not the world has changed since. */
export function archived(file: AuthoredWorld): Archive | undefined {
  return archives.find((report) => report.world === file.key);
}

// The archived simulations in reviews/*-playtest.html belong to specific gameplay settings.
// Match by content so changing a name or undoing an edit keeps the appropriate results.
function fingerprint(values: unknown[]): string {
  let hash = 2166136261;
  for (const char of JSON.stringify(values)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(16);
}

export function worldFingerprint(data: AuthoredWorld) {
  const { world, levels, playAreas, hazard, hazards, hazardCues, ambience } = data;
  return fingerprint([world.tier ?? DEFAULT_TIER, levels.length, playAreas, hazard, hazards, hazardCues, ambience]);
}

/** `stage`: its zero-based place in its world. (With no drops of its own, as it was before levels had any.) */
export function levelFingerprint(level: LevelDef, seconds: number, stage: number) {
  return fingerprint([
    seconds,
    picksOf(level, stage),
    level.rows,
    ...levelDropsOf(level, stage).flatMap((drop) => [drop, DROP.levelSpeed]),
  ]);
}

/** What a simulation of a level stands for. `picks`: its player picks as many power-ups as the level allows, each dropping once. */
export function simulatedFingerprint(level: LevelDef, stage: number) {
  const picks = (of: LevelDef) =>
    simulatedPicks(of, stage)
      .sort((a, b) => a - b)
      .join('');
  const own = picks(level);
  const usual = picks({ ...level, simulationPicks: undefined });
  return `${levelFingerprint(level, level.timeLimit ?? 0, stage)}-picks${own === usual ? '' : own}`;
}

export function layouts(data: AuthoredWorld) {
  const { world, levels } = data;
  const settings = worldFingerprint(data);
  const review = archives.find((test) => test.settings === settings);
  const seen = new Set<BrickKind>();
  return levels.map((level, index) => {
    const cells = parseLevel(level, index);
    const counts = new Map<BrickKind, number>();
    const introduced: string[] = [];
    let hp = 0;
    for (const { kind } of cells) {
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
      if (kind !== BrickKind.Steel) hp += BRICK_HP[kind];
      if (!seen.has(kind)) introduced.push(BrickKind[kind]);
      seen.add(kind);
    }
    const seconds = timeLimitOf(level, index, levels.length);
    const speed = BALL.baseSpeed + speedSteps(index, world.tier) * BALL.speedPerLevel;
    const drops = picksOf(level, index);
    const result = review?.levels[index];
    const layout = levelFingerprint(level, seconds, index);
    return {
      stage: index,
      level,
      cells,
      counts,
      introduced,
      hp,
      seconds,
      speed,
      drops,
      levelDrops: levelDropsOf(level, index),
      result: review && result?.layout === layout ? { ...result, runs: review.runs } : undefined,
    };
  });
}
export type Layout = ReturnType<typeof layouts>[number];
