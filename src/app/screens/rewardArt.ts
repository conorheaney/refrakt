import type { RewardSource } from '../rewards';

/**
 * The rewards panel's art, in the top bar's language: its outline, lit edge, sill and glass, the glint that runs round
 * it at the top bar's pace, and the colours of its rows. Pure, so the geometry and timing can be tested.
 */

/**
 * Each source of points has its colour on the rewards screen: its gem, its number and its share of the bar. The rows
 * run down the rainbow, red to indigo; the total, last, is violet (screens/rewards.css).
 */
export const REWARD_COLOURS: Readonly<Record<RewardSource, string>> = {
  bricks: '#ff4f5e',
  combo: '#ff9a3c',
  pickups: '#ffd93b',
  clear: '#4fe07a',
  time: '#3fa9ff',
  perfect: '#7f74ff',
};
/**
 * The top bar's glint (hud/hud.css: hud-glint, hud-glint-fade), in pixels and milliseconds, for the rewards panel's
 * to match: its lit edge is 1943 px long (the path in the HUD template); the glint, 60 of its 1000 path units, crosses
 * 1060 of them in the first 45% of each 8 s cycle, fading in over the first 5% and out from 38%.
 */
export const HUD_EDGE = 1943;
export const HUD_GLINT = {
  dash: Math.round((HUD_EDGE * 60) / 1000),
  /** Pixels a second. */
  speed: (HUD_EDGE * 1.06) / (0.45 * 8),
  period: 8000,
  fadeIn: 0.05 * 8000,
  fadeOut: (0.45 - 0.38) * 8000,
} as const;
/** How long after the count is done the rewards panel's first glint runs. */
export const REWARD_GLINT_DELAY = 3000;

/** The length of a closed outline, in its own units. */
export function perimeter(points: readonly [number, number][]): number {
  let length = 0;
  points.forEach(([x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length];
    length += Math.hypot(nx - x, ny - y);
  });
  return length;
}

/**
 * The rewards panel's outline, as points from its top-left: chamfered corners, and a bay at the foot (as the HUD's
 * score sits in its raised centre bay) that steps down at an angle on each side.
 */
export function rewardOutline(w: number, h: number): [number, number][] {
  const c = 22;
  const bay = 180;
  const step = 18;
  const run = 22;
  const body = h - step;
  return [
    [c, 0],
    [w - c, 0],
    [w, c],
    [w, body - c],
    [w - c, body],
    [w / 2 + bay + run, body],
    [w / 2 + bay, h],
    [w / 2 - bay, h],
    [w / 2 - bay - run, body],
    [c, body],
    [0, body - c],
    [0, c],
  ];
}

/**
 * The panel's art at `w` x `h`, in the top bar's language (.topbar-art): a dark tint and sheen over the blurred glass,
 * a lit cyan edge with its bloom and a glint that runs along it, and a glowing sill under the bay.
 */
export function rewardArt(w: number, h: number): string {
  const outline = rewardOutline(w, h);
  const d = `M${outline.map(([x, y]) => `${x} ${y}`).join(' L')} Z`;
  const sill = `M${w / 2 - 160} ${h} H${w / 2 + 160}`;
  return `
    <defs>
      <linearGradient id="rwPanel" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#04070e" stop-opacity="0.66"/>
        <stop offset="1" stop-color="#08111f" stop-opacity="0.6"/>
      </linearGradient>
      <linearGradient id="rwSheen" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#bfe9ff" stop-opacity="0.08"/>
        <stop offset="0.35" stop-color="#ffffff" stop-opacity="0"/>
        <stop offset="1" stop-color="#bfe9ff" stop-opacity="0.05"/>
      </linearGradient>
      <linearGradient id="rwEdge" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#9fe2ff" stop-opacity="0.75"/>
        <stop offset="0.5" stop-color="#6fd0ff" stop-opacity="0.35"/>
        <stop offset="1" stop-color="#9fe2ff" stop-opacity="0.75"/>
      </linearGradient>
      <linearGradient id="rwSill" gradientUnits="userSpaceOnUse" x1="${w / 2 - 160}" y1="0" x2="${w / 2 + 160}" y2="0">
        <stop offset="0" stop-color="#6fd0ff" stop-opacity="0.15"/>
        <stop offset="0.5" stop-color="#d4f3ff" stop-opacity="1"/>
        <stop offset="1" stop-color="#6fd0ff" stop-opacity="0.15"/>
      </linearGradient>
      <filter id="rwBloom" filterUnits="userSpaceOnUse" x="-60" y="-60" width="${w + 120}" height="${h + 120}"><feGaussianBlur stdDeviation="4"/></filter>
      <filter id="rwGlintBloom" filterUnits="userSpaceOnUse" x="-60" y="-60" width="${w + 120}" height="${h + 120}"><feGaussianBlur stdDeviation="3"/></filter>
    </defs>
    <path d="${d}" fill="url(#rwPanel)"/>
    <path d="${d}" fill="url(#rwSheen)"/>
    <g class="rw-edge">
      <path d="${d}" pathLength="1000" fill="none" stroke="url(#rwEdge)" stroke-width="5" filter="url(#rwBloom)"/>
      <path d="${d}" pathLength="1000" fill="none" stroke="url(#rwEdge)" stroke-width="1.5"/>
    </g>
    <g class="rw-glint" fill="none" stroke-linecap="round" opacity="0">
      <path d="${d}" stroke="#9fe2ff" stroke-width="8" filter="url(#rwGlintBloom)" stroke-dasharray="${HUD_GLINT.dash} 100000" stroke-dashoffset="${HUD_GLINT.dash}"/>
      <path d="${d}" stroke="#ffffff" stroke-width="2" stroke-dasharray="${HUD_GLINT.dash} 100000" stroke-dashoffset="${HUD_GLINT.dash}"/>
    </g>
    <g class="rw-sill">
      <path d="${sill}" stroke="url(#rwSill)" stroke-width="10" filter="url(#rwBloom)"/>
      <path d="${sill}" stroke="url(#rwSill)" stroke-width="2.5"/>
    </g>`;
}

/** Sparks thrown out when the level total slams in. */
export const REWARD_SPARKS = 18;

/**
 * The glint round a panel whose edge is `length` pixels long, at the top bar's pace: the same speed and length, once
 * every 8 s, the first a few seconds after the count is done. Keyframes for the glint group's opacity and for each
 * of its paths' dash offset, and the timing they share.
 */
export function rewardGlint(length: number): {
  fade: Keyframe[];
  sweep: Keyframe[];
  timing: KeyframeAnimationOptions;
} {
  const { dash, speed, period, fadeIn, fadeOut } = HUD_GLINT;
  const travel = Math.min(period, ((length + dash) / speed) * 1000);
  const at = (ms: number): number => Math.min(1, ms / period);
  return {
    fade: [
      { offset: 0, opacity: 0 },
      { offset: at(fadeIn), opacity: 0.9 },
      { offset: at(travel - fadeOut), opacity: 0.9 },
      { offset: at(travel), opacity: 0 },
      { offset: 1, opacity: 0 },
    ],
    sweep: [
      { offset: 0, strokeDashoffset: `${dash}`, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' },
      { offset: at(travel), strokeDashoffset: `${-length}` },
      { offset: 1, strokeDashoffset: `${-length}` },
    ],
    timing: { duration: period, delay: REWARD_GLINT_DELAY, iterations: Infinity, fill: 'backwards' },
  };
}
