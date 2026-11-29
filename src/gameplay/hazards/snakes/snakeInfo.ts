/**
 * Wall snakes (gameplay/hazards/snakes/snakes.ts): the settings a world can tune, the limits each may take and their
 * defaults. Headless: the simulation, world validation and the editor all read this one table, so a new setting is
 * one more entry here (and its use). What stays fixed (the lunge's timing, the bite's reach from the snout) is SNAKE
 * in gameplay/config.ts.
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

export type SnakeNumberKey = {
  [K in keyof SnakeSettings]: SnakeSettings[K] extends number ? K : never;
}[keyof SnakeSettings];

export type SnakeColourKey = {
  [K in keyof SnakeSettings]: SnakeSettings[K] extends string ? K : never;
}[keyof SnakeSettings];

export interface SnakeField {
  readonly key: SnakeNumberKey;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

/** Every numeric setting with its limits, in the order the editor shows them. */
export const SNAKE_FIELDS: readonly SnakeField[] = [
  { key: 'waitMin', label: 'Wait between strikes (s, from)', min: 1, max: 30, step: 0.5 },
  { key: 'waitMax', label: 'Wait between strikes (s, to)', min: 1, max: 30, step: 0.5 },
  { key: 'warn', label: 'Warning (s)', min: 0.3, max: 2, step: 0.05 },
  { key: 'ramp', label: 'Difficulty ramp', min: 0, max: 2, step: 0.05 },
  { key: 'feint', label: 'Feint chance', min: 0, max: 1, step: 0.05 },
  { key: 'firstDelay', label: 'First-strike delay (s)', min: 0, max: 15, step: 0.5 },
  { key: 'shove', label: 'Bite shove', min: 0, max: 10, step: 0.25 },
  { key: 'slide', label: 'Slide in/out (s)', min: 0.5, max: 6, step: 0.1 },
  { key: 'size', label: 'Size', min: 0.6, max: 1.6, step: 0.05 },
  { key: 'volume', label: 'Volume', min: 0, max: 2, step: 0.05 },
];

/** Names for the settings that are not numbers (the numbers are named in SNAKE_FIELDS). */
export const SNAKE_LABELS: Record<Exclude<keyof SnakeSettings, SnakeNumberKey>, string> = {
  together: 'Strike together',
  backColor: 'Back colour',
  flankColor: 'Flank colour',
  bellyColor: 'Belly colour',
  markColor: 'Marking colour',
  rimColor: 'Marking edge colour',
  eyeColor: 'Eye colour',
  venomColor: 'Venom colour',
};

export const SNAKE_COLOURS: readonly SnakeColourKey[] = [
  'backColor',
  'flankColor',
  'bellyColor',
  'markColor',
  'rimColor',
  'eyeColor',
  'venomColor',
];

/**
 * How much shorter the waits and the warning are on a world's tenth level at Difficulty ramp 1 (a fraction of the
 * first level's); ramp 2 doubles the cut. Never cut below SNAKE_RAMP_FLOOR of the first level's.
 */
export const SNAKE_RAMP_WAIT = 0.38;
export const SNAKE_RAMP_WARN = 0.31;
export const SNAKE_RAMP_FLOOR = 0.25;

const COLOUR = /^#[0-9a-f]{6}$/i;

/**
 * Checks a world's snake settings (any subset of SnakeSettings; the rest are the defaults) and returns the ones
 * given. `where` names them in errors.
 */
export function validateSnakeSettings(h: Record<string, unknown>, where: string): Partial<SnakeSettings> {
  const out: Partial<SnakeSettings> = {};
  const numbers = out as Partial<Record<SnakeNumberKey, number>>;
  for (const field of SNAKE_FIELDS) {
    const v = h[field.key];
    if (v === undefined) continue;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < field.min || v > field.max)
      throw new Error(`${where}: ${field.label.toLowerCase()} must be ${field.min}-${field.max}.`);
    numbers[field.key] = v;
  }
  for (const key of SNAKE_COLOURS) {
    const v = h[key];
    if (v === undefined) continue;
    if (typeof v !== 'string' || !COLOUR.test(v)) throw new Error(`${where}: ${key} must be a #rrggbb colour.`);
    out[key] = v.toLowerCase();
  }
  if (h.together !== undefined) {
    if (typeof h.together !== 'boolean') throw new Error(`${where}: together must be true or false.`);
    out.together = h.together;
  }
  const merged = { ...SNAKE_DEFAULTS, ...out };
  if (merged.waitMin > merged.waitMax) throw new Error(`${where}: wait "from" is more than "to".`);
  return out;
}
