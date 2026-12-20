/**
 * A player's records: the best score of a run through each world, and the best clear time of each level. Kept by
 * world name, so a world scores against itself wherever it sits in the world list.
 */
export interface Records {
  /** Best run score, by world name. */
  readonly scores: Readonly<Record<string, number>>;
  /** Best clear time in game seconds, by levelKey. */
  readonly times: Readonly<Record<string, number>>;
}

export function emptyRecords(): Records {
  return { scores: {}, times: {} };
}

/** The key of a level's clear time: "Verdant Hollow #3" (`number` counts from 1). */
export function levelKey(world: string, number: number): string {
  return `${world} #${number}`;
}

/** The world's best score (0 before its first run). */
export function bestScore(records: Records, world: string): number {
  return records.scores[world] ?? 0;
}

/** The level's best clear time, or null before it is first cleared. */
export function bestTime(records: Records, key: string): number | null {
  return records.times[key] ?? null;
}

/** `records` with `score` as the world's best if it beats it; the same object if not. */
export function withScore(records: Records, world: string, score: number): Records {
  if (score <= bestScore(records, world)) return records;
  return { ...records, scores: { ...records.scores, [world]: Math.floor(score) } };
}

/** Clear times are kept, shown and compared to a tenth of a second. */
export function roundTime(seconds: number): number {
  return Math.round(seconds * 10) / 10;
}

/**
 * `records` with `seconds` as the level's best time if it beats it, as shown (to a tenth); the same object if not.
 * A clear that only ties the shown best is not a new best.
 */
export function withTime(records: Records, key: string, seconds: number): Records {
  const best = bestTime(records, key);
  const time = roundTime(seconds);
  if (best !== null && time >= best) return records;
  return { ...records, times: { ...records.times, [key]: time } };
}
