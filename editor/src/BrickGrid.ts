import { GLASS_COLOURS, glassColourByRow, GRID, isSandstone } from '../../src/gameplay/config';
import type { Point } from '../../src/gameplay/arena/playAreas';
import { el } from './dom';

/** What the palette paints, in order: the symbol in a level's rows (content/levels.ts) and its name. */
export const BRUSHES = [
  { symbol: '.', name: 'Eraser' },
  { symbol: '1', name: 'Glass' },
  { symbol: '2', name: 'Ceramic' },
  { symbol: '3', name: 'Armoured' },
  { symbol: 'S', name: 'Steel' },
  { symbol: 'X', name: 'Explosive' },
  { symbol: 'P', name: 'Prism' },
  { symbol: 'G', name: 'Phase' },
] as const;
/** Glass in the rainbow's colours, by row; each GLASS_COLOURS letter is glass in that one colour. */
const RAINBOW = '1';
const ERASER = '.';

const glassOf = (symbol: string) => GLASS_COLOURS.find((c) => c.letter === symbol);
const isGlass = (symbol: string): boolean => symbol === RAINBOW || !!glassOf(symbol);
/** A glass brick's colour as the game shows it, in `row` (BrickView.colorOf). */
const glassColour = (symbol: string, row: number) => glassOf(symbol) ?? GLASS_COLOURS[glassColourByRow(row)];

/** What a cell's brick is called, for screen readers. */
function brickName(symbol: string, row: number, sandstone: boolean): string {
  if (symbol === '2') return sandstone ? 'Sandstone ceramic' : 'Terracotta ceramic';
  if (!isGlass(symbol)) return BRUSHES.find((b) => b.symbol === symbol)?.name ?? '';
  const colour = glassColour(symbol, row).name;
  return symbol === RAINBOW ? `Glass (${colour}, by row)` : `${colour} glass`;
}

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
/** Mixes sRGB `n` toward white (amount > 0) or black (amount < 0). */
function shade(n: number, amount: number): string {
  const to = amount > 0 ? 255 : 0;
  const c = [16, 8, 0].map((s) => Math.round(((n >> s) & 255) + (to - ((n >> s) & 255)) * Math.abs(amount)));
  return hex((c[0] << 16) | (c[1] << 8) | c[2]);
}
/** A glass brick's look in the grid, in colour `n` (as the other kinds' in style.css). */
const glassLook = (n: number) => ({
  brick: `linear-gradient(${shade(n, 0.38)}, ${hex(n)} 55%, ${shade(n, -0.18)})`,
  glow: `${hex(n)}55`,
});

/** Share the paint grid's colours and ceramic variants with the layout thumbnails. */
export function styleBrick(cell: HTMLElement, symbol: string, row: number, col: number): void {
  cell.dataset.symbol = symbol;
  cell.classList.toggle('sandstone', symbol === '2' && isSandstone(col, row));
  const look = isGlass(symbol) ? glassLook(glassColour(symbol, row).hex) : null;
  cell.style.setProperty('--brick', look?.brick ?? '');
  cell.style.setProperty('--glow', look?.glow ?? '');
}

/** Depth of the bricks' outer front edge (see createBrickGeometry): the outline the game camera shows. */
const BRICK_FACE_Z = GRID.depth / 2 - 0.2;

/** What the grid does to the world. */
export interface BrickPainter {
  /** A stroke (or a single cell by keyboard) is about to be painted. */
  stroke(): void;
  /** Paints one cell (counted across each row, then down). */
  paint(index: number, symbol: string): void;
}

/** The level's bricks as a grid of cells over the scene, painted by pointer or keyboard, and the palette. */
export class BrickGrid {
  /** What is painted now. */
  brush: string = RAINBOW;
  /** The row last worked in (Fill row paints it). */
  focusedRow = 0;
  /** What choosing Glass paints: the rainbow, or the colour last chosen. */
  private glassBrush: string = RAINBOW;
  /** What the stroke under way paints (the right button erases); null between strokes. */
  private stroke: string | null = null;
  private readonly cells: HTMLButtonElement[] = [];
  private readonly swatches = new Map<string, HTMLElement>();
  private readonly brushButtons = new Map<string, HTMLButtonElement>();
  private readonly glassButtons = new Map<string, HTMLButtonElement>();

  constructor(private readonly painter: BrickPainter) {
    for (let i = 0; i < GRID.cols * GRID.rows; i++) this.addCell(i);
    el('grid').addEventListener('contextmenu', (event) => event.preventDefault());
    window.addEventListener('pointermove', (event) => {
      if (this.stroke === null) return;
      const target = document.elementFromPoint(event.clientX, event.clientY);
      if (target instanceof HTMLElement && target.classList.contains('cell'))
        this.paint(Number(target.dataset.index), this.stroke);
    });
    for (const event of ['pointerup', 'pointercancel', 'blur'])
      window.addEventListener(event, () => {
        this.stroke = null;
      });
    for (const { symbol, name } of BRUSHES) this.addBrush(symbol, name);
    this.addGlass(RAINBOW, 'Rainbow by row');
    for (const { letter, name } of GLASS_COLOURS) this.addGlass(letter, name);
    this.setBrush(RAINBOW);
  }

