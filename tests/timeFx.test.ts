import { describe, expect, it } from 'vitest';
import { TimeFx } from '../src/engine/core/Time';

describe('TimeFx', () => {
  it('freezes the simulation for a hit-stop', () => {
    const fx = new TimeFx();
    fx.hitStop(0.1);
    expect(fx.apply(0.05)).toBe(0);
    expect(fx.frozen).toBe(true);
    expect(fx.apply(0.05)).toBe(0);
    expect(fx.apply(0.05)).toBeCloseTo(0.05);
  });

  it('starts a delayed hit-stop only once its delay has passed', () => {
    const fx = new TimeFx();
    // Steps that add up exactly in binary floating point.
    fx.hitStop(0.5, 0.5);
    expect(fx.apply(0.25)).toBeCloseTo(0.25);
    expect(fx.frozen).toBe(false);
    expect(fx.apply(0.25)).toBe(0); // the delay runs out: frozen from this frame
    expect(fx.apply(0.25)).toBe(0); // ...for 0.5 s in all
    expect(fx.apply(0.25)).toBeCloseTo(0.25);
  });

  it('drops a delayed hit-stop on reset', () => {
    const fx = new TimeFx();
    fx.hitStop(0.1, 0.2);
    fx.reset();
    expect(fx.apply(0.3)).toBeCloseTo(0.3);
    expect(fx.apply(0.05)).toBeCloseTo(0.05);
  });
});
