import { describe, expect, it } from 'vitest';
import { COMBO_PAYOUT, COMBO_START } from '../src/gameplay/moments';
import { CALL_IN, CALL_TIMES, callDone, callPose, payoutShown } from '../src/app/hud/comboCallCurve';

describe("the combo's callout", () => {
  it('starts from a sliver of banner, the words still off to either side', () => {
    const pose = callPose(0, false);
    expect(pose.opacity).toBe(0);
    expect(pose.bandX).toBeCloseTo(0.1);
    expect(pose.bandY).toBeCloseTo(0.02);
    expect(pose.lineSlide).toBe(240);
    expect(pose.multSlide).toBeCloseTo(432);
    expect(pose.lineSkew).toBe(-12);
  });

  it('is fully open, in place and readable once it has slammed in', () => {
    const pose = callPose(CALL_IN, false);
    expect(pose.opacity).toBe(1);
    expect(pose.bandX).toBeCloseTo(1);
    expect(pose.bandY).toBeCloseTo(1);
    expect(pose.lineSlide).toBe(0);
    expect(pose.multSlide).toBe(0);
    expect(pose.lineSkew).toBeCloseTo(0);
  });

  it('opens without going back on itself, and settles the words to their size', () => {
    let last = callPose(0, false);
    for (let age = 0.01; age <= CALL_IN; age += 0.01) {
      const pose = callPose(age, false);
      expect(pose.bandY).toBeGreaterThanOrEqual(last.bandY);
      expect(pose.lineSlide).toBeLessThanOrEqual(last.lineSlide);
      last = pose;
    }
    expect(callPose(2 * CALL_IN, false).lineScale).toBeCloseTo(1);
  });

  it('holds, then closes its banner as the words fade, and is gone at its end', () => {
    const { hold, end } = CALL_TIMES.start;
    expect(callPose(hold, false).opacity).toBe(1);
    const closing = callPose((hold + end) / 2, false);
    expect(closing.opacity).toBeGreaterThan(0);
    expect(closing.opacity).toBeLessThan(1);
    expect(callPose(end, false).opacity).toBe(0);
    expect(callPose(end, false).bandY).toBeCloseTo(0.02);
    expect(callDone(end - 0.001, false)).toBe(false);
    expect(callDone(end, false)).toBe(true);
  });

  it('runs its start for the time the moments give it', () => {
    expect(CALL_TIMES.start).toEqual({ hold: COMBO_START.callHold, end: COMBO_START.callEnd });
    expect(CALL_TIMES.pay.end).toBeCloseTo(COMBO_PAYOUT.read + COMBO_PAYOUT.callFade);
  });

  describe('paying out', () => {
    const { countUp, punch } = COMBO_PAYOUT;

    it('counts its number up, then holds the total', () => {
      expect(payoutShown(0)).toBe(0);
      expect(payoutShown(countUp / 2)).toBeCloseTo(0.5);
      expect(payoutShown(countUp)).toBe(1);
      expect(payoutShown(countUp + 1)).toBe(1);
    });

    it('swells the number as it counts, lands it from well over its size, dips under it and settles', () => {
      expect(callPose(0, true).multScale).toBeCloseTo(0.6);
      expect(callPose(countUp * 0.999, true).multScale).toBeCloseTo(0.8, 2);
      expect(callPose(countUp, true).multScale).toBeCloseTo(1.3);
      expect(callPose(countUp + punch / 2, true).multScale).toBeCloseTo(0.95);
      expect(callPose(countUp + punch, true).multScale).toBeCloseTo(1);
    });

    it('does not slide in from the sides', () => {
      for (const age of [0, 0.05, CALL_IN]) {
        expect(callPose(age, true).lineSlide).toBe(0);
        expect(callPose(age, true).multSlide).toBe(0);
      }
    });

    it('stays until its number has been read, then goes as it flies', () => {
      expect(callDone(COMBO_PAYOUT.read, true)).toBe(false);
      expect(callDone(CALL_TIMES.pay.end, true)).toBe(true);
    });
  });
});
