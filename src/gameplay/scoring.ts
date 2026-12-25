import { SCORING } from './config';

/** What clearing a level pays: the same in every world, so a score depends on play, not on which world it is. */
export interface ClearBonus {
  readonly clear: number;
  /** For each second left on the clock. */
  readonly time: number;
  /** For clearing it without losing a life. */
  readonly perfect: number;
  readonly total: number;
}

/** The bonus for clearing a level of `bricks` breakable bricks with `secondsLeft` on its clock. */
export function clearBonus(bricks: number, secondsLeft: number, lifeLost: boolean): ClearBonus {
  const clear = SCORING.clearPerBrick * bricks;
  const time = secondsLeft * SCORING.perSecondLeft;
  const perfect = lifeLost ? 0 : SCORING.perfectPerBrick * bricks;
  return { clear, time, perfect, total: clear + time + perfect };
}

/** Where a level's points came from before its clear bonus. */
export interface LevelTally {
  /** Bricks destroyed. */
  bricks: number;
  /** What they were worth. */
  brickPoints: number;
  /** Base bonus and multiplied brick points from completed combos. */
  comboPoints: number;
  /** Power-ups caught. */
  pickups: number;
}

export function emptyTally(): LevelTally {
  return { bricks: 0, brickPoints: 0, comboPoints: 0, pickups: 0 };
}
