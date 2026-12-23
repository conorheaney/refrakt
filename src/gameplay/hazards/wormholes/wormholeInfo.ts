import { validateSettings, type SettingField } from '../../../engine/core/settings';

/**
 * Wormholes (gameplay/hazards/wormholes/wormholes.ts): their settings, the limits each may take and their defaults.
 * Headless: the simulation, world validation and the editor all read this one table (WORMHOLE_FIELDS).
 */
export interface WormholeSettings {
  /** Radius of a wormhole (world units; the ball's is 0.5). */
  size: number;
  /** Seconds from an entrance opening in a ball's path to the ball reaching it. */
  lead: number;
  /** Seconds a swallowed ball is gone before the exit opens, picked between these: nobody knows how long. */
  goneMin: number;
  goneMax: number;
  /** How much faster than usual a ball is flung out (0.6: 60%), easing off within a second or so. */
  fling: number;
  /** Seconds an entrance stays open, if it catches nothing. */
  stay: number;
  /** Seconds from the start of a spell before the first may open: what announces them (the solar wind) comes first. */
  after: number;
  /** Balls taken in a spell before no more open, picked between these. */
  catchesMin: number;
  catchesMax: number;
  /** Seconds with none out between one and the next, picked between these. */
  gapMin: number;
  gapMax: number;
  /** Height above the paddle's top (world units) that none opens below. */
  safeZone: number;
  /** On their own timer (not started by the ambience cycle): seconds between spells of them, picked between these. */
  everyMin: number;
  everyMax: number;
  /** Seconds a spell lasts, when no cue stops it. */
  life: number;
  /** Colour of the swirl, and of the bright rim (`rimColor`), as #rrggbb. */
  color: string;
  rimColor: string;
  /** Brightness (0: barely there, 2: blazing). */
  glow: number;
  /** Loudness of their sounds (1: as mixed). */
  volume: number;
}

export const WORMHOLE_DEFAULTS: Readonly<WormholeSettings> = {
  size: 1.4,
  lead: 0.35,
  goneMin: 0.1,
  goneMax: 0.4,
  fling: 0.65,
  stay: 1.2,
  after: 2,
  catchesMin: 2,
  catchesMax: 3,
  gapMin: 0.6,
  gapMax: 2.5,
  safeZone: 4,
  everyMin: 16,
  everyMax: 26,
  life: 8,
  color: '#8a5cff',
  rimColor: '#9deaff',
  glow: 1,
  volume: 1,
};

/** Every setting with its limits and name, in the order the editor shows them. */
export const WORMHOLE_FIELDS = [
  { key: 'lead', label: 'Opens ahead of the ball (s)', kind: 'number', min: 0.2, max: 1.5, step: 0.05 },
  { key: 'goneMin', label: 'Ball gone (s, from)', kind: 'number', min: 0.1, max: 1.7, step: 0.1, atMost: 'goneMax' },
  { key: 'goneMax', label: 'Ball gone (s, to)', kind: 'number', min: 0.1, max: 1.7, step: 0.1 },
  { key: 'fling', label: 'Flung out faster by', kind: 'number', min: 0, max: 1.5, step: 0.05 },
  { key: 'stay', label: 'Entrance stays (s)', kind: 'number', min: 0.5, max: 10, step: 0.1 },
  { key: 'after', label: 'First one after (s)', kind: 'number', min: 0, max: 6, step: 0.1 },
  {
    key: 'catchesMin',
    label: 'Catches a spell (from)',
    kind: 'number',
    min: 1,
    max: 10,
    step: 1,
    atMost: 'catchesMax',
  },
  { key: 'catchesMax', label: 'Catches a spell (to)', kind: 'number', min: 1, max: 10, step: 1 },
  { key: 'gapMin', label: 'Gap between (s, from)', kind: 'number', min: 0.1, max: 20, step: 0.1, atMost: 'gapMax' },
  { key: 'gapMax', label: 'Gap between (s, to)', kind: 'number', min: 0.1, max: 20, step: 0.1 },
  { key: 'everyMin', label: 'A spell every (s, from)', kind: 'number', min: 4, max: 120, step: 1, atMost: 'everyMax' },
  { key: 'everyMax', label: 'A spell every (s, to)', kind: 'number', min: 4, max: 120, step: 1 },
  { key: 'life', label: 'A spell lasts (s)', kind: 'number', min: 2, max: 60, step: 0.5 },
  { key: 'size', label: 'Radius', kind: 'number', min: 0.9, max: 2.2, step: 0.05 },
  { key: 'safeZone', label: 'Paddle safe zone', kind: 'number', min: 2, max: 10, step: 0.25 },
  { key: 'color', label: 'Swirl colour', kind: 'colour' },
  { key: 'rimColor', label: 'Rim colour', kind: 'colour' },
  { key: 'glow', label: 'Glow', kind: 'number', min: 0, max: 2, step: 0.05 },
  { key: 'volume', label: 'Volume', kind: 'number', min: 0, max: 2, step: 0.05 },
] as const satisfies readonly (SettingField & { key: keyof WormholeSettings })[];

/** Seconds one takes to snap open, and to shut. */
export const WORMHOLE_OPENING = 0.22;
export const WORMHOLE_CLOSING = 0.28;
/** Seconds an exit is open before it spits the ball out, and after, before it shuts. */
export const WORMHOLE_SPIT = 0.2;
export const WORMHOLE_LINGER = 0.25;
/**
 * How hard an exit makes it to get back under the ball, on a world's first level and on its last: how far above the
 * paddle it opens at least; the seconds the ball takes at least to get down to the paddle (it is flung out slower if need
 * be, as balls speed up through a level); the least and the most the paddle has to go (world units); how much of `fling` the ball
 * gets; and how many more catches a spell has.
 */
export const WORMHOLE_CHALLENGE = {
  height: [9, 8.5],
  time: [0.75, 0.6],
  near: [7, 9],
  far: [13, 20],
  fling: [1, 1],
  more: [0, 2],
} as const satisfies Record<string, readonly [number, number]>;
/**
 * It is never further than this part of what the paddle covers at keyboard speed (a mouse is quicker), from this many
 * seconds after the exit begins to open: always in reach.
 */
export const WORMHOLE_REACH = 0.85;
export const WORMHOLE_REACTION = 0.3;
/** The part of the radius that takes a ball in (its centre), and that is kept clear of bricks and walls. */
export const WORMHOLE_BODY = 0.8;
/** The steepest a ball comes out downwards (its vertical part): steeper ones are turned shallower. */
export const WORMHOLE_DESCENT = 0.7;

/** Checks a world's wormhole settings (any subset; the rest are the defaults) and returns the ones given. */
export function validateWormholeSettings(h: Record<string, unknown>, where: string): Partial<WormholeSettings> {
  return validateSettings(WORMHOLE_FIELDS, h, where, { defaults: WORMHOLE_DEFAULTS }) as Partial<WormholeSettings>;
}
