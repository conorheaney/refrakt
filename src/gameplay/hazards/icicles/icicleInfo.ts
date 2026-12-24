import { clamp } from '../../../engine/core/math';
import { roundedPath } from '../../../engine/core/paths';
import { Random } from '../../../engine/core/Random';
import type { HazardDef } from '../hazards';
import { okRadius, RADIUS_RULE } from '../placement';

/**
 * Falling icicles (gameplay/hazards/icicles/icicles.ts). Icicles hang from the arena ceiling; every so often the one nearest the
 * paddle glints and cracks (the warning), then drops straight down. One that lands on the paddle shatters
 * and sets it wobbling for `tiltTime` seconds, dipped first on the side it struck; after `pushDelay` it
 * shoves the paddle up to `push` units the other way. The ball knocks a hanging icicle loose
 * (it falls like a dropped one) and shatters one that is falling (scoring `score`); a shattered or fallen
 * icicle grows back over `regrow` seconds. Pairs are [first level
 * of the world, tenth level]. Timers only run while the ball is in play.
 */
export const ICICLE = {
  /** Extra wait before a level's first drop, on top of a normal wait. */
  firstDelay: 2.5,
  waitMin: [3.5, 1.8],
  waitMax: [7, 3.5],
  warn: [1, 0.65],
  /** Fall acceleration, world units per second squared. */
  gravity: 26,
  /** How far beyond the paddle's edges an icicle can be and still be chosen to drop. */
  aim: 2.5,
  /** Wait before trying again when no grown icicle is near the paddle or too many are falling. */
  retry: [0.6, 1.4],
  /** How many may be warning or falling at once. */
  maxFalling: [1, 2],
  regrow: [6, 3.5],
  /** Downward speed an icicle starts with when the ball knocks it off the ceiling. */
  knockSpeed: 1.5,
  /** Furthest a falling icicle's blow shoves the paddle (a hit right on its end). */
  push: 3.2,
  /** How quickly the shove plays out (fraction of the remaining distance per second). */
  pushRate: 5,
  /** Seconds into the wobble before the shove starts. */
  pushDelay: 0.12,
  /** Seconds the paddle wobbles after a blow. */
  tiltTime: 0.9,
  /** Half-width of an icicle's body, for the ball touching it (its root flares wider, in the lintel). */
  radius: 0.27,
} as const;

/** An icicle hanging from the ceiling at (x, y), `length` world units long (gameplay/hazards/icicles/icicles.ts). */
export interface IcicleDef {
  readonly kind: 'icicle';
  readonly x: number;
  readonly y: number;
  readonly length: number;
}

/**
 * A stretch of ceiling where icicles form: a line along the underside of the scenery (2-8 points, so it
 * can follow an arch). `count` icicles hang from it, spread along its length with a little jitter, each
 * between `minLength` and `maxLength` long. `seed` picks the jitter and lengths, so the same area always
 * grows the same icicles; change it to reshuffle them. `positions`, when set (one per icicle, 0 at the
 * line's first point to 1 at its last), pins each icicle to a hand-picked spot instead of the spacing.
 */
export interface IcicleAreaDef {
  readonly kind: 'icicles';
  readonly points: readonly { readonly x: number; readonly y: number }[];
  readonly count: number;
  readonly minLength: number;
  readonly maxLength: number;
  readonly seed: number;
  readonly positions?: readonly number[];
  /** How much the line's corners are rounded off (engine/core/paths.ts); 0 or absent: straight lines. */
  readonly radius?: number;
}

export const ICICLE_AREA_LIMITS = { points: [2, 8], count: [1, 16], length: [0.4, 3] } as const;

/** Expanded icicles per area, so an area keeps the same icicle objects (and so the same meshes). */
const expanded = new WeakMap<IcicleAreaDef, IcicleDef[]>();

/**
 * Where each of an area's icicles hangs along its line (0 at the first point, 1 at the last) and how long
 * it is. The lengths depend only on the seed, so pinning or sliding icicles never changes them.
 */
export function icicleAreaSlots(area: IcicleAreaDef): { at: number; length: number }[] {
  const rng = new Random(area.seed * 7919 + 17);
  const lo = Math.min(area.minLength, area.maxLength);
  const hi = Math.max(area.minLength, area.maxLength);
  const slots: { at: number; length: number }[] = [];
  for (let i = 0; i < area.count; i++) {
    // Evenly spaced slots, each nudged up to 30% of a slot either way, so the row never looks ruled.
    const spaced = (i + 0.5 + (rng.next() - 0.5) * 0.6) / area.count;
    const length = rng.range(lo, hi);
    slots.push({ at: area.positions?.[i] ?? spaced, length });
  }
  return slots;
}

