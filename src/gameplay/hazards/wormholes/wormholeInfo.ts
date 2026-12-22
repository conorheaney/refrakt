import { validateSettings, type SettingField } from '../../../engine/core/settings';

/**
 * Wormholes (gameplay/hazards/wormholes/wormholes.ts): their settings, the limits each may take and their defaults.
 * Headless: the simulation, world validation and the editor all read this one table (WORMHOLE_FIELDS).
 */
export interface WormholeSettings {
  /** Radius of a wormhole (world units; the ball's is 0.5). */
  size: number;
  /** Seconds an entrance stays open, if it catches nothing. */
  stay: number;
  /** Seconds with none out between one and the next, picked between these. */
  gapMin: number;
  gapMax: number;
  /** An entrance never opens closer to a ball than this (world units), so there is a moment to steer clear. */
  clear: number;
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
  stay: 1.8,
  gapMin: 0.5,
  gapMax: 1.2,
  clear: 5,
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
  { key: 'stay', label: 'Entrance stays (s)', kind: 'number', min: 0.5, max: 10, step: 0.1 },
  { key: 'gapMin', label: 'Gap between (s, from)', kind: 'number', min: 0.1, max: 20, step: 0.1, atMost: 'gapMax' },
  { key: 'gapMax', label: 'Gap between (s, to)', kind: 'number', min: 0.1, max: 20, step: 0.1 },
  { key: 'everyMin', label: 'A spell every (s, from)', kind: 'number', min: 4, max: 120, step: 1, atMost: 'everyMax' },
  { key: 'everyMax', label: 'A spell every (s, to)', kind: 'number', min: 4, max: 120, step: 1 },
  { key: 'life', label: 'A spell lasts (s)', kind: 'number', min: 2, max: 60, step: 0.5 },
  { key: 'size', label: 'Radius', kind: 'number', min: 0.9, max: 2.2, step: 0.05 },
  { key: 'clear', label: 'Least distance from a ball', kind: 'number', min: 2, max: 10, step: 0.5 },
  { key: 'safeZone', label: 'Paddle safe zone', kind: 'number', min: 2, max: 10, step: 0.25 },
  { key: 'color', label: 'Swirl colour', kind: 'colour' },
  { key: 'rimColor', label: 'Rim colour', kind: 'colour' },
  { key: 'glow', label: 'Glow', kind: 'number', min: 0, max: 2, step: 0.05 },
  { key: 'volume', label: 'Volume', kind: 'number', min: 0, max: 2, step: 0.05 },
] as const satisfies readonly (SettingField & { key: keyof WormholeSettings })[];

/** Seconds one takes to snap open, and to shut. */
export const WORMHOLE_OPENING = 0.22;
export const WORMHOLE_CLOSING = 0.28;
/** Seconds a caught ball is gone between the entrance shutting and the exit opening. */
export const WORMHOLE_TRAVEL = 0.35;
/** Seconds an exit is open before it spits the ball out, and after, before it shuts. */
export const WORMHOLE_SPIT = 0.2;
export const WORMHOLE_LINGER = 0.25;
/** The part of the radius that takes a ball in (its centre), and that is kept clear of bricks and walls. */
export const WORMHOLE_BODY = 0.8;
/** The steepest a ball comes out downwards (its vertical part): steeper ones are turned shallower. */
export const WORMHOLE_DESCENT = 0.7;

/** Checks a world's wormhole settings (any subset; the rest are the defaults) and returns the ones given. */
export function validateWormholeSettings(h: Record<string, unknown>, where: string): Partial<WormholeSettings> {
  return validateSettings(WORMHOLE_FIELDS, h, where, { defaults: WORMHOLE_DEFAULTS }) as Partial<WormholeSettings>;
}
