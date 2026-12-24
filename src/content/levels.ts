import { BrickKind } from '../gameplay/types';
import { GLASS_COLOURS, GRID } from '../gameplay/config';

export interface LevelDef {
  readonly name: string;
  /** Seconds to clear it in, whole (isTimeLimit). Absent: the default for its place in the world (defaultTimeLimit). */
  readonly timeLimit?: number;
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

/** The time goal of a level that sets none, by its place in its world (`stage`, 0-9): 1:00 for the first five, then 2:00. */
export function defaultTimeLimit(stage: number): number {
  return stage < 5 ? 60 : 120;
}

/** The seconds a level must be cleared in; `stage` is its place in its world (0-9). */
export function timeLimitOf(level: LevelDef, stage: number): number {
  return level.timeLimit ?? defaultTimeLimit(stage);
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