  /** Shows a level's bricks. */
  show(rows: readonly string[]): void {
    let count = 0;
    this.cells.forEach((cell, i) => {
      const row = Math.floor(i / GRID.cols);
      const col = i % GRID.cols;
      const symbol = rows[row]?.[col] ?? ERASER;
      styleBrick(cell, symbol, row, col);
      cell.textContent = symbol === ERASER ? '' : symbol;
      const sandstone = cell.classList.contains('sandstone');
      cell.setAttribute('aria-label', `Row ${row + 1}, column ${col + 1}: ${brickName(symbol, row, sandstone)}`);
      if (symbol !== ERASER) count++;
    });
    el('count').textContent = `${count} bricks · ${GRID.cols} × ${GRID.rows}`;
  }

  /**
   * Places each brick cell over the cell as the game camera shows it: every cell is projected on its own at the
   * bricks' front face, so cells sit exactly where the game draws their bricks and nearer (lower) rows come out
   * slightly wider, as in the game. A cell spans its projected mid-height width and its projected height, so
   * neighbouring cells meet without gaps. Each painted cell shows its brick in 2D (see style.css), so the
   * editor's own 3D bricks are hidden (see EditorScene).
   */
  layout(project: (p: Point, z: number) => Point): void {
    const { cols, cellW, cellH, topY } = GRID;
    this.cells.forEach((cell, i) => {
      const x = ((i % cols) - (cols - 1) / 2) * cellW;
      const y = topY - Math.floor(i / cols) * cellH;
      const left = project({ x: x - cellW / 2, y }, BRICK_FACE_Z).x;
      const right = project({ x: x + cellW / 2, y }, BRICK_FACE_Z).x;
      const top = project({ x, y: y + cellH / 2 }, BRICK_FACE_Z).y;
      const bottom = project({ x, y: y - cellH / 2 }, BRICK_FACE_Z).y;
      Object.assign(cell.style, {
        left: `${left}px`,
        top: `${top}px`,
        width: `${right - left}px`,
        height: `${bottom - top}px`,
      });
    });
  }

  private paint(index: number, symbol: string): void {
    this.focusedRow = Math.floor(index / GRID.cols);
    this.painter.paint(index, symbol);
  }

  private addCell(index: number): void {
    const cell = document.createElement('button');
    cell.className = 'cell';
    cell.type = 'button';
    cell.dataset.index = String(index);
    cell.addEventListener('focus', () => {
      this.focusedRow = Math.floor(index / GRID.cols);
    });
    cell.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 && event.button !== 2) return;
      event.preventDefault();
      cell.focus();
      this.painter.stroke();
      this.stroke = event.button === 2 ? ERASER : this.brush;
      this.paint(index, this.stroke);
    });
    // By keyboard only (a pointer's click has a count): the pointer has painted already.
    cell.addEventListener('click', (event) => {
      if (event.detail !== 0) return;
      this.painter.stroke();
      this.paint(index, this.brush);
    });
    cell.addEventListener('keydown', (event) => {
      const delta: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -GRID.cols, ArrowDown: GRID.cols };
      if (event.key in delta) {
        event.preventDefault();
        this.cells[Math.max(0, Math.min(this.cells.length - 1, index + delta[event.key]))].focus();
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        this.painter.stroke();
        this.paint(index, ERASER);
      }
    });
    this.cells.push(cell);
    el('grid').append(cell);
  }

  private addBrush(symbol: string, name: string): void {
    const button = document.createElement('button');
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.dataset.symbol = symbol;
    swatch.textContent = symbol === ERASER ? '×' : symbol;
    button.append(swatch, document.createTextNode(name));
    button.addEventListener('click', () => this.setBrush(symbol === RAINBOW ? this.glassBrush : symbol));
    this.swatches.set(symbol, swatch);
    this.brushButtons.set(symbol, button);
    el('palette').append(button);
  }

  private addGlass(symbol: string, label: string): void {
    const button = document.createElement('button');
    button.className = 'glass-colour';
    button.dataset.symbol = symbol;
    button.title = label;
    button.setAttribute('aria-label', `Glass: ${label}`);
    const colour = glassOf(symbol);
    if (colour) button.style.background = glassLook(colour.hex).brick;
    button.addEventListener('click', () => {
      this.glassBrush = symbol;
      this.setBrush(symbol);
    });
    this.glassButtons.set(symbol, button);
    el('glass-colours').append(button);
  }

  /** Paints with `symbol` from now on, and shows it chosen. */
  private setBrush(symbol: string): void {
    this.brush = symbol;
    const chosen = isGlass(symbol) ? RAINBOW : symbol;
    for (const [own, button] of this.brushButtons) button.setAttribute('aria-pressed', String(own === chosen));
    for (const [own, button] of this.glassButtons) button.setAttribute('aria-pressed', String(own === this.glassBrush));
    // Glass's swatch shows the colour it paints.
    const swatch = this.swatches.get(RAINBOW)!;
    const colour = glassOf(this.glassBrush);
    swatch.style.background = colour ? glassLook(colour.hex).brick : '';
    swatch.textContent = this.glassBrush;
  }
}
