import type { Poolable } from '../engine/core/Pool';

export enum BrickKind {
  Glass = 0,
  Ceramic = 1,
  Armoured = 2,
  Steel = 3,
  Explosive = 4,
  Prism = 5,
  Phase = 6,
}
export const BRICK_KIND_COUNT = 7;

export enum PowerUpKind {
  Expand = 0,
  Multi = 1,
  Laser = 2,
  Slow = 3,
  Fire = 4,
  Magnet = 5,
  Shield = 6,
  Life = 7,
}
/** Every power-up kind in order, derived from the enum so adding a member needs no count to update. */
export const POWERUP_KINDS: readonly PowerUpKind[] = Object.values(PowerUpKind).filter(
  (v): v is PowerUpKind => typeof v === 'number',
);
export const POWERUP_KIND_COUNT = POWERUP_KINDS.length;

export type DamageCause = 'ball' | 'laser' | 'explosion';

/** Why a life was lost: the last ball went out, or the level's time ran out. */
export type LossCause = 'ball' | 'time';

/** `serve`: ball waiting on paddle. `respawn`: short delay after losing a life. */
export type WorldPhase = 'serve' | 'live' | 'respawn' | 'cleared' | 'over';

export interface Brick {
  readonly index: number;
  readonly col: number;
  readonly row: number;
  /** Cell centre; changes only when a level of another world (with a different grid) is loaded. */
  x: number;
  y: number;
  kind: BrickKind;
  /** A glass brick's colour (index into GLASS_COLOURS); -1: by its row (glassColourByRow). */
  color: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  /** Phase bricks toggle this; non-solid bricks let everything through. */
  solid: boolean;
  /** Seconds until a chained explosive detonates (0 = not armed). */
  fuse: number;
  spawnTime: number;
  hitTime: number;
}

export interface Ball extends Poolable {
  x: number;
  y: number;
  /** Position at the previous step, for render interpolation. */
  px: number;
  py: number;
  /** Unit direction; speed is a world-level scalar. */
  dx: number;
  dy: number;
  stuck: boolean;
  stuckOffset: number;
  stuckTime: number;
  /** Inside a wormhole (gameplay/hazards/wormholes): in play still, but nowhere to be seen or hit until it comes out. */
  away?: boolean;
  /** Extra speed, as a part of its usual speed, just flung out of a wormhole; it eases off (BallPhysics). */
  fling?: number;
}

export interface Drop extends Poolable {
  kind: PowerUpKind;
  x: number;
  y: number;
  py: number;
}

export interface Laser extends Poolable {
  x: number;
  y: number;
  py: number;
}

export interface Paddle {
  x: number;
  px: number;
  y: number;
  width: number;
  vx: number;
  /** Signed distance a snake bite (or a scarab landing) still has to push the paddle (see BITE); input is ignored until it ends. */
  shove: number;
  /**
   * Set by a falling icicle's blow to -1 (struck on the left) or 1 (on the right), running back to 0 over
   * ICICLE.tiltTime: what is left of the paddle's wobble. Visual only.
   */
  tilt: number;
  /** Signed distance an icicle's blow still has to push the paddle; added on top of input. */
  slide: number;
  /**
   * How far a hazard (clinging scarabs, gameplay/hazards/scarabs/scarabs.ts) weighs the paddle down at one end:
   * -1 (left end fully down) to 1 (right end). Turns every bounce towards the low end (PADDLE.leanKick,
   * gameplay/paddle.ts) and rolls the drawn paddle.
   */
  lean: number;
  /** A hazard (a kraken's tentacle, gameplay/hazards/kraken/kraken.ts) has it fast at `heldX`: input only strains it. */
  held: boolean;
  heldX: number;
  /** How far it can strain from there just now: more as the hold on it loosens. */
  heldGive: number;
  /** Where the player is steering it right now (field x), whether or not it can go there. */
  steer: number;
  hitTime: number;
}
