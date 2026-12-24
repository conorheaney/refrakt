import { MAX_PATH_RADIUS } from '../../engine/core/paths';

/** What a placed hazard's corner rounding may be (validation, shared by the hazards drawn as paths). */
export const RADIUS_RULE = `corner rounding must be 0-${MAX_PATH_RADIUS}.`;
export const okRadius = (v: unknown): boolean =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_PATH_RADIUS;
