import { BrickKind } from './types';

/** Simulation runs at a fixed 120 Hz regardless of display refresh rate. */
export const SIM = {
  step: 1 / 120,
  maxStepsPerFrame: 12,
} as const;

/**
 * The arena's bounds in the XY plane (z = 0), in "world units", shared by every world. A world's walls are
 * the ball area drawn in the editor (gameplay/arena/playAreas.ts); this is the default shape a new world
 * starts from, and what the camera framing and effects use: straight side walls at +/-halfWidth, a flat
 * ceiling at `top`, joined by quarter-circle corners of `cornerRadius`. The paddle rests on the floor
 * (`floorY`), the barrier power-up lies on `shieldY`, and a ball below `bottom` is lost.
 */
export interface FieldDef {
  readonly halfWidth: number;
  readonly top: number;
  readonly cornerRadius: number;
  readonly bottom: number;
  readonly floorY: number;
  readonly shieldY: number;
  /** How far from the centre either end of the paddle may travel (at most halfWidth). */
  readonly paddleReach: number;
}

/** Depth of the back wall behind the play plane (scenery and brick wall glows). */
export const WALL_Z = -6;

/** The arena, framed (see CameraRig) to run from just under the HUD to near the bottom of the frame. */
export const FIELD = {
  halfWidth: 14,
  top: 10.4,
  cornerRadius: 3,
  bottom: -10.7,
  floorY: -9.8,
  shieldY: -9.8,
  paddleReach: 14,
} as const satisfies FieldDef;

/** Brick cell layout, shared by every world. */
export interface GridDef {
  readonly cols: number;
  readonly rows: number;
  readonly cellW: number;
  readonly cellH: number;
  readonly halfW: number;
  readonly halfH: number;
  readonly depth: number;
  /** Centre of row 0. */
  readonly topY: number;
}

/** Brick cells. Bricks are 12% smaller than the original 2 x 1.25 cells, with the same small gaps. */
export const GRID = {
  cols: 13,
  rows: 12,
  cellW: 1.76,
  cellH: 1.1,
  halfW: 0.845,
  halfH: 0.515,
  depth: 0.88,
  /** Centre of row 0: leaves about one and a half ball diameters between the top row and FIELD.top. */
  topY: 8.25,
} as const satisfies GridDef;

export const BALL = {
  radius: 0.5,
  baseSpeed: 9.6,
  speedPerLevel: 0.36,
  speedPerPaddleHit: 0.06,
  maxSpeedBonus: 3.2,
  /** Minimum |dy| of the unit direction; prevents endless horizontal rallies on the wide field. */
  minVertical: 0.26,
  capacity: 24,
  slowFactor: 0.62,
  /** Seconds over which the ball picks its speed back up as Slow runs out (its last ones). */
  slowEase: 2,
  maxBouncesPerStep: 6,
  magnetHoldTime: 3,
} as const;

export const PADDLE = {
  /**
   * Bounce turn towards the low end at a full lean (Paddle.lean, which a hazard such as clinging scarabs sets),
   * radians (about 43 degrees): twice the paddle's slope, as off a tilted mirror (see gameplay/paddle.ts).
   */
  leanKick: 0.75,
  /** Resting on the floor: FIELD.floorY + halfH. */
  y: -9.25,
  halfH: 0.55,
  width: 4.2,
  /** Pointer chase speed cap (units/s): the paddle trails fast mouse flicks instead of snapping to them. */
  pointerSpeed: 80,
  keySpeed: 32,
  /** Maximum deflection from vertical, radians. */
  maxBounceAngle: 1.1,
} as const;

/**
 * The paddle held fast by a hazard (Paddle.held): how far the player must steer away for most of the strain it is
 * allowed (Paddle.heldGive), how quickly it heaves, how far off a held key counts as steering, and how far it rolls
 * for each unit it has strained (radians, drawn only: the end it heaves towards lifts).
 */
export const HELD = { pull: 1.3, rate: 26, key: 3, roll: 0.13 } as const;

/** Stretch the whole lost-life sequence together, including the simulation delay and real-time cues. */
export function lossTime(seconds: number): number {
  return seconds * 1.2;
}

export const PLAYER = {
  lives: 3,
  /** The most lives a player can hold; the HUD always shows this many slots. */
  maxLives: 5,
  respawnDelay: lossTime(1),
} as const;

/**
 * Break `start` bricks by any means. Cracking a brick preserves progress. A paddle return without damage
 * or losing the last ball resets the count. The final break starts the clock for `seconds` of play.
 * Count down the last `countdown` seconds. Time up or a level clear pays `bonus` plus the value of subsequent
 * breaks multiplied by `payout` + combos completed on this level. Regular brick scores are always kept.
 * Losing the last ball forfeits the pending payout. After a payout, counting resumes on the next paddle
 * return or new life. Losing a spare ball has no effect on combos.
 */
export const COMBO = {
  start: 5,
  seconds: 10,
  payout: 1,
  bonus: 250,
  countdown: 5,
} as const;

/**
 * What clearing a level pays (gameplay/scoring.ts): per breakable brick, so it keeps pace with what they score, plus
 * a time bonus for every second left on the level's clock. The same in every world.
 */
