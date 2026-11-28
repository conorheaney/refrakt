/**
 * Will-o'-the-wisps (gameplay/hazards/wisps/wisps.ts): their settings, the limits each may take and their defaults.
 * Headless: the simulation, world validation, the editor and the debug panel all read this one table, so a new
 * setting is one more entry in WISP_FIELDS (and its use).
 */

/** Wisps out at once can never exceed this, whatever the settings. */
export const MAX_WISPS = 5;

/** How the wisps look; 'low' and 'medium' draw fewer tails and noise octaves, and shed fewer motes. */
export const WISP_QUALITIES = ['low', 'medium', 'high'] as const;
export type WispQuality = (typeof WISP_QUALITIES)[number];

export interface WispSettings {
  /** Wisps in each wave: from `countMin` to `countMax` (more of them on a world's later levels). */
  countMin: number;
  countMax: number;
  /** Drawn size (1: the bell about two ball widths across, its longest tail about five units). Looks only. */
  size: number;
  /** Colour of the white-hot core, and of the translucent bell and its tails (`bodyColor`), as #rrggbb. */
  coreColor: string;
  bodyColor: string;
  /** Brightness of the core and its glow (0: barely there, 2: blazing). */
  glow: number;
  /** Seconds from one wave's arrival to the next, picked between these. */
  everyMin: number;
  everyMax: number;
  /** Seconds each wisp stays once it has materialised (give or take a fifth), before it dissolves. */
  life: number;
  /** Seconds with no wisps out at all before another wave may come. */
  cooldown: number;
  /** How fast they drift (world units per second), and how restlessly they turn (0: lazy arcs, 1: flitting). */
  speed: number;
  turbulence: number;
  /** Reach of each wisp's pull (world units), and how hard it turns the ball at the heart of it (radians/second). */
  radius: number;
  strength: number;
  /** The most one wisp may turn the ball in one pass through its field (radians), so it can never hold it in orbit. */
  maxDeflection: number;
  /** Height above the paddle's top (world units) inside which no wisp pulls the ball, and no wisp drifts. */
  safeZone: number;
  /**
   * How far back into the scene they roam (0: always at the play; 1: up to WISP_DEPTH back), growing smaller and
   * hazier with distance. Deep in the scene a wisp does not pull the ball.
   */
  depth: number;
  /** Loudness of their sounds (1: as mixed). */
  volume: number;
  quality: WispQuality;
  /** How much harder the world's later levels get (0: level ten is like level one; 1: the default ramp). */
  ramp: number;
}

export const WISP_DEFAULTS: Readonly<WispSettings> = {
  countMin: 1,
  countMax: 3,
  size: 1,
  coreColor: '#e6fdff',
  bodyColor: '#7fe3ff',
  glow: 1,
  everyMin: 16,
  everyMax: 24,
  life: 11,
  cooldown: 4,
  speed: 1.2,
  turbulence: 0.5,
  radius: 5.5,
  strength: 3.2,
  maxDeflection: 1.2,
  safeZone: 5,
  depth: 1,
  volume: 1,
  quality: 'high',
  ramp: 1,
};

export type WispNumberKey = {
  [K in keyof WispSettings]: WispSettings[K] extends number ? K : never;
}[keyof WispSettings];

export interface WispField {
  readonly key: WispNumberKey;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  /** Whole numbers only. */
  readonly integer?: boolean;
}

