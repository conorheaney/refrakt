import type { PathPoint } from '../../src/engine/core/paths';

const gap = (a: PathPoint, b: PathPoint): number => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * A ball area's drain is one edge of its outline, by number (edge n runs from point n to the next). These say which
 * edge it is once a point is added or removed, so that it stays where it was.
 */

/** The drain's edge after a point was added: `points` as they are now, the new one at `index`. */
export function drainAfterInsert(points: readonly PathPoint[], drain: number, index: number): number {
  if (index <= drain) return drain + 1;
  if (index !== drain + 1) return drain;
  // The drain itself was split: it stays on the longer piece (a floor lowered or bent by a point added into it stays
  // the drain, not the short drop down to it).
  const at = points[index];
  return gap(at, points[(index + 1) % points.length]) > gap(points[drain], at) ? index : drain;
}

/** The drain's edge after the point at `index` was removed, leaving `count`. */
export function drainAfterRemove(count: number, drain: number, index: number): number {
  const last = count - 1;
  // Removing the first point joins the closing edge and the first edge into the new last edge.
  if (index === 0) return drain === 0 || drain > last ? last : drain - 1;
  return drain >= index ? drain - 1 : drain;
}
