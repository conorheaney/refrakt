import { PADDLE } from './config';
import type { Paddle } from './types';

/**
 * The turn every bounce gets towards the paddle's low end (radians, counter-clockwise positive), from its lean
 * (Paddle.lean): up to PADDLE.leanKick at a full lean, as off a sloping mirror.
 */
export function paddleLeanTurn(p: Paddle): number {
  return p.lean * PADDLE.leanKick;
}

/**
 * The paddle's slope (radians, counter-clockwise) from its lean: half the bounce turn the lean gives, as a mirror
 * tilted by a turns a reflection by 2a. The ball meets this sloped top, and the paddle is drawn rolled by it.
 */
export function paddleSlope(p: Paddle): number {
  return -paddleLeanTurn(p) / 2;
}
