import { expect, it } from 'vitest';
import { parseLevel } from '../src/content/levels';
import { GLASS_COLOURS, glassColourByRow, GRID } from '../src/gameplay/config';
import { BrickKind } from '../src/gameplay/types';
import { World } from '../src/gameplay/World';
import { SHIPPED_CAMPAIGN } from './support/worlds';

const row = (s: string) => s.padEnd(GRID.cols, '.');

it('has the seven colours of the rainbow, in order, each with its own letter', () => {
  expect(GLASS_COLOURS.map((c) => c.name)).toEqual(['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Indigo', 'Violet']);
  expect(GLASS_COLOURS.map((c) => c.letter).join('')).toBe('roygbiv');
});

it('reads a glass brick in one colour from its letter, and one saved as 1 without a colour', () => {
  const cells = parseLevel({ name: 'Rainbow', rows: [row('roygbiv1')] }, 0);
  expect(cells.map((c) => c.kind)).toEqual(Array(8).fill(BrickKind.Glass));
  expect(cells.map((c) => c.color)).toEqual([0, 1, 2, 3, 4, 5, 6, undefined]);
  // Letters that are not colours are still refused.
  expect(() => parseLevel({ name: 'Bad', rows: [row('q')] }, 0)).toThrow('unknown symbol "q"');
});

it('colours glass saved without a colour by row: the rainbow, top first', () => {
  expect([0, 1, 6, 7, 8].map(glassColourByRow)).toEqual([0, 1, 6, 0, 1]);
});

it('gives each brick its colour when a level loads', () => {
  const world = new World(SHIPPED_CAMPAIGN);
  world.newGame(1);
  const field = world.bricks;
  const cells = parseLevel({ name: 'Mixed', rows: [row('g1'), row('1v')] }, 0);
  // Through the brick field, as a level loads.
  world.brickField.load(cells, 0);
  const at = (col: number, r: number) => field[r * GRID.cols + col];
  expect(at(0, 0).color).toBe(3);
  expect(at(1, 0).color).toBe(-1);
  expect(at(1, 1).color).toBe(6);
});
