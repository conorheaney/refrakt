import { expect, it } from 'vitest';
import { NAME_LENGTH, parseSaves, playerName, savePoint, type SavedGame } from '../src/app/saves';
import { CLASSIC } from './support/worlds';

const START = { score: 0, lives: 3, combos: 0 };
const SAVE: SavedGame = {
  id: 'a',
  player: 'Ada',
  world: CLASSIC.worlds[1].def.name,
  stage: 2,
  score: 900,
  lives: 2,
  combos: 1,
  drops: {},
  worldStart: START,
  savedAt: 5,
};

it('tidies a typed name', () => {
  expect(playerName('  Ada   L ')).toBe('Ada L');
  expect(playerName(' \t ')).toBe('');
  expect(playerName('x'.repeat(50))).toHaveLength(NAME_LENGTH);
});

it('reads saves back newest first and drops corrupt ones', () => {
  const bad = [
    null,
    7,
    { ...SAVE, player: ' ' },
    { ...SAVE, lives: 0 },
    { ...SAVE, lives: 99 },
    { ...SAVE, score: -1 },
    { ...SAVE, stage: 1.5 },
    { ...SAVE, drops: null },
    { ...SAVE, worldStart: {} },
  ];
  const newer = { ...SAVE, id: 'b', savedAt: 9 };
  expect(parseSaves([...bad, SAVE, newer])).toEqual([newer, SAVE]);
  expect(parseSaves({})).toEqual([]);
});

it('finds its level by world name, and is unplayable once that is gone', () => {
  expect(savePoint(SAVE, CLASSIC)?.level).toBe(CLASSIC.firstLevel(1) + 2);
  expect(savePoint({ ...SAVE, world: 'Nowhere' }, CLASSIC)).toBeNull();
  expect(savePoint({ ...SAVE, stage: 99 }, CLASSIC)).toBeNull();
});
