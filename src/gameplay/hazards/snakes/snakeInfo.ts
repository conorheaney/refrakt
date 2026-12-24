import { okRadius, RADIUS_RULE } from '../placement';
import { validateSettings, type SettingField } from '../../../engine/core/settings';

/**
 * Wall snakes (gameplay/hazards/snakes/snakes.ts): the settings a world can tune, the limits each may take and their
 * defaults. Headless: the simulation, world validation and the editor all read this one table (SNAKE_FIELDS, checked
 * and shown by engine/core/settings.ts), so a new setting is one more entry here (and its use). What stays fixed (the
 * lunge's timing, the bite's reach from the snout) is SNAKE, below.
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

/**
 * Wall snakes (gameplay/hazards/snakes/snakes.ts). Each one waits in its den, rears back with a warning, lunges at where the
 * paddle was when the warning began, holds briefly and pulls back. Timers only run while the ball is in play. What a
 * world can tune (waits, warning, feints, the bite's shove, looks, sound) is SnakeSettings; this is what stays fixed: the lunge's feel and the bite's fit to the model.
 */
export const SNAKE = {
  strike: 0.12,
  hold: 0.28,
  retract: 0.45,
  /** How far back (as a fraction of the strike) the head rears during the warning. */
  rear: 0.16,
  /** Collision radius of the head. */
  headRadius: 0.45,
  /** Strike height above the paddle's centre. */
  aimLift: 0.15,
  /** Wait before trying again when the paddle is out of reach or another snake is busy. */
  retry: [0.8, 1.8],
  /**
   * For snakes cued by the ambience cycle (hazardCues): the wait before the first strike once they may strike
   * (instead of a full wait).
   */
  firstStrike: [0.4, 1.4],
} as const;

/** One placed snake, in a world's hazards. */
export interface SnakeDef {
  readonly kind: 'snake';
  /** The den: where the head rests. A den left of centre strikes rightwards, and vice versa. */
  readonly x: number;
  readonly y: number;
  /** Furthest the head can travel from the den, in world units. */
  readonly reach: number;
  /**
   * Optional resting pose, for looks only: points from the tail to just before the den that the body lies
   * along (e.g. draped over the scenery's rocks). On a strike the body slides forward along it. Without one
   * the snake rests coiled at the den.
   */
  readonly body?: readonly { readonly x: number; readonly y: number }[];
  /** How much the body's bends are rounded off (engine/core/paths.ts); 0 or absent: as given. */
  readonly radius?: number;
}

/** Checks a placed snake from a world file. */
export function validateSnake(h: Record<string, unknown>, where: string): SnakeDef {
  const limits: Record<string, [number, number]> = { x: [-25, 25], y: [-12, 12], reach: [1, 16] };
  for (const [key, [min, max]] of Object.entries(limits)) {
    const n = h[key];
    if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max)
      throw new Error(`${where}: invalid ${key}.`);
  }
  if (h.x === 0) throw new Error(`${where}: a snake's den must be left or right of centre.`);
  if (h.radius !== undefined && !okRadius(h.radius)) throw new Error(`${where}: ${RADIUS_RULE}`);
  const def: SnakeDef = {
    kind: 'snake',
    x: h.x as number,
    y: h.y as number,
    reach: h.reach as number,
    ...(h.radius ? { radius: h.radius as number } : {}),
  };
  if (h.body === undefined) return def;
  const ok = (p: unknown): p is { x: number; y: number } => {
    if (!p || typeof p !== 'object') return false;
    const { x, y } = p as Record<string, unknown>;
    return typeof x === 'number' && typeof y === 'number' && Math.abs(x) <= 40 && Math.abs(y) <= 20;
  };
  if (!Array.isArray(h.body) || h.body.length < 1 || h.body.length > 32 || !h.body.every(ok)) {
    throw new Error(`${where}: body must be 1-32 points with x and y.`);
  }
  return { ...def, body: h.body.map(({ x, y }) => ({ x, y })) };
}
