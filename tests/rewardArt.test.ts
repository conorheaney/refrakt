import { describe, expect, it } from 'vitest';
import {
  HUD_EDGE,
  HUD_GLINT,
  perimeter,
  REWARD_GLINT_DELAY,
  rewardArt,
  rewardGlint,
  rewardOutline,
} from '../src/app/screens/rewardArt';

describe("the rewards panel's art", () => {
  it('measures a closed outline all the way round', () => {
    expect(
      perimeter([
        [0, 0],
        [4, 0],
        [4, 3],
        [0, 3],
      ]),
    ).toBe(14);
  });

  it('keeps its outline inside the card, the bay centred at the foot', () => {
    const [w, h] = [720, 540];
    const outline = rewardOutline(w, h);
    for (const [x, y] of outline) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(w);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(h);
    }
    const foot = outline.filter(([, y]) => y === h).map(([x]) => x);
    expect(foot).toHaveLength(2);
    expect((foot[0] + foot[1]) / 2).toBe(w / 2);
  });

  it('draws its edge and glint along that outline', () => {
    const art = rewardArt(720, 540);
    const d = `M${rewardOutline(720, 540)
      .map(([x, y]) => `${x} ${y}`)
      .join(' L')} Z`;
    expect(art.split(`d="${d}"`).length - 1).toBe(6); // tint, sheen, edge and its bloom, glint and its bloom
    expect(art).toContain(`stroke-dasharray="${HUD_GLINT.dash} 100000"`);
  });

  describe('its glint', () => {
    it("matches the top bar's: the same 8 s cycle, crossing its 1060 path units in the first 45%", () => {
      const { sweep, fade } = rewardGlint(HUD_EDGE * 1.06 - HUD_GLINT.dash);
      expect(sweep[1].offset).toBeCloseTo(0.45);
      expect(fade[1].offset).toBeCloseTo(0.05);
      expect(fade[2].offset).toBeCloseTo(0.38);
    });

    it('runs a longer edge for longer, never past its cycle', () => {
      const short = rewardGlint(1000).sweep[1].offset as number;
      const long = rewardGlint(2000).sweep[1].offset as number;
      expect(long).toBeGreaterThan(short);
      expect(rewardGlint(100000).sweep[1].offset).toBe(1);
    });

    it('puts its keyframes in order, and sweeps the dash off the far end of the edge', () => {
      const { fade, sweep, timing } = rewardGlint(2400);
      for (const frames of [fade, sweep]) {
        const offsets = frames.map((k) => k.offset as number);
        expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
        expect(offsets[0]).toBe(0);
        expect(offsets.at(-1)).toBe(1);
      }
      expect(sweep[0].strokeDashoffset).toBe(`${HUD_GLINT.dash}`);
      expect(sweep.at(-1)!.strokeDashoffset).toBe('-2400');
      expect(timing).toMatchObject({ duration: 8000, delay: REWARD_GLINT_DELAY, iterations: Infinity });
    });
  });
});
