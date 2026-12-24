import type { Ball } from '../types';

/** Whether a ball is flying: neither held on the paddle nor inside a wormhole, so there to be seen, hit or steered. */
export const inPlay = (ball: Ball): boolean => ball.active && !ball.stuck && !ball.away;
