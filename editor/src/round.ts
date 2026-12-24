/** Rounds a position or size to `places` decimals, so world files stay short and readable. */
export function round(n: number, places = 2): number {
  const scale = 10 ** places;
  return Math.round(n * scale) / scale;
}
