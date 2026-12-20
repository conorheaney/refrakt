import { COMBO_PAYOUT, COMBO_START } from '../../gameplay/moments';
import { clamp, easeOutCubic, easeOutQuad } from '../../engine/core/math';

/**
 * The combo's callout on its banner, starting or paying out: seconds to slam in as the banner wipes open, then until
 * it starts to go and until it is gone. The payout goes as its number flies up to the score.
 */
export const CALL_IN = COMBO_START.callIn;
export const CALL_TIMES = {
  start: { hold: COMBO_START.callHold, end: COMBO_START.callEnd },
  pay: { hold: COMBO_PAYOUT.read, end: COMBO_PAYOUT.read + COMBO_PAYOUT.callFade },
} as const;

/** How a callout looks some seconds in: plain numbers, drawn by ComboCallouts and pinned by tests. */
export interface CallPose {
  /** The whole callout's opacity. */
  readonly opacity: number;
  /** The banner's scale across and up: it wipes open from a sliver, then closes. */
  readonly bandX: number;
  readonly bandY: number;
  /** The words: pixels still to slide in from the left, their scale, and their slant (degrees) as they come. */
  readonly lineSlide: number;
  readonly lineScale: number;
  readonly lineSkew: number;
  /** The big number: pixels still to slide in from the right (starting), and its scale (paying out). */
  readonly multSlide: number;
  readonly multScale: number;
}

const clamp01 = (t: number): number => clamp(t, 0, 1);

/**
 * The callout `age` seconds in: the words slam in as the banner wipes open, both hold, then the banner closes as the
 * words fade. Starting, the title and multiplier snap in from opposite sides and settle together; paying out, the
 * number swells as it counts up, then lands with a punch: in from well over its size, under it a touch, and settled.
 */
export function callPose(age: number, pay: boolean): CallPose {
  const { hold, end } = CALL_TIMES[pay ? 'pay' : 'start'];
  const k = Math.min(1, age / CALL_IN);
  const open = easeOutCubic(k);
  const close = clamp01((age - hold) / (end - hold)) ** 2;
  const settle = clamp01((age - CALL_IN) / CALL_IN);
  const slide = pay ? 0 : 240 * (1 - open);
  let multScale = 1;
  if (pay) {
    const { countUp, punch } = COMBO_PAYOUT;
    const land = clamp01((age - countUp) / punch);
    multScale =
      age < countUp
        ? 0.6 + (0.2 * age) / countUp
        : land < 0.5
          ? 1.3 - 0.35 * easeOutQuad(land * 2)
          : 0.95 + 0.05 * easeOutQuad(land * 2 - 1);
  }
  return {
    opacity: Math.min(k * 3, 1) * (1 - close),
    bandX: 0.1 + 0.9 * open + 0.1 * close,
    bandY: (0.02 + 0.98 * open) * (1 - 0.98 * close),
    lineSlide: slide,
    lineScale: age < CALL_IN ? 1.32 - 0.38 * open : 0.94 + 0.06 * easeOutQuad(settle),
    lineSkew: -12 * (1 - open),
    multSlide: slide * 1.8,
    multScale,
  };
}

/** Whether a callout `age` seconds in has run its time. */
export function callDone(age: number, pay: boolean): boolean {
  return age >= CALL_TIMES[pay ? 'pay' : 'start'].end;
}

/** How much of a payout's total its number shows `age` seconds in (0..1): it counts up, then holds the total. */
export function payoutShown(age: number): number {
  return Math.min(1, age / COMBO_PAYOUT.countUp);
}
