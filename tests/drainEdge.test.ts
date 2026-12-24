import { describe, expect, it } from 'vitest';
import { drainAfterInsert, drainAfterRemove } from '../editor/src/drainEdge';

/** A box, from its top left round to its bottom left: edge 2 is its floor. */
const BOX = [
  { x: 0, y: 10 },
  { x: 10, y: 10 },
  { x: 10, y: 0 },
  { x: 0, y: 0 },
];
const withPoint = (index: number, x: number, y: number) => [...BOX.slice(0, index), { x, y }, ...BOX.slice(index)];

describe("the drain's edge as points come and go", () => {
  it('stays on the floor when a point is added to another edge', () => {
    expect(drainAfterInsert(withPoint(1, 5, 10), 2, 1)).toBe(3);
    expect(drainAfterInsert(withPoint(4, 0, 5), 2, 4)).toBe(2);
  });

  it('keeps to the longer piece when the floor itself is split', () => {
    expect(drainAfterInsert(withPoint(3, 3, 0), 2, 3)).toBe(2);
    expect(drainAfterInsert(withPoint(3, 8, 0), 2, 3)).toBe(3);
  });

  it('follows the floor down when an earlier point is removed, and not a later one', () => {
    expect(drainAfterRemove(3, 2, 1)).toBe(1);
    expect(drainAfterRemove(3, 1, 3)).toBe(1);
  });

  it('is the closing edge once the first point is gone from the first or last edge', () => {
    expect(drainAfterRemove(3, 0, 0)).toBe(2);
    expect(drainAfterRemove(3, 3, 0)).toBe(2);
    expect(drainAfterRemove(3, 2, 0)).toBe(1);
  });
});
