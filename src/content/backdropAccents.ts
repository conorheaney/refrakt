/**
 * Backdrop accents: small living touches on things painted in a world's backdrop (a jungle flower breathing a
 * glow and shedding pollen), drawn over the painting without changing it (themes/scenery/BackdropAccentsView.ts). They
 * belong to the backdrop, so they go wherever the world's painting goes and nowhere else: unlike an ambience, which
 * any world can pick, an accent only means something on the artwork it was placed on.
 *
 * An accent is a named preset (ACCENT_PRESETS: "bloom", "flame") placed on the painting. A preset is made of
 * effects, each of a kind the accent layer draws (a glow with a rhythm; motes that rise, fall or drift), with its
 * own settings. Presets know nothing of any world: a world places them, and can give one its own colour or size.
 *
 * Headless data, in the shape a world file stores it (AuthoredWorld.accents), so the editor can place them later.
 * Until it does, a world can have them built in (BUILT_IN_ACCENTS, by world key); a world's own always win.
 */

/** How a glow's brightness moves. */
export const GLOW_RHYTHMS = ['steady', 'breathe', 'flicker', 'blink', 'twinkle'] as const;
export type GlowRhythm = (typeof GLOW_RHYTHMS)[number];

/** Which way motes go from where they start. */
export const MOTE_MOTIONS = ['rise', 'fall', 'drift'] as const;
export type MoteMotion = (typeof MOTE_MOTIONS)[number];

/** A soft glow over the painted thing, in the accent's colour. */
export interface GlowEffect {
  readonly kind: 'glow';
  /** steady; breathe (slow swell and fade); flicker (fire); blink (on and off, like a signal); twinkle (sparkles). */
  readonly rhythm: GlowRhythm;
  /** How bright at its brightest, 0-2 (1: standard). */
  readonly strength: number;
  /** How fast its rhythm goes, 0.1-4 (absent: 1, standard). */
  readonly speed?: number;
}

/** Little lights shed by the painted thing: pollen, embers, bubbles, fireflies. */
export interface MotesEffect {
  readonly kind: 'motes';
  readonly motion: MoteMotion;
  /** Their colour, #rrggbb (absent: the accent's). */
  readonly color?: string;
  /** How many are about at once, 1-24. */
  readonly count: number;
  /** How far they go in a life, 0.2-4 (1: standard). */
  readonly speed: number;
  /** How big, 0.3-3 (1: standard). */
  readonly size: number;
}

export type AccentEffect = GlowEffect | MotesEffect;

/** A kind of accent: what it looks like and does, wherever it is placed. */
export interface AccentPreset {
  /** Its name, as people see it. */
  readonly label: string;
  /** Its standard colour, #rrggbb (a placed accent can have its own). */
  readonly color: string;
  /** Its standard size, as a share of the painting's height (a placed accent can have its own). */
  readonly size: number;
  readonly effects: readonly AccentEffect[];
}

/** The accent library: every preset, by name. */
export const ACCENT_PRESETS = {
  bloom: {
    label: 'Bloom',
    color: '#ff2a3c',
    size: 0.075,
    effects: [
      { kind: 'glow', rhythm: 'breathe', strength: 1 },
      { kind: 'motes', motion: 'rise', color: '#ffb18e', count: 14, speed: 1, size: 1 },
    ],
  },
  flame: {
    label: 'Flame',
    color: '#ff8a3a',
    size: 0.08,
    effects: [
      { kind: 'glow', rhythm: 'flicker', strength: 1.3 },
      { kind: 'motes', motion: 'rise', color: '#ffc070', count: 10, speed: 1.8, size: 0.8 },
    ],
  },
  'power-core': {
    label: 'Power core',
    color: '#ff6a2a',
    size: 0.08,
    effects: [{ kind: 'glow', rhythm: 'breathe', strength: 1.1, speed: 1.6 }],
  },
  star: {
    label: 'Star',
    color: '#ffc46a',
    size: 0.11,
    effects: [{ kind: 'glow', rhythm: 'steady', strength: 1.2 }],
  },
  'signal-light': {
    label: 'Signal light',
    color: '#ff5a1e',
    size: 0.05,
    effects: [{ kind: 'glow', rhythm: 'blink', strength: 1.2 }],
  },
  crystal: {
    label: 'Crystal',
    color: '#00cdb4',
    size: 0.11,
    effects: [
      { kind: 'glow', rhythm: 'breathe', strength: 0.8, speed: 0.7 },
      { kind: 'motes', motion: 'rise', color: '#a8fff2', count: 12, speed: 1.6, size: 0.9 },
    ],
  },
  sparkle: {
    label: 'Sparkle',
    color: '#e8f4ff',
    size: 0.03,
    effects: [{ kind: 'glow', rhythm: 'twinkle', strength: 1.4 }],
  },
  fireflies: {
    label: 'Fireflies',
    color: '#d8ff6a',
    size: 0.12,
    effects: [{ kind: 'motes', motion: 'drift', count: 12, speed: 1, size: 1.2 }],
  },
} as const satisfies Record<string, AccentPreset>;

