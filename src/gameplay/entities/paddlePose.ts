import { HELD } from '../config';
import { type Paddle } from '../types';
import { paddleSlope } from '../paddle';

/** Half the paddle's drawn depth (z), world units. */
export const PADDLE_HALF_D = 1.15;

/** Furthest a paddle end dips when an icicle strikes it, world units. */
const TILT_DIP = 0.45;

/**
 * The paddle's roll (about z) for its `tilt` (see Paddle): a damped wobble that starts with the struck end
 * down (positive tilt: the right end) and rocks back and forth a couple of times before settling level.
 */
export function paddleTilt(tilt: number, halfWidth: number): number {
  if (tilt === 0) return 0;
  const left = Math.abs(tilt);
  const wobble = left * left * Math.cos((1 - left) * Math.PI * 4);
  return -Math.sign(tilt) * Math.atan2(TILT_DIP * wobble, halfWidth);
}

/**
 * The paddle's drawn roll about z: an icicle's wobble plus its steady lean (clinging scarabs), drawn at half
 * the bounce turn it gives (a mirror tilted by a turns a reflection by 2a), so the slope reads true.
 */
export function paddleRoll(p: Paddle): number {
  return paddleTilt(p.tilt, p.width / 2) + paddleSlope(p);
}

/** How it is heaved over by a hazard holding it, from how far it has strained: the end it pulls towards lifts. */
export function heldRoll(strain: number): number {
  return strain * HELD.roll;
}
