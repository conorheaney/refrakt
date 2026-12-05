import { BrickKind } from '../gameplay/types';
import { GLASS_COLOURS, GRID } from '../gameplay/config';

export interface LevelDef {
  readonly name: string;
  /**
   * One string per brick row, top first, exactly GRID.cols characters:
   * `.` empty, `1` glass (coloured by row), `r` `o` `y` `g` `b` `i` `v` glass in that colour of the rainbow
   * (GLASS_COLOURS), `2` ceramic, `3` armoured, `S` steel, `X` explosive, `P` prism, `G` phase.
   */
  readonly rows: readonly string[];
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
