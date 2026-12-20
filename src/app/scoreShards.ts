import { Random } from '../engine/core/Random';

type Point = { x: number; y: number };

/**
 * One piece of a shattered number: the triangle of it that it shows (percent of the number's box) and how it flies,
 * pixels a second out and up, radians a second turning and tumbling.
 */
export interface ShardCut {
  readonly corners: readonly [Point, Point, Point];
  readonly vx: number;
  readonly vy: number;
  readonly spin: number;
  readonly tumble: number;
}

/**
 * Splits a number `text` characters long along shared irregular cuts: columns of two triangles over two, every edge
 * shared by the pieces either side of it, so together they tile the whole box. The same `seed` cuts it the same way.
 */
export function shardCuts(length: number, seed: number): ShardCut[] {
  const rng = new Random(seed);
  const columns = Math.ceil(length * 1.35);
  const cuts: ShardCut[] = [];

  function triangle(a: Point, b: Point, c: Point): void {
    const x = (a.x + b.x + c.x) / 3;
    const y = (a.y + b.y + c.y) / 3;
    cuts.push({
      corners: [a, b, c],
      vx: (x - 50) * 3.6 + rng.range(-145, 145),
      vy: (y - 50) * 3 + rng.range(-165, 40),
      spin: rng.range(-6, 6),
      tumble: rng.range(2, 8),
    });
  }

  function edge(i: number): Point[] {
    const x = (jitter: number) => ((i + (i === 0 || i === columns ? 0 : rng.range(-jitter, jitter))) * 100) / columns;
    return [
      { x: x(0.35), y: 0 },
      { x: x(0.3), y: rng.range(32, 68) },
      { x: x(0.35), y: 100 },
    ];
  }

  let left = edge(0);
  for (let i = 1; i <= columns; i++) {
    const right = edge(i);
    for (let row = 0; row < 2; row++) {
      const [a, b] = rng.chance(0.5) ? [left, right] : [right, left];
      triangle(a[row], b[row], a[row + 1]);
      triangle(b[row], b[row + 1], a[row + 1]);
    }
    left = right;
  }
  return cuts;
}

/** The whole typeset number, including its punctuation, as shardCuts' pieces: each a copy clipped to its triangle,
 * turning about its own middle. Coordinates are percentages so the pieces stay aligned at any HUD scale. */
export function scoreShards(text: string, seed: number) {
  return shardCuts(text.length, seed).map(({ corners, vx, vy, spin, tumble }) => {
    const el = document.createElement('b');
    el.className = 'cc-mult loss-shard';
    el.textContent = text;
    el.style.clipPath = `polygon(${corners.map((p) => `${p.x}% ${p.y}%`).join(',')})`;
    const x = (corners[0].x + corners[1].x + corners[2].x) / 3;
    const y = (corners[0].y + corners[1].y + corners[2].y) / 3;
    el.style.transformOrigin = `${x}% ${y}%`;
    return { el, vx, vy, spin, tumble };
  });
}

/** A short outward impulse, then gravity. Even the highest piece clears a 1440px-tall stage. */
export function fallShards(pieces: ReturnType<typeof scoreShards>, t: number): void {
  for (const { el, vx, vy, spin, tumble } of pieces) {
    const y = vy * t + 1140 * t * t;
    el.style.transform = `translate(${vx * t}px, ${y}px) rotate(${spin * t}rad) rotateY(${tumble * t}rad)`;
  }
}
