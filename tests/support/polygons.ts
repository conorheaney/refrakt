import { nearestOnSegment, type Point } from '../../src/gameplay/arena/playAreas';

/** Whether `p` is inside a polygon, or on its edge. */
export function pointInPolygon(p: Point, points: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i],
      b = points[j];
    if (onEdge(p, a, b)) return true;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function onEdge(p: Point, a: Point, b: Point): boolean {
  const near = nearestOnSegment(p, a, b);
  return Math.hypot(p.x - near.x, p.y - near.y) < 1e-7;
}
