import { BrickKind } from '../../src/gameplay/types';
import { styleBrick } from './BrickGrid';
import type { Layout } from './layouts';

/** Draws a level's bricks into `grid`, in miniature. */
export function diagram(grid: HTMLElement, { cells, level }: Layout): void {
  for (const { row, col, kind } of cells) {
    const brick = document.createElement('span');
    const symbol = level.rows[row][col];
    brick.className = 'layout-brick';
    styleBrick(brick, symbol, row, col);
    brick.style.gridArea = `${row + 1} / ${col + 1}`;
    if (kind !== BrickKind.Glass) brick.textContent = symbol;
    grid.append(brick);
  }
}
