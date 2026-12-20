export const TAU = Math.PI * 2;

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Frame-rate independent exponential smoothing towards a target. */
export function damp(current: number, target: number, rate: number, dt: number): number {
  return target + (current - target) * Math.exp(-rate * dt);
}

/** Eases in and out (Hermite): t clamped to 0..1, as GLSL's smoothstep(0, 1, t). */
export function smooth01(t: number): number {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  return k * k * (3 - 2 * k);
}

/** GLSL's smoothstep: 0 at or before `edge0`, 1 at or past `edge1`, easing in and out between. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  return smooth01((x - edge0) / (edge1 - edge0));
}

/** Fast at first, settling at the end (gentler than easeOutCubic). */
export function easeOutQuad(t: number): number {
  const u = 1 - t;
  return 1 - u * u;
}

export function easeOutCubic(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u;
}

export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = t - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}