/** Every numeric setting with its limits, in the order the editor and debug panel show them. */
export const WISP_FIELDS: readonly WispField[] = [
  { key: 'countMin', label: 'Fewest per wave', min: 1, max: MAX_WISPS, step: 1, integer: true },
  { key: 'countMax', label: 'Most per wave', min: 1, max: MAX_WISPS, step: 1, integer: true },
  { key: 'everyMin', label: 'Waves every (s, from)', min: 4, max: 120, step: 1 },
  { key: 'everyMax', label: 'Waves every (s, to)', min: 4, max: 120, step: 1 },
  { key: 'life', label: 'Lifetime (s)', min: 3, max: 60, step: 0.5 },
  { key: 'cooldown', label: 'Cooldown (s)', min: 0, max: 60, step: 0.5 },
  { key: 'speed', label: 'Drift speed', min: 0, max: 5, step: 0.1 },
  { key: 'turbulence', label: 'Turbulence', min: 0, max: 1, step: 0.05 },
  { key: 'radius', label: 'Pull radius', min: 1.5, max: 9, step: 0.1 },
  { key: 'strength', label: 'Pull strength (rad/s)', min: 0, max: 6, step: 0.05 },
  { key: 'maxDeflection', label: 'Most turn per pass (rad)', min: 0.05, max: 1.5, step: 0.05 },
  { key: 'safeZone', label: 'Paddle safe zone', min: 2, max: 12, step: 0.25 },
  { key: 'depth', label: 'Depth roaming', min: 0, max: 1, step: 0.05 },
  { key: 'size', label: 'Size', min: 0.5, max: 2, step: 0.05 },
  { key: 'glow', label: 'Glow', min: 0, max: 2, step: 0.05 },
  { key: 'volume', label: 'Volume', min: 0, max: 2, step: 0.05 },
  { key: 'ramp', label: 'Difficulty ramp', min: 0, max: 2, step: 0.05 },
];

/** Seconds a wisp takes to emerge from the fog, and to dissolve at the end of its life. */
export const WISP_MATERIALISE = 2.6;
export const WISP_DISSOLVE = 2.2;
/**
 * A wisp swims in strokes: every stroke its bell contracts and it surges on (its drift WISP_STROKE_SURGE faster at
 * the peak, as much slower between, so on average it goes as it drifts), and a swish runs down its tails. Radians
 * per second (about one stroke every 2.2 s), a little quicker while it pulls.
 */
export const WISP_STROKE_RATE = 2.85;
/**
 * The farthest back into the scene a wisp roams at full depth roaming (world units behind the play), and the depths
 * over which its pull fades out (full in front of WISP_NEAR, none behind WISP_FAR).
 */
export const WISP_DEPTH = 16;
export const WISP_NEAR = 1;
export const WISP_FAR = 4;
export const WISP_STROKE_SURGE = 0.35;
/** Seconds after a level starts (or a life is lost) before the first wave can come, on top of a normal wait. */
export const WISP_FIRST_DELAY = 4;

const COLOUR = /^#[0-9a-f]{6}$/i;

/**
 * Checks a world's wisp settings (any subset of WispSettings; the rest are the defaults) and returns the ones
 * given. `where` names them in errors.
 */
export function validateWispSettings(h: Record<string, unknown>, where: string): Partial<WispSettings> {
  const out: Partial<WispSettings> = {};
  const numbers = out as Partial<Record<WispNumberKey, number>>;
  for (const field of WISP_FIELDS) {
    const v = h[field.key];
    if (v === undefined) continue;
    if (
      typeof v !== 'number' ||
      !Number.isFinite(v) ||
      v < field.min ||
      v > field.max ||
      (field.integer && !Number.isInteger(v))
    )
      throw new Error(`${where}: ${field.label.toLowerCase()} must be ${field.min}-${field.max}.`);
    numbers[field.key] = v;
  }
  // Worlds saved before the wisps became bells called the body colour `flameColor`.
  const colours: Record<string, unknown> = { ...h, bodyColor: h.bodyColor ?? h.flameColor };
  for (const key of ['coreColor', 'bodyColor'] as const) {
    const v = colours[key];
    if (v === undefined) continue;
    if (typeof v !== 'string' || !COLOUR.test(v)) throw new Error(`${where}: ${key} must be a #rrggbb colour.`);
    out[key] = v.toLowerCase();
  }
  if (h.quality !== undefined) {
    if (!(WISP_QUALITIES as readonly unknown[]).includes(h.quality))
      throw new Error(`${where}: quality must be one of ${WISP_QUALITIES.join(', ')}.`);
    out.quality = h.quality as WispQuality;
  }
  const merged = { ...WISP_DEFAULTS, ...out };
  if (merged.countMin > merged.countMax) throw new Error(`${where}: fewest per wave is more than most per wave.`);
  if (merged.everyMin > merged.everyMax) throw new Error(`${where}: waves every "from" is more than "to".`);
  return out;
}
