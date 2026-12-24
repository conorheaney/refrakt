import { expect, it } from 'vitest';
import { Swell } from '../src/gameplay/ambience/Swell';

const after = (swell: Swell, seconds: number): number => {
  for (let t = 0; t < seconds * 60; t++) swell.update(1 / 60);
  return swell.level;
};

it('rises, holds until it is released, and dies away', () => {
  const swell = new Swell(1, 2);
  expect(after(swell, 1)).toBe(0);
  swell.start();
  expect(after(swell, 0.5)).toBeCloseTo(0.5);
  expect(after(swell, 100)).toBe(1);
  expect(swell.sustained).toBe(true);
  swell.release();
  expect(after(swell, 1)).toBeCloseTo(0.5);
  expect([swell.active, swell.sustained]).toEqual([true, false]);
  // Released again, it keeps dying away.
  swell.release();
  expect(after(swell, 1.1)).toBe(0);
  expect(swell.active).toBe(false);
});

it('released as it starts (an action over in a moment), still reaches its height', () => {
  const swell = new Swell(1, 2);
  swell.start();
  swell.release();
  expect(after(swell, 1)).toBeCloseTo(1);
  expect(after(swell, 2.1)).toBe(0);
});

it('does nothing when released in the calm, and stops at once when cleared', () => {
  const swell = new Swell(1, 2);
  swell.release();
  expect(after(swell, 1)).toBe(0);
  swell.start();
  after(swell, 2);
  swell.clear();
  expect([swell.level, swell.active]).toEqual([0, false]);
});
