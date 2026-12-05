import type { AmbienceInfo } from '../ambiences';

/** The specks' own colour, a cool starlight white (the backdrop's light tints them where it reaches them). */
export const STARDUST_COLOR = '#c8d4ff';

/** How far above and below its line stardust spreads (world units, on the paths' plane). */
export const STARDUST_SPREAD = 8;

/**
 * The solar wind (seconds): it rises over `rise` from the cycle's action, holds until its exit, then dies away over
 * `fall`.
 */
export const SOLAR_WIND = {
  rise: 1.8,
  fall: 3,
} as const;

/** What stardust is (gameplay/ambience/stardust/Stardust.ts is what it does): headless, for the simulation, validation and the editor. */
export const STARDUST: AmbienceInfo = {
  label: 'Stardust',
  paths: {
    min: 1,
    max: 4,
    depth: 0,
    noun: 'stardust line',
    hint: `Stardust drifts slowly along these lines, weightless, spread ${STARDUST_SPREAD} units above and below each. Draw one across the middle of the scene for stardust everywhere.`,
  },
  calm: [24, 40],
  // The dust glimmers as the wind comes, then a solar wind streams it across the scene with meteors flashing by.
  warning: [3, 5],
  action: [6, 9],
  options: [
    { key: 'color', label: 'Colour', kind: 'colour', default: STARDUST_COLOR },
    { key: 'density', label: 'Density', kind: 'number', min: 0.2, max: 1, step: 0.05, default: 0.7, percent: true },
  ],
  defaultPaths: () => [
    {
      points: [
        { x: -21, y: 2 },
        { x: 21, y: 2 },
      ],
    },
  ],
};
