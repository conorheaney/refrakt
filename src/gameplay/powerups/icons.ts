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
    case PowerUpKind.Fire: // the ball alight, white-hot, its flames streaming out behind it
      return wrap(
        `<linearGradient id="${id}o" gradientUnits="userSpaceOnUse" x1="16" y1="50" x2="56" y2="8"><stop offset="0" stop-color="#ff8a24"/><stop offset="0.55" stop-color="#ff4d12"/><stop offset="1" stop-color="#d9200c"/></linearGradient>
         <linearGradient id="${id}m" gradientUnits="userSpaceOnUse" x1="16" y1="50" x2="48" y2="16"><stop offset="0" stop-color="#ffd865"/><stop offset="0.5" stop-color="#ffab33"/><stop offset="1" stop-color="#ff6a18"/></linearGradient>
         <radialGradient id="${id}b" cx="0.45" cy="0.45" r="0.55"><stop offset="0" stop-color="#ffffff"/><stop offset="0.55" stop-color="#fff6cf"/><stop offset="1" stop-color="#ffdf7a"/></radialGradient>`,
        `<path d="M8 31 C14 20 24 18 30 6 C33 13 32 17 30 21 C38 17 47 12 58 4 C54 13 52 19 45 26 C50 26 55 25 61 23 C55 32 46 37 42 47 C38 56 30 60 22 60 C11 60 3 52 4 41 C4 37 6 34 8 31 Z" fill="url(#${id}o)"/>
         <path d="M12 33 C18 25 25 24 30 16 C31 22 30 25 29 28 C36 25 42 20 49 14 C46 22 43 27 38 32 C43 32 46 31 51 30 C45 36 40 40 38 47 C35 54 29 57 22 57 C13 57 7 50 7 42 C7 39 9 36 12 33 Z" fill="url(#${id}m)"/>
         <circle cx="22" cy="43" r="12.5" fill="url(#${id}b)"/>`,
      );
    case PowerUpKind.Magnet: // the ring of light the paddle gets in play (MagnetView), rays drawn down into its middle
      return wrap(
        `<radialGradient id="${id}h"><stop offset="0.45" stop-color="#b04dff" stop-opacity="0.6"/><stop offset="1" stop-color="#8a2be8" stop-opacity="0"/></radialGradient>
         <radialGradient id="${id}r" gradientUnits="userSpaceOnUse" cx="32" cy="44" r="39"><stop offset="0" stop-color="#f6e8ff"/><stop offset="0.5" stop-color="#cf90ff" stop-opacity="0.9"/><stop offset="1" stop-color="#b04dff" stop-opacity="0"/></radialGradient>`,
        `<ellipse cx="32" cy="43" rx="32" ry="21" fill="url(#${id}h)"/>
         <g fill="none">
           <ellipse cx="32" cy="43" rx="26" ry="13.5" stroke="#a63cff" stroke-width="7"/>
           <ellipse cx="32" cy="43" rx="26" ry="13.5" stroke="#f0d9ff" stroke-width="2.8"/>
         </g>
         <path d="M32 44 L6 14 L14 8 Z M32 44 L28 3 L36 3 Z M32 44 L50 8 L58 14 Z" fill="url(#${id}r)"/>`,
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
    case PowerUpKind.Time: // hourglass, to tell it from Slow's stopwatch
      return wrap(
        lin('b', '#d2ffd9', '#1fa845') + lin('f', '#f4fff6', '#a5e8b4') + lin('s', '#5dff7a', '#12913a'),
        `<path d="M16 10 H48 C48 22 42 27 36 32 C42 37 48 42 48 54 H16 C16 42 22 37 28 32 C22 27 16 22 16 10 Z" fill="url(#${id}f)" stroke="#1fa845" stroke-width="2.5"/>
         <path d="M21 19 H43 C41 24 37 27 32 31 C27 27 23 24 21 19 Z M31 30 H33 V45 H31 Z M19.5 52 C20 46 26 43 32 41 C38 43 44 46 44.5 52 Z" fill="url(#${id}s)"/>
         <rect x="11" y="4" width="42" height="8" rx="3" fill="url(#${id}b)"/>
         <rect x="11" y="52" width="42" height="8" rx="3" fill="url(#${id}b)"/>
         <ellipse cx="25" cy="17" rx="8" ry="6" fill="url(#${id}g)"/>`,
      );
    case PowerUpKind.Life: // heart
      return wrap(
        lin('b', '#ffb3a6', '#f0453a'),
        `<path d="M32 56 C14 43 6 33 6 22 C6 13 13 7 21 7 C26 7 30 10 32 14 C34 10 38 7 43 7 C51 7 58 13 58 22 C58 33 50 43 32 56 Z" fill="url(#${id}b)" stroke="#ffd6cf" stroke-width="1.2"/>
         <ellipse cx="20" cy="19" rx="8" ry="6" fill="url(#${id}g)"/>`,
      );
  }
}