export type AccentPresetName = keyof typeof ACCENT_PRESETS;

/** A preset placed on a world's painting. */
export interface BackdropAccent {
  /** Which preset (ACCENT_PRESETS). */
  readonly preset: AccentPresetName;
  /** Where it is on the painting, as a share of its width and height (0, 0: top left; 1, 1: bottom right). */
  readonly x: number;
  readonly y: number;
  /** Its own size (share of the painting's height) or colour, if not the preset's. */
  readonly size?: number;
  readonly color?: string;
}

/** A placed accent with its preset's look filled in, as the accent layer draws it. */
export interface ResolvedAccent {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly color: string;
  readonly effects: readonly AccentEffect[];
}

/** Fills in what a placed accent takes from its preset. */
export function resolveAccent(accent: BackdropAccent): ResolvedAccent {
  const preset: AccentPreset = ACCENT_PRESETS[accent.preset];
  return {
    x: accent.x,
    y: accent.y,
    size: accent.size ?? preset.size,
    color: accent.color ?? preset.color,
    effects: preset.effects,
  };
}

/** Most accents a world can have (the accent layer's shaders are built for this many). */
export const MAX_ACCENTS = 8;

/** Accents worlds have without placing them, by world key (until the editor places them; see the file comment). */
export const BUILT_IN_ACCENTS: Readonly<Record<string, readonly BackdropAccent[]>> = {
  // The two power cores in the frame's pillars; and the five lamps along its top bar.
  'outer-space': [
    { preset: 'power-core', x: 0.065, y: 0.437 },
    { preset: 'power-core', x: 0.935, y: 0.437 },
    { preset: 'signal-light', x: 0.1713, y: 0.1633 },
    { preset: 'signal-light', x: 0.3278, y: 0.1639 },
    { preset: 'signal-light', x: 0.5019, y: 0.1628 },
    { preset: 'signal-light', x: 0.6725, y: 0.1622 },
    { preset: 'signal-light', x: 0.83, y: 0.1628 },
  ],
  // The crystals burning in the bowls on its two pillars.
  'sunken-citadel': [
    { preset: 'crystal', x: 0.09, y: 0.58 },
    { preset: 'crystal', x: 0.91, y: 0.58 },
  ],
  // Its four red bromeliads: two high in the corners, two low on the rocks either side.
  'jungle-ruins': [
    { preset: 'bloom', x: 0.086, y: 0.115 },
    { preset: 'bloom', x: 0.92, y: 0.11 },
    { preset: 'bloom', x: 0.03, y: 0.57 },
    { preset: 'bloom', x: 0.971, y: 0.57 },
  ],
};

/** A world's accents: its own if it has any, else any built in for it. */
export function accentsFor(key: string, own: readonly BackdropAccent[] | undefined): readonly BackdropAccent[] {
  return own ?? BUILT_IN_ACCENTS[key] ?? [];
}

const COLOUR = /^#[0-9a-f]{6}$/i;
const FIELDS = ['preset', 'x', 'y', 'size', 'color'] as const;

/** Checks a world file's accents and returns them as saved (colours in lower case); throws on anything invalid. */
export function validateAccents(value: unknown): BackdropAccent[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new Error('Invalid backdrop accents.');
  if (value.length > MAX_ACCENTS) throw new Error(`A world has at most ${MAX_ACCENTS} backdrop accents.`);
  return value.map((entry: unknown, i) => {
    const where = `Backdrop accent ${i + 1}`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`${where} is invalid.`);
    const a = entry as Record<string, unknown>;
    for (const key of Object.keys(a))
      if (!(FIELDS as readonly string[]).includes(key)) throw new Error(`${where} has no setting "${key}".`);
    if (typeof a.preset !== 'string' || !Object.hasOwn(ACCENT_PRESETS, a.preset))
      throw new Error(`${where}'s preset must be one of: ${Object.keys(ACCENT_PRESETS).join(', ')}.`);
    const share = (key: 'x' | 'y' | 'size', min: number, max: number): number => {
      const v = a[key];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max)
        throw new Error(`${where}'s ${key} must be between ${min} and ${max}.`);
      return v;
    };
    if (a.color !== undefined && (typeof a.color !== 'string' || !COLOUR.test(a.color)))
      throw new Error(`${where}'s colour must be a colour like #c4cfd4.`);
    const read: Record<string, unknown> = {
      preset: a.preset,
      x: share('x', 0, 1),
      y: share('y', 0, 1),
      size: a.size === undefined ? undefined : share('size', 0.005, 0.5),
      color: typeof a.color === 'string' ? a.color.toLowerCase() : undefined,
    };
    // In the order saved, without what was left out.
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(a)) if (read[key] !== undefined) out[key] = read[key];
    return out as unknown as BackdropAccent;
  });
}
