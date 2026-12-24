import type { AmbienceInfo } from '../ambiences';

/** The light through the water: a pale aqua. */
export const UNDERSEA_COLOR = '#9ff5ea';

/** How far above and below its line the water's motes and bubbles spread (world units, on the paths' plane). */
export const UNDERSEA_SPREAD = 11;

/** The surge (seconds): how it swells on the cycle's action, and dies away after its exit. */
export const SURGE = { rise: 1.2, fall: 3 } as const;

/** What undersea is (gameplay/ambience/undersea/Undersea.ts is what it does): headless, for the simulation, validation and the editor. */
export const UNDERSEA: AmbienceInfo = {
  label: 'Undersea',
  paths: {
    min: 1,
    max: 4,
    depth: 0,
    noun: 'water line',
    hint: `Bubbles and motes fill the water ${UNDERSEA_SPREAD} units above and below these lines. Draw one across the middle of the scene for water everywhere.`,
  },
  calm: [10, 16],
  // The fish bolt as a surge comes, then it stirs the bubbles up and the light shimmers.
  warning: [3, 4.5],
  action: [7, 10],
  options: [
    { key: 'color', label: 'Light colour', kind: 'colour', default: UNDERSEA_COLOR },
    { key: 'density', label: 'Bubbles', kind: 'number', min: 0.2, max: 1, step: 0.05, default: 0.7, percent: true },
    { key: 'rays', label: 'Light shafts', kind: 'number', min: 0, max: 2, step: 0.05, default: 1, percent: true },
    { key: 'sun', label: 'Light comes from', kind: 'number', min: -30, max: 30, step: 1, default: -16 },
    { key: 'fish', label: 'Fish', kind: 'number', min: 0, max: 1, step: 0.05, default: 0.7, percent: true },
  ],
  defaultPaths: () => [
    {
      points: [
        { x: -21, y: 0 },
        { x: 21, y: 0 },
      ],
    },
  ],
};
