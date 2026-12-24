import { PADDLE } from '../../src/gameplay/config';
import type { Paddle } from '../../src/gameplay/types';

/** A paddle at rest at `x`, left alone by every hazard. */
export function testPaddle(x = 0): Paddle {
  return {
    x,
    px: x,
    y: PADDLE.y,
    width: PADDLE.width,
    vx: 0,
    shove: 0,
    tilt: 0,
    slide: 0,
    lean: 0,
    held: false,
    heldX: 0,
    heldGive: 0,
    steer: 0,
    hitTime: -10,
  };
}
