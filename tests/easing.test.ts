import { describe, expect, it } from 'vitest';
import { easeOutCubic, easeOutQuad, smooth01, smoothstep } from '../src/engine/core/math';

describe('easing', () => {
  it('eases in and out between 0 and 1, and holds outside them', () => {
    expect(smooth01(0)).toBe(0);
    expect(smooth01(0.5)).toBe(0.5);
    expect(smooth01(1)).toBe(1);
    expect(smooth01(-2)).toBe(0);
    expect(smooth01(3)).toBe(1);
    expect(smooth01(0.1)).toBeCloseTo(0.028);
  });

  it("steps between two edges as GLSL's smoothstep does", () => {
    expect(smoothstep(2, 4, 1)).toBe(0);
    expect(smoothstep(2, 4, 3)).toBe(0.5);
    expect(smoothstep(2, 4, 5)).toBe(1);
    // Edges the other way round run it backwards.
    expect(smoothstep(4, 2, 5)).toBe(0);
    expect(smoothstep(0.2, -0.2, -1)).toBe(1);
  });

  it('eases out, the cubic faster than the quadratic', () => {
    for (const ease of [easeOutQuad, easeOutCubic]) {
      expect(ease(0)).toBe(0);
      expect(ease(1)).toBe(1);
    }
    expect(easeOutQuad(0.5)).toBe(0.75);
    expect(easeOutCubic(0.5)).toBe(0.875);
  });
});
