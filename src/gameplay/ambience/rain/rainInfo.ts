import type { AmbienceInfo } from '../ambiences';

/** The rain's tint as a new world has it. */
export const RAIN_COLOR = '#b8d4e6';
/** The heaviest the rain may be set, as a multiple of the usual fall (calm or storm). */
export const RAIN_HEAVIEST = 3;

/** What rain is (gameplay/ambience/rain/Rain.ts is what it does): headless, for the simulation, validation and the editor. */
export const RAIN: AmbienceInfo = {
  label: 'Rain',
  paths: {
    min: 1,
    max: 6,
    depth: 0,
    noun: 'rain line',
    hint: 'Rain falls from these lines and splashes on whatever is under them. Draw one along the top of the scene for rain everywhere, or under a gap in the roof for rain coming through it.',
  },
  calm: [18, 38],
  options: [
    { key: 'color', label: 'Colour', kind: 'colour', default: RAIN_COLOR },
    // How heavy it is between storms and at a storm's height (1: the usual fall): how many drops, how bright, how
    // often they splash and how loud the rain is. 0 between storms: dry until the warning.
    {
      key: 'calmRain',
      label: 'Calm rain',
      kind: 'number',
      min: 0,
      max: RAIN_HEAVIEST,
      step: 0.05,
      default: 1,
      percent: true,
      atMost: 'stormRain',
    },
    {
      key: 'stormRain',
      label: 'Storm rain',
      kind: 'number',
      min: 0,
      max: RAIN_HEAVIEST,
      step: 0.05,
      default: 1.8,
      percent: true,
    },
    // How aslant it falls between storms, and which way it blows (negative: to the left); a storm blows it further.
    {
      key: 'wind',
      label: 'Wind (− blows left)',
      kind: 'number',
      min: -1,
      max: 1,
      step: 0.05,
      default: -0.25,
      percent: true,
    },
    // The time between the storm's further strikes, after the one that starts it.
    {
      key: 'lightningMin',
      label: 'Lightning gap, shortest',
      kind: 'number',
      min: 1,
      max: 30,
      step: 0.5,
      default: 3.5,
      unit: 's',
      atMost: 'lightningMax',
    },
    {
      key: 'lightningMax',
      label: 'Lightning gap, longest',
      kind: 'number',
      min: 1,
      max: 30,
      step: 0.5,
      default: 7,
      unit: 's',
    },
  ],
  defaultPaths: () => [
    {
      points: [
        { x: -20, y: 12.3 },
        { x: 20, y: 12.3 },
      ],
    },
  ],
};
