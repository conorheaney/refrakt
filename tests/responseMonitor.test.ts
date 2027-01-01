import { expect, it } from 'vitest';
import { ResponseMonitor } from '../tools/difficulty/observe';

function correction(gap: number, moving: number, reachable = true) {
  const monitor = new ResponseMonitor();
  const sample = (t: number, paddle: number) =>
    monitor.observe({ x: 0, dx: 0.2, dy: t === 0 ? 1 : -1, time: t / 1000, paddle }, gap, 0.8, reachable);
  sample(0, -moving);
  sample(10, 0);
  for (let t = 30; t <= 210; t += 20) sample(t, 0);
  return sample(230, 0.25);
}

it('measures movement onset following a change that requires a correction', () => {
  expect(correction(5, 0)).toBe(220);
});
it('excludes anticipated, covered and unreachable returns', () => {
  expect(correction(5, 0.3)).toBeUndefined();
  expect(correction(1, 0)).toBeUndefined();
  expect(correction(5, 0, false)).toBeUndefined();
});