/** The point `at` (0-1) of the way along a line of points, by distance. */
export function pointAlong(
  points: readonly { readonly x: number; readonly y: number }[],
  at: number,
): { x: number; y: number } {
  const lengths: number[] = [0];
  for (let i = 1; i < points.length; i++)
    lengths.push(lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  const d = clamp(at, 0, 1) * lengths[lengths.length - 1];
  let i = 1;
  while (i < points.length - 1 && lengths[i] < d) i++;
  const span = lengths[i] - lengths[i - 1];
  const t = span > 0 ? (d - lengths[i - 1]) / span : 0;
  return {
    x: points[i - 1].x + (points[i].x - points[i - 1].x) * t,
    y: points[i - 1].y + (points[i].y - points[i - 1].y) * t,
  };
}

/** The icicles an area grows (see IcicleAreaDef). */
export function icicleAreaIcicles(area: IcicleAreaDef): IcicleDef[] {
  const cached = expanded.get(area);
  if (cached) return cached;
  // Along the line as drawn: its corners rounded off.
  const line = roundedPath(area.points, false, area.radius ?? 0);
  const icicles: IcicleDef[] = icicleAreaSlots(area).map(({ at, length }) => {
    const p = pointAlong(line, at);
    return { kind: 'icicle', x: p.x, y: p.y, length };
  });
  expanded.set(area, icicles);
  return icicles;
}

/** Every icicle in a world: those placed one by one and those grown by icicle areas. */
export function worldIcicles(defs: readonly HazardDef[] | undefined): IcicleDef[] {
  const out: IcicleDef[] = [];
  for (const def of defs ?? []) {
    if (def.kind === 'icicle') out.push(def);
    else if (def.kind === 'icicles') out.push(...icicleAreaIcicles(def));
  }
  return out;
}

/** Checks an icicle from a world file. */
export function validateIcicle(h: Record<string, unknown>, where: string): IcicleDef {
  const limits: Record<string, [number, number]> = { x: [-25, 25], y: [-12, 14], length: [0.4, 3] };
  for (const [key, [min, max]] of Object.entries(limits)) {
    const n = h[key];
    if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max)
      throw new Error(`${where}: invalid ${key}.`);
  }
  return { kind: 'icicle', x: h.x as number, y: h.y as number, length: h.length as number };
}

/** Checks an icicle area from a world file. */
export function validateIcicleArea(h: Record<string, unknown>, where: string): IcicleAreaDef {
  const [minPoints, maxPoints] = ICICLE_AREA_LIMITS.points;
  const ok = (p: unknown): p is { x: number; y: number } => {
    if (!p || typeof p !== 'object') return false;
    const { x, y } = p as Record<string, unknown>;
    return (
      typeof x === 'number' &&
      typeof y === 'number' &&
      Number.isFinite(x) &&
      Number.isFinite(y) &&
      Math.abs(x) <= 25 &&
      y >= -12 &&
      y <= 14
    );
  };
  if (!Array.isArray(h.points) || h.points.length < minPoints || h.points.length > maxPoints || !h.points.every(ok)) {
    throw new Error(`${where}: an icicle area needs ${minPoints}-${maxPoints} points within the arena.`);
  }
  const count = h.count;
  if (
    typeof count !== 'number' ||
    !Number.isInteger(count) ||
    count < ICICLE_AREA_LIMITS.count[0] ||
    count > ICICLE_AREA_LIMITS.count[1]
  ) {
    throw new Error(
      `${where}: an icicle area holds ${ICICLE_AREA_LIMITS.count[0]}-${ICICLE_AREA_LIMITS.count[1]} icicles.`,
    );
  }
  for (const key of ['minLength', 'maxLength']) {
    const n = h[key];
    if (
      typeof n !== 'number' ||
      !Number.isFinite(n) ||
      n < ICICLE_AREA_LIMITS.length[0] ||
      n > ICICLE_AREA_LIMITS.length[1]
    )
      throw new Error(`${where}: invalid ${key}.`);
  }
  if (typeof h.seed !== 'number' || !Number.isInteger(h.seed) || h.seed < 0 || h.seed > 1e9)
    throw new Error(`${where}: invalid seed.`);
  if (h.radius !== undefined && !okRadius(h.radius)) throw new Error(`${where}: ${RADIUS_RULE}`);
  const positions = h.positions;
  if (
    positions !== undefined &&
    (!Array.isArray(positions) ||
      positions.length !== count ||
      !positions.every((p) => typeof p === 'number' && Number.isFinite(p) && p >= 0 && p <= 1))
  ) {
    throw new Error(`${where}: icicle positions must be one number from 0 to 1 per icicle.`);
  }
  return {
    kind: 'icicles',
    points: h.points.map(({ x, y }) => ({ x, y })),
    count,
    minLength: h.minLength as number,
    maxLength: h.maxLength as number,
    seed: h.seed,
    ...(positions ? { positions: [...positions] as number[] } : {}),
    ...(h.radius ? { radius: h.radius as number } : {}),
  };
}
