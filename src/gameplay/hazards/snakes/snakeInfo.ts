import { validateSettings, type SettingField } from '../../../engine/core/settings';

/**
 * Wall snakes (gameplay/hazards/snakes/snakes.ts): the settings a world can tune, the limits each may take and their
 * defaults. Headless: the simulation, world validation and the editor all read this one table (SNAKE_FIELDS, checked
 * and shown by engine/core/settings.ts), so a new setting is one more entry here (and its use). What stays fixed (the
 * lunge's timing, the bite's reach from the snout) is SNAKE in gameplay/config.ts.
 */

export interface SnakeSettings {
  /** Seconds a snake waits between strikes on a world's first level, picked between these. */
  waitMin: number;
  waitMax: number;
  /** Seconds of warning (rearing back) before each lunge on a world's first level: the player's dodge window. */
  warn: number;
  /** How much harder the world's later levels get (0: level ten is like level one; 1: the default ramp). */
  ramp: number;
  /** Chance (0-1) of warning and lunging anyway when the paddle is out of reach (a feint; it can still connect). */
  feint: number;
  /** Extra seconds before a level's first strike, on top of a normal wait. */
  firstDelay: number;
  /** How far a bite shoves the paddle towards the centre (world units; never past the centre). */
  shove: number;
  /** Whether several snakes may strike at once (otherwise one waits while another strikes). */
  together: boolean;
  /** Seconds to slide in from off the scene, or back out, when the ambience cycle cues them. */
  slide: number;
  /** Drawn size (1: as modelled). The bite's reach from the snout grows with it. */
  size: number;
  /** Skin colours as #rrggbb: the back, the flanks, the belly, the spine's diamonds and their rims. */
  backColor: string;
  flankColor: string;
  bellyColor: string;
  markColor: string;
  rimColor: string;
  /** Colour of the eyes' glow, and of the venom a bite sprays. */
  eyeColor: string;
  venomColor: string;
  /** Loudness of their sounds (1: as mixed). */
  volume: number;
}

export const SNAKE_DEFAULTS: Readonly<SnakeSettings> = {
  waitMin: 4,
  waitMax: 9,
  warn: 0.8,
  ramp: 1,
  feint: 0.3,
  firstDelay: 3,
  shove: 5,
  together: false,
  slide: 2.5,
  size: 1,
  backColor: '#2c4618',
  flankColor: '#608028',
  bellyColor: '#dacc8e',
  markColor: '#1a200c',
  rimColor: '#ccb83e',
  eyeColor: '#ffc81e',
  venomColor: '#6dff3a',
  volume: 1,
};

/** Every setting with its limits and name, in the order the editor shows them within each of its tabs. */
export const SNAKE_FIELDS = [
  {
    key: 'waitMin',
    label: 'Wait between strikes (s, from)',
    kind: 'number',
    min: 1,
    max: 30,
    step: 0.5,
    atMost: 'waitMax',
  },
  { key: 'waitMax', label: 'Wait between strikes (s, to)', kind: 'number', min: 1, max: 30, step: 0.5 },
  { key: 'warn', label: 'Warning (s)', kind: 'number', min: 0.3, max: 2, step: 0.05 },
  { key: 'ramp', label: 'Difficulty ramp', kind: 'number', min: 0, max: 2, step: 0.05 },
  { key: 'feint', label: 'Feint chance', kind: 'number', min: 0, max: 1, step: 0.05 },
  { key: 'firstDelay', label: 'First-strike delay (s)', kind: 'number', min: 0, max: 15, step: 0.5 },
  { key: 'shove', label: 'Bite shove', kind: 'number', min: 0, max: 10, step: 0.25 },
  { key: 'together', label: 'Strike together', kind: 'boolean' },
  { key: 'slide', label: 'Slide in/out (s)', kind: 'number', min: 0.5, max: 6, step: 0.1 },
  { key: 'size', label: 'Size', kind: 'number', min: 0.6, max: 1.6, step: 0.05 },
  { key: 'backColor', label: 'Back colour', kind: 'colour' },
  { key: 'flankColor', label: 'Flank colour', kind: 'colour' },
  { key: 'bellyColor', label: 'Belly colour', kind: 'colour' },
  { key: 'markColor', label: 'Marking colour', kind: 'colour' },
  { key: 'rimColor', label: 'Marking edge colour', kind: 'colour' },
  { key: 'eyeColor', label: 'Eye colour', kind: 'colour' },
  { key: 'venomColor', label: 'Venom colour', kind: 'colour' },
  { key: 'volume', label: 'Volume', kind: 'number', min: 0, max: 2, step: 0.05 },
] as const satisfies readonly (SettingField & { key: keyof SnakeSettings })[];

/**
 * How much shorter the waits and the warning are on a world's tenth level at Difficulty ramp 1 (a fraction of the
 * first level's); ramp 2 doubles the cut. Never cut below SNAKE_RAMP_FLOOR of the first level's.
 */
export const SNAKE_RAMP_WAIT = 0.38;
export const SNAKE_RAMP_WARN = 0.31;
export const SNAKE_RAMP_FLOOR = 0.25;

/**
 * Checks a world's snake settings (any subset of SnakeSettings; the rest are the defaults) and returns the ones
 * given. `where` names them in errors.
 */
export function validateSnakeSettings(h: Record<string, unknown>, where: string): Partial<SnakeSettings> {
  return validateSettings(SNAKE_FIELDS, h, where, { defaults: SNAKE_DEFAULTS }) as Partial<SnakeSettings>;
}
