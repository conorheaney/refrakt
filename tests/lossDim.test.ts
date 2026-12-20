import { describe, expect, it } from 'vitest';
import { lossDim } from '../src/gameplay/balls/LossFx';
import { LIFE_LOST } from '../src/gameplay/moments';

const { dimIn, relight } = LIFE_LOST;
const long = 10; // seconds to the serve: far enough off not to relight yet

describe('the screen going dark as a life is lost', () => {
  it('starts at full light and is fully dark once it has dimmed', () => {
    expect(lossDim(0, long)).toBe(0);
    expect(lossDim(dimIn, long)).toBe(1);
    expect(lossDim(dimIn * 3, long)).toBe(1);
  });

  it('darkens smoothly, easing in and out', () => {
    let last = 0;
    for (let age = 0.01; age <= dimIn; age += 0.01) {
      const dim = lossDim(age, long);
      expect(dim).toBeGreaterThanOrEqual(last);
      last = dim;
    }
    expect(lossDim(dimIn / 2, long)).toBeCloseTo(0.5);
    // Slow at both ends: the first and last tenth move far less than the middle one.
    const step = (a: number) => lossDim(a + dimIn / 10, long) - lossDim(a, long);
    expect(step(0)).toBeLessThan(step(0.45 * dimIn) / 2);
    expect(step(0.9 * dimIn)).toBeLessThan(step(0.45 * dimIn) / 2);
  });

  it('relights over the last moments before the serve, and is back to full as it serves', () => {
    expect(lossDim(5, relight)).toBe(1);
    expect(lossDim(5, relight / 2)).toBeCloseTo(0.5);
    expect(lossDim(5, 0)).toBe(0);
    expect(lossDim(5, -0.1)).toBe(0);
  });

  it('never goes further than full dark when a short serve cuts the dimming short', () => {
    for (const age of [0.05, 0.2, 0.4]) {
      for (const remaining of [0.05, 0.2, 1]) {
        const dim = lossDim(age, remaining);
        expect(dim).toBeGreaterThanOrEqual(0);
        expect(dim).toBeLessThanOrEqual(Math.min(lossDim(age, long), lossDim(long, remaining)));
      }
    }
  });

  it('dims only halfway for reduced motion', () => {
    expect(lossDim(dimIn, long, true)).toBeCloseTo(0.52);
    expect(lossDim(0, long, true)).toBe(0);
  });
});
