/**
 * Backdrop accents: small living touches on things painted in a world's backdrop (a red jungle plant breathing a
 * glow and shedding pollen), drawn over the painting without changing it (themes/scenery/BackdropAccents.ts). They
 * belong to the backdrop, so they go wherever the world's painting goes and nowhere else: unlike an ambience, which
 * any world can pick, an accent only means something on the artwork it was placed on.
 *
 * Headless data, in the shape a world file stores it (AuthoredWorld.accents), so the editor can place them later.
 * Until it does, a world can have them built in (BUILT_IN_ACCENTS, by world key); a world's own always win.
 */

/** What an accent does. Each kind is drawn by the backdrop's accent layer. */
export interface BackdropAccent {
  /** Where it is on the painting, as a share of its width and height (0, 0: top left; 1, 1: bottom right). */
  readonly x: number;
  readonly y: number;
  /** How big the painted thing is, as a share of the painting's height (the glow's reach; where pollen comes from). */
  readonly size: number;
  /** Its colour, #rrggbb: the glow's, and the pollen's. */
  readonly color: string;
  /** Glows, slowly brightening and fading as if breathing. */
  readonly breathe?: boolean;
  /** Sheds a trickle of glowing pollen that drifts up and fades. */
  readonly pollen?: boolean;
}

/** Most accents a world can have (the accent layer's shader is built for this many). */
export const MAX_ACCENTS = 8;

/** Jungle Ruins' four red bromeliads: two high in the corners, two low on the rocks either side. */
const JUNGLE_PLANT = { size: 0.075, color: '#ff2a3c', breathe: true, pollen: true } as const;

/** Accents worlds have without placing them, by world key (until the editor places them; see the file comment). */
export const BUILT_IN_ACCENTS: Readonly<Record<string, readonly BackdropAccent[]>> = {
  'jungle-ruins': [
    { x: 0.086, y: 0.115, ...JUNGLE_PLANT },
    { x: 0.92, y: 0.11, ...JUNGLE_PLANT },
    { x: 0.03, y: 0.57, ...JUNGLE_PLANT },
    { x: 0.971, y: 0.57, ...JUNGLE_PLANT },
  ],
};

/** A world's accents: its own if it has any, else any built in for it. */
export function accentsFor(key: string, own: readonly BackdropAccent[] | undefined): readonly BackdropAccent[] {
  return own ?? BUILT_IN_ACCENTS[key] ?? [];
}

const COLOUR = /^#[0-9a-f]{6}$/i;

/** Checks a world file's accents and returns them as saved (colours in lower case); throws on anything invalid. */
export function validateAccents(value: unknown): BackdropAccent[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new Error('Invalid backdrop accents.');
  if (value.length > MAX_ACCENTS) throw new Error(`A world has at most ${MAX_ACCENTS} backdrop accents.`);
  return value.map((entry: unknown, i) => {
    const where = `Backdrop accent ${i + 1}`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`${where} is invalid.`);
    const a = entry as Record<string, unknown>;
    const share = (key: 'x' | 'y' | 'size', min: number, max: number): number => {
      const v = a[key];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max)
        throw new Error(`${where}'s ${key} must be between ${min} and ${max}.`);
      return v;
    };
    const flag = (key: 'breathe' | 'pollen'): boolean | undefined => {
      const v = a[key];
      if (v !== undefined && typeof v !== 'boolean') throw new Error(`${where}'s ${key} must be true or false.`);
      return v;
    };
    if (typeof a.color !== 'string' || !COLOUR.test(a.color))
      throw new Error(`${where}'s colour must be a colour like #c4cfd4.`);
    const accent: BackdropAccent = {
      x: share('x', 0, 1),
      y: share('y', 0, 1),
      size: share('size', 0.005, 0.5),
      color: a.color.toLowerCase(),
      breathe: flag('breathe'),
      pollen: flag('pollen'),
    };
    // In the order saved, without the effects left out.
    const out: Record<string, unknown> = {};
    for (const key of [...Object.keys(a), ...Object.keys(accent)])
      if (key in accent && accent[key as keyof BackdropAccent] !== undefined && !(key in out))
        out[key] = accent[key as keyof BackdropAccent];
    return out as unknown as BackdropAccent;
  });
}
