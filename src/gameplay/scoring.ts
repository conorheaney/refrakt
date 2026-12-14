import { SCORING } from './config';

/** What clearing a level pays: the same in every world, so a score depends on play, not on which world it is. */
export interface ClearBonus {
  readonly clear: number;
  /** For each whole second under SCORING.timeBaseline. */
  readonly time: number;
  /** For clearing it without losing a ball. */
  readonly perfect: number;
  readonly total: number;
}

/** The bonus for clearing a level of `bricks` breakable bricks in `seconds`. */
export function clearBonus(bricks: number, seconds: number, ballLost: boolean): ClearBonus {
  const clear = SCORING.clearPerBrick * bricks;
  const time = Math.max(0, Math.floor(SCORING.timeBaseline - seconds)) * SCORING.perSecondUnder;
  const perfect = ballLost ? 0 : SCORING.perfectPerBrick * bricks;
  return { clear, time, perfect, total: clear + time + perfect };
}

/** Where a level's points came from before its clear bonus. */
export interface LevelTally {
  /** Bricks destroyed. */
  bricks: number;
  /** What they were worth. */
  brickPoints: number;
  /** What combos paid: COMBO.bonus each, and the bricks' points of those completed. */
  comboPoints: number;
  /** Power-ups caught. */
  pickups: number;
}

export function emptyTally(): LevelTally {
  return { bricks: 0, brickPoints: 0, comboPoints: 0, pickups: 0 };
}
