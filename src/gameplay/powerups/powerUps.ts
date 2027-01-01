import { STAGES_PER_WORLD } from '../../content/worlds';
import { BALL, PLAYER, SHIELD } from '../config';
import { POWERUP_KINDS, PowerUpKind } from '../types';
import type { WorldContext } from '../WorldContext';

/**
 * What an active lasting power-up changes while it runs. The simulation asks PowerUpSystem for these
 * (`grants`, `ballSpeedScale`) instead of checking particular kinds.
 */
export interface PowerUpModifiers {
  /** Multiplies the ball's speed, easing back to normal over the last BALL.slowEase seconds. */
  readonly ballSpeedScale?: number;
  /** The ball smashes through bricks (not steel) without bouncing. */
  readonly pierce?: boolean;
  /** The paddle catches the ball on contact; it is released on input, after a hold, or when this ends. */
  readonly catchBall?: boolean;
}

export type PowerUpFlag = Exclude<keyof PowerUpModifiers, 'ballSpeedScale'>;

/**
 * Everything about one kind of power-up: its look, its tuning and its rules. Adding a kind is one entry here
 * (plus its icon in powerups/icons.ts, which the compiler asks for).
 */
export interface PowerUpDef {
  readonly name: string;
  readonly letter: string;
  readonly color: number;
  /** Seconds the effect lasts; 0 for instant effects and those that last `pierceHp`. */
  readonly duration: number;
  /** For a piercing kind: it lasts until it has smashed this many hit points of bricks, not for a time. */
  readonly pierceHp?: number;
  /** Relative chance among the kinds allowed to drop. */
  readonly weight: number;
  /** The most that can drop in a full-length run (STAGES_PER_WORLD levels); shorter worlds allow their share. Pickable kinds only. */
  readonly perRun?: number;
  /** False for a kind the player can't pick: levels drop it themselves (LEVEL_DROPS). */
  readonly pickable?: false;
  /** A few words for the loadout picker. */
  readonly description: string;
  /** In force while it runs (kinds with a duration or `pierceHp` only). */
  readonly modifiers?: PowerUpModifiers;
  /** Runs on pickup, after a timed kind's timer is (re)started. */
  readonly onCollect?: (world: WorldContext, x: number, y: number) => void;
  /** Runs when a timed kind's timer runs out. */
  readonly onExpire?: (world: WorldContext) => void;
}

/** "<n> s" with a non-breaking space, so the unit never wraps onto its own line. */
const secs = (seconds: number): string => `${seconds} s`;

const SLOW = 10;
/** Hit points of bricks a fireball smashes before it burns out. */
const FIRE_HP = 8;
const MAGNET = 14;
/** Seconds a Bonus Time pickup adds to the level's clock, the same on every level. */
const BONUS_TIME = 10;

export const POWERUPS: Readonly<Record<PowerUpKind, PowerUpDef>> = {
  [PowerUpKind.Multi]: {
    name: 'MULTIBALL',
    letter: 'M',
    color: 0x2be0ff,
    duration: 0,
    weight: 16,
    perRun: 5,
    description: 'Every ball splits into three',
    onCollect: (world) => world.ballPhysics.splitAll(),
  },
  [PowerUpKind.Slow]: {
    name: 'SLOW',
    letter: 'S',
    color: 0x4d7dff,
    duration: SLOW,
    pickable: false,
    weight: 12, // as for Extra Life
    description: `Ball at ${Math.round(BALL.slowFactor * 100)}% speed · ${secs(SLOW)}`,
    modifiers: { ballSpeedScale: BALL.slowFactor },
  },
  [PowerUpKind.Fire]: {
    name: 'FIREBALL',
    letter: 'F',
    color: 0xff8a2b,
    duration: 0,
    pierceHp: FIRE_HP,
    weight: 10,
    perRun: 4,
    description: `Ball smashes through all but Steel · ${FIRE_HP} HP`,
    modifiers: { pierce: true },
  },
  [PowerUpKind.Magnet]: {
    name: 'MAGNET',
    letter: 'U',
    color: 0xb04dff,
    duration: MAGNET,
    weight: 10,
    perRun: 8,
    description: `Paddle catches the ball to aim it · ${secs(MAGNET)}`,
    modifiers: { catchBall: true },
    onExpire: (world) => world.ballPhysics.launchStuck(),
  },
  [PowerUpKind.Shield]: {
    name: 'BARRIER',
    letter: 'B',
    color: 0x7dfff0,
    duration: SHIELD.seconds,
    weight: 12,
    perRun: 7,
    description: `Floor saves the ball · ${secs(SHIELD.seconds)}, less ${secs(SHIELD.saveCost)} a save`,
  },
  [PowerUpKind.Life]: {
    name: 'EXTRA LIFE',
    letter: '+',
    color: 0xff6bd0,
    duration: 0,
    pickable: false,
    weight: 3, // only for replaying recordings from when it could be picked
    description: `+1 life (up to ${PLAYER.maxLives})`,
    onCollect: (world) => {
      world.lives = Math.min(PLAYER.maxLives, world.lives + 1);
    },
  },
  [PowerUpKind.Time]: {
    name: 'BONUS TIME',
    letter: 'T',
    color: 0x5dff7a,
    duration: 0,
    weight: 10,
    perRun: 6,
    description: `+${secs(BONUS_TIME)} on the clock`,
    onCollect: (world) => world.addTime(BONUS_TIME),
  },
};

/** The most of `kind` that can drop in a run of `levels` levels. */
export function runLimit(kind: PowerUpKind, levels: number): number {
  return Math.ceil(((POWERUPS[kind].perRun ?? Infinity) * levels) / STAGES_PER_WORLD);
}

/** The kinds the player picks a loadout from. */
export const PICKABLE_KINDS: readonly PowerUpKind[] = POWERUP_KINDS.filter((k) => POWERUPS[k].pickable !== false);
