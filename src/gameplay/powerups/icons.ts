import { PowerUpKind } from '../types';

let uid = 0;

/**
 * Glossy, slightly 3D icons for the power-ups, drawn as self-contained
 * SVG (64 x 64 view box). Every call gets unique gradient ids so several
 * copies can live in the DOM at once, including hidden ones.
 */
export function iconSvg(kind: PowerUpKind): string {
  const id = `ri${uid++}`;
  const gloss = `<radialGradient id="${id}g" cx="0.35" cy="0.2" r="0.7"><stop offset="0" stop-color="#fff" stop-opacity="0.85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`;
  const wrap = (defs: string, body: string): string =>
    `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs>${gloss}${defs}</defs>${body}</svg>`;
  const lin = (name: string, a: string, b: string, x2 = 0, y2 = 1): string =>
    `<linearGradient id="${id}${name}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;

  switch (kind) {
    case PowerUpKind.Fire: // the ball as it looks alight in play (BallsView): white-hot, its glow and its trail
      return wrap(
        `<radialGradient id="${id}h"><stop offset="0.52" stop-color="#ff8a30"/><stop offset="0.7" stop-color="#ff5a18" stop-opacity="0.6"/><stop offset="1" stop-color="#ff3a08" stop-opacity="0"/></radialGradient>
         <radialGradient id="${id}b" cx="0.46" cy="0.42" r="0.58"><stop offset="0" stop-color="#fffbe6"/><stop offset="0.55" stop-color="#ffeab4"/><stop offset="0.85" stop-color="#ffc673"/><stop offset="1" stop-color="#ff9a3c"/></radialGradient>
         <linearGradient id="${id}t" gradientUnits="userSpaceOnUse" x1="30" y1="30" x2="62" y2="62"><stop offset="0.4" stop-color="#ffb055" stop-opacity="0.6"/><stop offset="1" stop-color="#ff5a14" stop-opacity="0"/></linearGradient>`,
        `<circle cx="30" cy="30" r="32" fill="url(#${id}h)"/>
         <path d="M41 21 L62 62 L21 41 Z" fill="url(#${id}t)"/>
         <circle cx="30" cy="30" r="18" fill="url(#${id}b)"/>`,
      );
    case PowerUpKind.Magnet: // the paddle in its ring of light, as in play (MagnetView): the ring's back is behind it
      return wrap(
        lin('t', '#ffffff', '#d3d6de') +
          lin('s', '#c3c8d4', '#8d94a6') +
          `<radialGradient id="${id}h"><stop offset="0.45" stop-color="#b04dff" stop-opacity="0.6"/><stop offset="1" stop-color="#8a2be8" stop-opacity="0"/></radialGradient>`,
        `<ellipse cx="32" cy="36" rx="32" ry="23" fill="url(#${id}h)"/>
         <g fill="none" stroke-linecap="round">
           <path d="M15 27 A27 15 0 1 0 49 27" stroke="#a63cff" stroke-width="7.5"/>
           <path d="M15 27 A27 15 0 1 0 49 27" stroke="#f0d9ff" stroke-width="3"/>
         </g>
         <path d="M18 19 L46 19 L52 28 L52 40 L48 44 L16 44 L12 40 L12 28 Z" fill="url(#${id}s)"/>
         <path d="M18 19 L46 19 L52 28 L48 31 L16 31 L12 28 Z" fill="url(#${id}t)"/>
         <rect x="17" y="34" width="30" height="7.5" rx="1.5" fill="#12141c"/>
         <rect x="24" y="36.6" width="16" height="2.4" rx="1.2" fill="#ff9d3c"/>`,
      );
    case PowerUpKind.Multi: // three balls flying apart, as one splits in play (BallPhysics.splitAll)
      return wrap(
        `<radialGradient id="${id}b" cx="0.4" cy="0.32" r="0.7"><stop offset="0" stop-color="#ffffff"/><stop offset="0.55" stop-color="#e9eef7"/><stop offset="1" stop-color="#93a3bf"/></radialGradient>
         <linearGradient id="${id}t" gradientUnits="userSpaceOnUse" x1="32" y1="60" x2="32" y2="20"><stop offset="0" stop-color="#2be0ff" stop-opacity="0.1"/><stop offset="1" stop-color="#2be0ff" stop-opacity="0.9"/></linearGradient>`,
        `<path d="M32 61 L4.5 29 L20 21 Z M32 61 L23 15 L41 15 Z M32 61 L44 21 L59.5 29 Z" fill="url(#${id}t)"/>
         ${[
           [12, 25],
           [32, 14],
           [52, 25],
         ]
           .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="10" fill="url(#${id}b)"/>`)
           .join('')}`,
      );
    case PowerUpKind.Slow: // stopwatch
      return wrap(
        lin('b', '#b8d4ff', '#3e63e0') + lin('f', '#ffffff', '#dbe6ff'),
        `<rect x="27" y="4" width="10" height="7" rx="2" fill="url(#${id}b)"/>
         <circle cx="32" cy="36" r="22" fill="url(#${id}b)"/>
         <circle cx="32" cy="36" r="16" fill="url(#${id}f)"/>
         <path d="M32 36 L32 24 M32 36 L41 41" stroke="#2c48b8" stroke-width="3.5" stroke-linecap="round"/>
         <circle cx="32" cy="36" r="2.5" fill="#2c48b8"/>
         <ellipse cx="25" cy="24" rx="9" ry="6" fill="url(#${id}g)"/>`,
      );
    case PowerUpKind.Shield:
      return wrap(
        lin('b', '#c4fff6', '#16b3b0') + lin('i', '#3fe0d0', '#0b6f7a'),
        `<path d="M32 4 L54 12 L54 30 C54 46 44 55 32 60 C20 55 10 46 10 30 L10 12 Z" fill="url(#${id}b)" stroke="#e8fffb" stroke-width="1.2"/>
         <path d="M32 12 L46 17 L46 30 C46 41 40 47 32 51 Z" fill="url(#${id}i)" opacity="0.8"/>
         <path d="M14 14 L32 7 L32 30 L14 30 Z" fill="url(#${id}g)"/>`,
      );
    case PowerUpKind.Life: // heart
      return wrap(
        lin('b', '#ffb3a6', '#f0453a'),
        `<path d="M32 56 C14 43 6 33 6 22 C6 13 13 7 21 7 C26 7 30 10 32 14 C34 10 38 7 43 7 C51 7 58 13 58 22 C58 33 50 43 32 56 Z" fill="url(#${id}b)" stroke="#ffd6cf" stroke-width="1.2"/>
         <ellipse cx="20" cy="19" rx="8" ry="6" fill="url(#${id}g)"/>`,
      );
  }
}
