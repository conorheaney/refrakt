import { LEGACY_STAGES, STAGES_PER_WORLD } from './worlds';
import { BrickKind, PowerUpKind } from '../gameplay/types';
import { GLASS_COLOURS, GRID } from '../gameplay/config';

export interface LevelDef {
  readonly name: string;
  /** Seconds to clear it in, whole (isTimeLimit). Absent: the default for its place in the world (defaultTimeLimit). */
  readonly timeLimit?: number;
  /** How many power-ups the player picks; each drops once, spaced through the level. Absent: the default for its place (defaultPicks). */
  readonly powerUpDrops?: number;
  /** What the editor's simulated player picks for it (simulatedPicks). Makes no difference to the game. */
  readonly simulationPicks?: readonly PickName[];
  /** Whether the level drops an Extra Life, or a Slow, of its own (LEVEL_DROPS). Absent: the default for its place. */
  readonly extraLife?: boolean;
  readonly slow?: boolean;
  /**
   * One string per brick row, top first, exactly GRID.cols characters:
   * `.` empty, `1` glass (coloured by row), `r` `o` `y` `g` `b` `i` `v` glass in that colour of the rainbow
   * (GLASS_COLOURS), `2` ceramic, `3` armoured, `S` steel, `X` explosive, `P` prism, `G` phase.
   */
  readonly rows: readonly string[];
}

/** The shortest and longest time goals a level may have, in seconds (the longest shows as 59:59). */
export const TIME_LIMITS = { min: 5, max: 3599 } as const;

export function isTimeLimit(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= TIME_LIMITS.min && (value as number) <= TIME_LIMITS.max;
}

/** Five-stage bands. Existing ten-level worlds retain their original two-minute second half. */
export function defaultTimeLimit(stage: number, count = STAGES_PER_WORLD): number {
  if (stage < 5) return 60;
  return count === LEGACY_STAGES || stage >= 10 ? 120 : 90;
}

/** The seconds a level must be cleared in; `stage` is its zero-based position in its world. */
export function timeLimitOf(level: LevelDef, stage: number, count = STAGES_PER_WORLD): number {
  return level.timeLimit ?? defaultTimeLimit(stage, count);
}

/** One pick on levels 1-5, two on 6-10 and three from 11. */
export function defaultPicks(stage: number): number {
  if (stage < 5) return 1;
  return stage < 10 ? 2 : 3;
}

/** The power-ups the player can pick, as world files name them. */
export const PICK_NAMES = {
  barrier: PowerUpKind.Shield,
  magnet: PowerUpKind.Magnet,
  multiball: PowerUpKind.Multi,
  fireball: PowerUpKind.Fire,
  bonusTime: PowerUpKind.Time,
} as const satisfies Record<string, PowerUpKind>;
export type PickName = keyof typeof PICK_NAMES;

export function isPickList(value: unknown): value is PickName[] {
  return (
    Array.isArray(value) &&
    value.every((name) => typeof name === 'string' && Object.hasOwn(PICK_NAMES, name)) &&
    new Set(value).size === value.length
  );
}

/**
 * What the simulated player picks for a level: its own simulationPicks, then the rest in PICK_NAMES' order, as many as
 * the level allows. Every attempt at it has the same.
 */
export function simulatedPicks(level: LevelDef, stage: number): PowerUpKind[] {
  const names = new Set([...(level.simulationPicks ?? []), ...(Object.keys(PICK_NAMES) as PickName[])]);
  return Array.from(names, (name) => PICK_NAMES[name]).slice(0, picksOf(level, stage));
}

/** How many power-ups the player picks for a level; `stage` is its zero-based position in its world. */
export function picksOf(level: LevelDef, stage: number): number {
  return level.powerUpDrops ?? defaultPicks(stage);
}

/**
 * The power-ups the player can't pick, which levels drop themselves: one floats down from the top of the arena partway
 * through, besides the pickups from bricks. `levels`: those that do in every world (1-based), unless the level says
 * otherwise. The middle of each five-level band has a Slow, and the end of the first two an Extra Life.
 */
export const LEVEL_DROPS = {
  extraLife: { kind: PowerUpKind.Life, levels: [5, 10] },
  slow: { kind: PowerUpKind.Slow, levels: [3, 8, 13] },
} as const satisfies Record<string, { kind: PowerUpKind; levels: readonly number[] }>;
export type LevelDrop = keyof typeof LEVEL_DROPS;
export const LEVEL_DROP_NAMES = Object.keys(LEVEL_DROPS) as readonly LevelDrop[];

export function defaultLevelDrop(drop: LevelDrop, stage: number): boolean {
  return (LEVEL_DROPS[drop].levels as readonly number[]).includes(stage + 1);
}

/** What a level drops of its own; `stage` is its zero-based position in its world. */
export function levelDropsOf(level: LevelDef, stage: number): LevelDrop[] {
  return LEVEL_DROP_NAMES.filter((drop) => level[drop] ?? defaultLevelDrop(drop, stage));
}

/** The seconds another life adds once a level's time has run out: more in each five-stage band. */
export function extraTimeOf(stage: number): number {
  if (stage < 5) return 10;
  return stage < 10 ? 20 : 30;
}

export interface LevelCell {
  readonly col: number;
  readonly row: number;
  readonly kind: BrickKind;
  /** A glass brick's colour (index into GLASS_COLOURS); absent: by its row. */
  readonly color?: number;
}

const SYMBOLS: Readonly<Record<string, BrickKind>> = {
  '1': BrickKind.Glass,
  '2': BrickKind.Ceramic,
  '3': BrickKind.Armoured,
  S: BrickKind.Steel,
  X: BrickKind.Explosive,
  P: BrickKind.Prism,
  G: BrickKind.Phase,
};

export function parseLevel(def: LevelDef, index: number): readonly LevelCell[] {
  if (def.rows.length > GRID.rows) {
    throw new Error(`Level ${index + 1} "${def.name}" has ${def.rows.length} rows (max ${GRID.rows})`);
  }
  const cells: LevelCell[] = [];
  def.rows.forEach((line, row) => {
    if (line.length !== GRID.cols) {
      throw new Error(
        `Level ${index + 1} "${def.name}" row ${row} must be ${GRID.cols} characters, got ${line.length}`,
      );
    }
    for (let col = 0; col < line.length; col++) {
      const ch = line[col];
      if (ch === '.') continue;
      const color = GLASS_COLOURS.findIndex((c) => c.letter === ch);
      if (color >= 0) {
        cells.push({ col, row, kind: BrickKind.Glass, color });
        continue;
      }
      const kind = SYMBOLS[ch];
      if (kind === undefined) {
        throw new Error(`Level ${index + 1} "${def.name}" has unknown symbol "${ch}" at row ${row}, col ${col}`);
      }
      cells.push({ col, row, kind });
    }
  });
  return cells;
}
