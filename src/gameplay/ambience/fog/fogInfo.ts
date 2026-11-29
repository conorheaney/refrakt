import type { AmbienceInfo } from '../ambiences';

/** The fog's usual colour, a cool slate grey: moody rather than washed-out, still pale enough to read as fog. */
export const FOG_COLOR = '#a3b2bc';

/**
 * The most fog can veil of the scene (0-1) at its thickest: almost all of it, the bricks and ball barely showing.
 * Thickness is how much of the bricks, paddle and ball the fog in front of them veils on average.
 */
export const FOG_THICKEST = 0.97;

/** A pulse: a fog bank rolls in from one side, lingers and thins away again (seconds). */
export const BANK = {
  rise: 4,
  holdMin: 5,
  holdMax: 8,
  fall: 6,
  /** Seconds for the bank's leading edge to cross the scene. */
  sweep: 6.5,
} as const;

/** What fog is (gameplay/ambience/fog/Fog.ts is what it does): headless, for the simulation, validation and the editor. */
export const FOG: AmbienceInfo = {
  label: 'Fog',
  paths: {
    min: 1,
    max: 6,
    depth: 0,
    noun: 'fog line',
    hint: 'Fog fills the scene above these lines, creeping slowly up and drifting about over each one. Draw one along the floor for fog everywhere, or along a ledge for fog only above it.',
  },
  every: [26, 44],
  // The longest a bank can take: the next one (and its foghorn) only comes once it has cleared.
  pulseSeconds: BANK.rise + BANK.holdMax + BANK.fall,
  options: [
    { key: 'color', label: 'Colour', type: 'color', default: FOG_COLOR },
    // Between fog banks, and in a full one: from no fog at all to almost none of the scene showing. A new world's
    // fog is clear between banks, and a bank brings a light mist.
    {
      key: 'minThickness',
      label: 'Min thickness',
      type: 'range',
      min: 0,
      max: FOG_THICKEST,
      step: 0.01,
      default: 0,
      percent: true,
      atMost: 'maxThickness',
    },
    {
      key: 'maxThickness',
      label: 'Max thickness',
      type: 'range',
      min: 0,
      max: FOG_THICKEST,
      step: 0.01,
      default: 0.25,
      percent: true,
    },
  ],
  // Fog used to have one `thickness`, scaling its density (1: normal, which veiled 35% between banks and 65% in one).
  upgradeOptions: ({ thickness, ...rest }) => {
    if (typeof thickness !== 'number' || !Number.isFinite(thickness))
      return thickness === undefined ? rest : { thickness, ...rest };
    const veil = (normal: number) => Math.min(FOG_THICKEST, Math.round((1 - (1 - normal) ** thickness) * 100) / 100);
    return { minThickness: veil(0.35), maxThickness: veil(0.65), ...rest };
  },
  defaultPaths: () => [
    {
      points: [
        { x: -21, y: -10.4 },
        { x: 21, y: -10.4 },
      ],
    },
  ],
};
