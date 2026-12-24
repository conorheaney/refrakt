import { validateSettings, type SettingField } from '../../../engine/core/settings';

/**
 * The kraken (gameplay/hazards/kraken/kraken.ts): its settings, the limits each may take and their defaults.
 * Headless: the simulation, world validation and the editor all read this one table (KRAKEN_FIELDS).
 */
export interface KrakenSettings {
  /** Seconds from one tentacle to the next during an attack, on a world's first level and its last. */
  gapFirst: number;
  gapLast: number;
  /** Seconds the floor boils where one is coming, on the first level and the last. */
  warnFirst: number;
  warnLast: number;
  /** Longest it holds the paddle, and how much sooner it lets go for each wrench the other way. */
  hold: number;
  wrench: number;
  /** On its own timer (not set off by the ambience cycle): seconds between attacks, picked between these. */
  everyMin: number;
  everyMax: number;
  /** Seconds an attack lasts when no cue ends it. */
  life: number;
  /** Drawn size of its tentacles (what they reach stays the same). */
  size: number;
  /** Colours, as #rrggbb: its back, its underside and suckers, and the lights along its flanks. */
  skinColor: string;
  bellyColor: string;
  glowColor: string;
  /** Brightness of those lights (0: unlit, 2: bold). */
  glow: number;
  /** Loudness (1: as mixed). */
  volume: number;
}

export const KRAKEN_DEFAULTS: Readonly<KrakenSettings> = {
  gapFirst: 3,
  gapLast: 1.6,
  warnFirst: 1.1,
  warnLast: 0.8,
  hold: 2.5,
  wrench: 0.25,
  everyMin: 12,
  everyMax: 20,
  life: 8,
  size: 1,
  skinColor: '#7b2d9b',
  bellyColor: '#a873b8',
  glowColor: '#54f0ff',
  glow: 1,
  volume: 1,
};

/** Every setting with its limits and name, in the order the editor shows them. */
export const KRAKEN_FIELDS = [
  { key: 'gapFirst', label: 'Between tentacles, level 1 (s)', kind: 'number', min: 0.8, max: 10, step: 0.1 },
  { key: 'gapLast', label: 'Between tentacles, last level (s)', kind: 'number', min: 0.8, max: 10, step: 0.1 },
  { key: 'warnFirst', label: 'Boils for, level 1 (s)', kind: 'number', min: 0.4, max: 3, step: 0.05 },
  { key: 'warnLast', label: 'Boils for, last level (s)', kind: 'number', min: 0.4, max: 3, step: 0.05 },
  { key: 'hold', label: 'Holds the paddle for (s)', kind: 'number', min: 0.3, max: 4, step: 0.1 },
  { key: 'wrench', label: 'Each wrench saves (s)', kind: 'number', min: 0, max: 1, step: 0.05 },
  { key: 'everyMin', label: 'Attacks every (s, from)', kind: 'number', min: 4, max: 120, step: 1, atMost: 'everyMax' },
  { key: 'everyMax', label: 'Attacks every (s, to)', kind: 'number', min: 4, max: 120, step: 1 },
  { key: 'life', label: 'Attacks for (s)', kind: 'number', min: 2, max: 60, step: 0.5 },
  { key: 'size', label: 'Size', kind: 'number', min: 0.7, max: 1.3, step: 0.05 },
  { key: 'skinColor', label: 'Skin colour', kind: 'colour' },
  { key: 'bellyColor', label: 'Underside colour', kind: 'colour' },
  { key: 'glowColor', label: 'Glow colour', kind: 'colour' },
  { key: 'glow', label: 'Glow', kind: 'number', min: 0, max: 2, step: 0.05 },
  { key: 'volume', label: 'Volume', kind: 'number', min: 0, max: 2, step: 0.05 },
] as const satisfies readonly (SettingField & { key: keyof KrakenSettings })[];

/** What stays fixed: a tentacle's feel, and its fit to the model. Times in seconds, distances in world units. */
export const KRAKEN = {
  /** With no cues: it stirs this long before it attacks. */
  stir: 3.2,
  /** Into an attack before the first tentacle's warning. */
  first: 0.15,
  /** Seconds until it looks again, when there was no room for the next one. */
  again: 0.35,
  /** Bursting up; reared, about to strike; coming down; lying where it struck; sinking away; flung back, wrenched off. */
  rise: 0.3,
  poise: 0.34,
  slam: 0.13,
  lie: 0.28,
  retreat: 0.6,
  recoil: 0.42,
  /** Most out at once. */
  most: 4,
  /** How far either side of its middle one catches the paddle, or touches the ball (beyond the ball's own radius). */
  reach: 0.45,
  /** How high above the floor it stands reared, and lies (once it has struck, or has hold). */
  height: 5.6,
  lying: 1.5,
  /** Nearest to the lane's ends, and to one another, that they come up. */
  edge: 1.6,
  apart: 2.4,
  /** How far beside where the ball will land one may come up: the paddle can always take the ball from the other side. */
  beside: [1.4, 2.6],
  /** How often one goes for where the ball will land rather than for where the paddle is heading. */
  cunning: 0.55,
  /** No tentacle comes down on the paddle for this long after one lets go. */
  mercy: 1.1,
  /** How far the player's steering must turn back to count as a wrench. */
  turn: 0.7,
  /** How far the held paddle can strain when first caught, and just before it comes free. */
  give: [0.85, 1.7],
  /** Wrenches that make its letting go the player's doing. */
  forced: 3,
} as const;

/** Checks a world's kraken settings (any subset; the rest are the defaults) and returns the ones given. */
export function validateKrakenSettings(h: Record<string, unknown>, where: string): Partial<KrakenSettings> {
  return validateSettings(KRAKEN_FIELDS, h, where, { defaults: KRAKEN_DEFAULTS }) as Partial<KrakenSettings>;
}
