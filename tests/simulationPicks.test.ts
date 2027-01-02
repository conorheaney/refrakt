import { expect, it } from 'vitest';
import forest from '../public/worlds/verdant-hollow.json';
import space from '../public/worlds/outer-space.json';
import { levelFingerprint, simulatedFingerprint } from '../editor/src/layouts';
import { authoredEntry, validateWorld } from '../src/content/authoredWorlds';
import { Campaign } from '../src/content/campaign';
import { PICK_NAMES, picksOf, simulatedPicks, type LevelDef } from '../src/content/levels';
import { PICKABLE_KINDS } from '../src/gameplay/powerups/powerUps';
import { PowerUpKind } from '../src/gameplay/types';
import { World } from '../src/gameplay/World';
import { STANDARD } from '../tools/difficulty/player';
import { trial } from '../tools/difficulty/simulate';

it('can name every power-up the player can pick', () => {
  expect(Object.values(PICK_NAMES).sort((a, b) => a - b)).toEqual([...PICKABLE_KINDS].sort((a, b) => a - b));
});

it.each([forest, space])(
  'locks in the picks for each $world.name level, and the simulated player makes them',
  (file) => {
    const { levels } = validateWorld(file);
    const world = new World(new Campaign([authoredEntry(validateWorld(file))]));
    levels.forEach((level, stage) => {
      expect(level.simulationPicks, level.name).toHaveLength(picksOf(level, stage));
    });
    trial(world, 0, 'fresh', STANDARD, 0);
    expect(world.loadout).toEqual([PowerUpKind.Magnet]);
  },
);

it('fills in for a level with more picks than it names, and keeps to fewer', () => {
  const level: LevelDef = { name: 'A', rows: [], simulationPicks: ['fireball'] };
  expect(simulatedPicks(level, 0)).toEqual([PowerUpKind.Fire]);
  expect(simulatedPicks({ ...level, powerUpDrops: 3 }, 0)).toEqual([
    PowerUpKind.Fire,
    PowerUpKind.Shield,
    PowerUpKind.Magnet,
  ]);
  expect(simulatedPicks({ ...level, powerUpDrops: 0 }, 0)).toEqual([]);
});

it('outdates a simulation only where the picks differ from the usual, and never your own attempts', () => {
  const plain: LevelDef = { name: 'A', rows: ['1............'] };
  const same: LevelDef = { ...plain, simulationPicks: ['barrier'] };
  const other: LevelDef = { ...plain, simulationPicks: ['magnet'] };
  expect(simulatedFingerprint(same, 0)).toBe(simulatedFingerprint(plain, 0));
  expect(simulatedFingerprint(other, 0)).not.toBe(simulatedFingerprint(plain, 0));
  expect(levelFingerprint(other, 60, 0)).toBe(levelFingerprint(plain, 60, 0));
});
