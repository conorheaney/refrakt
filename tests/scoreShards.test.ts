import { describe, expect, it } from 'vitest';
import { shardCuts } from '../src/app/scoreShards';

/** Twice a triangle's area (percent squared). */
const area2 = ([a, b, c]: readonly { x: number; y: number }[]) =>
  Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y));

describe("a lost payout's shards", () => {
  it('cuts the same number the same way every time for the same seed', () => {
    expect(shardCuts(5, 1250)).toEqual(shardCuts(5, 1250));
    expect(shardCuts(5, 1250)).not.toEqual(shardCuts(5, 1251));
  });

  it('cuts four pieces for each column, wider numbers into more columns', () => {
    expect(shardCuts(5, 1)).toHaveLength(Math.ceil(5 * 1.35) * 4);
    expect(shardCuts(6, 1).length).toBeGreaterThan(shardCuts(5, 1).length);
  });

  it('tiles the whole number: the pieces cover its box exactly once', () => {
    for (const seed of [1, 250, 12500]) {
      const total = shardCuts(6, seed).reduce((sum, cut) => sum + area2(cut.corners), 0);
      expect(total / 2).toBeCloseTo(100 * 100, 6);
    }
  });

  it('keeps every corner inside the box, its outer edges straight', () => {
    for (const { corners } of shardCuts(7, 99)) {
      for (const { x, y } of corners) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(100);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(100);
      }
    }
  });

  it('throws the pieces out from the middle, mostly upwards', () => {
    const cuts = shardCuts(6, 7);
    const centre = (c: (typeof cuts)[number]) => (c.corners[0].x + c.corners[1].x + c.corners[2].x) / 3;
    const left = cuts.filter((c) => centre(c) < 25);
    const right = cuts.filter((c) => centre(c) > 75);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean(left.map((c) => c.vx))).toBeLessThan(0);
    expect(mean(right.map((c) => c.vx))).toBeGreaterThan(0);
    expect(mean(cuts.map((c) => c.vy))).toBeLessThan(0);
    for (const c of cuts) expect(c.tumble).toBeGreaterThan(0);
  });
});