export const SCORING = {
  clearPerBrick: 125,
  /** For each second the clock still shows as the level is cleared (World.secondsLeft). */
  perSecondLeft: 50,
  /** For clearing a level without losing a life, per brick. */
  perfectPerBrick: 60,
} as const;

/** A level's time goal (content/levels.ts: timeLimitOf) as it runs out. */
export const TIME_LIMIT = {
  /** The HUD's clock turns red for the last this many seconds. */
  warning: 10,
} as const;

export const DROP = {
  speed: 4.6,
  /** Chance that a breakable brick releases a power-up when destroyed. */
  chance: 0.06,
  /** Maximum concurrent random drops. Scheduled drops may overlap during a chain reaction. */
  maxActive: 2,
  /** Most power-ups released in a single level (reset on level load). */
  maxPerLevel: 4,
  /** A level's own drops (LEVEL_DROPS) each come at a random point between these shares of its ordinary bricks broken. */
  levelFrom: 0.25,
  levelTo: 0.75,
  levelSpeed: 6,
  /** They come down either side, never in the middle: this far in from an end of the paddle's lane (shares of it). */
  levelSideFrom: 0.1,
  levelSideTo: 0.3,
  capacity: 12,
  /** How far from its middle the paddle catches one: nearly the bubble it is drawn in (DropsView), so a touch counts. */
  halfW: 0.75,
  halfH: 0.7,
} as const;

/**
 * A snake bite shoves the paddle towards the centre (never past it; how far is the world's snake setting `shove`).
 * The push eases out at `rate` per second (about a third of a second in all); player control returns once it ends.
 */
export const BITE = {
  rate: 16,
} as const;

export const PHASE_BRICK = {
  period: 4.2,
  solidTime: 2.7,
} as const;

/**
 * Refrakt: breaking a Prism brick turns the ball into spinning prismatic light, which shatters any brick
 * (not steel) in one hit and splashes onto the bricks beside it.
 */
export const REFRAKT = {
  /** Seconds it lasts. */
  duration: 9,
  /**
   * Seconds the game holds still as the prism breaks, while its light show plays out (the burst, rings and
   * title are all timed to have cleared by then, so play resumes on a clear screen).
   */
  freeze: 1.5,
  /** Damage each brick next to (not diagonal from) a shattered brick takes from the refracted light. */
  splashDamage: 1,
} as const;

export const EXPLOSION = {
  fuse: 0.09,
} as const;

export const BRICK_HP: Readonly<Record<BrickKind, number>> = {
  [BrickKind.Glass]: 1,
  [BrickKind.Ceramic]: 2,
  [BrickKind.Armoured]: 3,
  [BrickKind.Steel]: 1,
  [BrickKind.Explosive]: 1,
  [BrickKind.Prism]: 1,
  [BrickKind.Phase]: 1,
};

export const BRICK_POINTS: Readonly<Record<BrickKind, number>> = {
  [BrickKind.Glass]: 50,
  [BrickKind.Ceramic]: 100,
  [BrickKind.Armoured]: 160,
  [BrickKind.Steel]: 200,
  [BrickKind.Explosive]: 80,
  [BrickKind.Prism]: 120,
  [BrickKind.Phase]: 90,
};

/**
 * The barrier: seconds it lasts, and how many of them each ball it saves burns up. With any time left at all it saves
 * the ball, so one pickup is good for up to seconds / saveCost saves, if they come quickly.
 */
export const SHIELD = { seconds: 12, saveCost: 4 } as const;
/** Seconds left at which a timed power starts warning that it is about to run out (a tick each second, and its countdown strobes). */
export const POWER_WARN = 3;
export const POWERUP_SCORE = 250;

/** Number of power-up kinds the player picks before each level; only those can drop that level. */
export const LOADOUT_SIZE = 3;

/**
 * The colours of glass bricks, the rainbow in order: each saved in a level's rows as its letter
 * (content/levels.ts), `hex` in sRGB. A glass brick saved without a colour (`1`) takes them by row, top first.
 */
export const GLASS_COLOURS = [
  { letter: 'r', name: 'Red', hex: 0xff2a3a },
  { letter: 'o', name: 'Orange', hex: 0xff8424 },
  { letter: 'y', name: 'Yellow', hex: 0xffd21f },
  { letter: 'g', name: 'Green', hex: 0x2fd45a },
  { letter: 'b', name: 'Blue', hex: 0x2f84ff },
  { letter: 'i', name: 'Indigo', hex: 0x4b3cff },
  { letter: 'v', name: 'Violet', hex: 0xb44cff },
] as const;

/** The colour (index into GLASS_COLOURS) of a glass brick in `row` saved without one: the rainbow, row by row. */
export function glassColourByRow(row: number): number {
  return row % GLASS_COLOURS.length;
}

/** Scatter the two glazes without consuming game randomness. Mirror across the centre column
 * so symmetric formations keep their shape. The two steps are from the R2 sequence. */
export function isSandstone(col: number, row: number): boolean {
  const offset = Math.abs(col - (GRID.cols - 1) / 2);
  return (row * 0.75487766 + offset * 0.56984029) % 1 >= 0.5;
}
