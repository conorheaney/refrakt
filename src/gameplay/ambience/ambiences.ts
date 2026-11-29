import type { BallArea } from '../arena/playAreas';
import type { AmbiencePath } from './settings';
import { RAIN } from './rain/rainInfo';
import { SNOW } from './snow/snowInfo';
import { DUST } from './dust/dustInfo';
import { FOG } from './fog/fogInfo';

/**
 * What a kind of ambience is: its name, the paths it comes from and the settings a world starts with. Each ambience
 * declares this in a small file of its own beside its class (snow/snowInfo.ts beside snow/Snow.ts), kept apart so
 * the simulation and world validation can read it without loading three.js.
 */
export interface AmbienceInfo {
  /** Shown in the editor. */
  readonly label: string;
  readonly paths: {
    /** Fewest paths it can be played with, and most it takes. */
    readonly min: number;
    readonly max: number;
    /** Depth (z) of the plane its paths are drawn on: where it comes from in the scene. */
    readonly depth: number;
    /** What one path is called ("snow line"). */
    readonly noun: string;
    /** How to draw them, for the editor. */
    readonly hint: string;
  };
  /** Seconds between pulses a world starts with (AmbienceSettings.every). */
  readonly every: readonly [number, number];
  /**
   * How long a pulse lasts, seconds (a fog bank rolling in, lingering and clearing), for one that plays out over
   * time: the wait for the next one starts only after it, so a pulse never comes while the last is under way.
   * Absent: a moment (a gust, a lightning strike), and the wait starts at once.
   */
  readonly pulseSeconds?: number;
  /** The paths a world starts with when it picks this ambience (`ball` is its ball area). */
  defaultPaths(ball: BallArea): AmbiencePath[];
  /** Settings a world can give this ambience in the editor (its colour, how thick it is); none if absent. */
  readonly options?: readonly AmbienceOption[];
  /** Turns settings saved by an older version of this ambience into its current ones (before they are validated). */
  upgradeOptions?(saved: Record<string, unknown>): Record<string, unknown>;
}

/**
 * One setting of an ambience, saved by `key` in AmbienceSettings.options (absent: `default`). The editor shows a
 * colour picker or a slider for it.
 */
export type AmbienceOption =
  | { readonly key: string; readonly label: string; readonly type: 'color'; readonly default: string }
  | {
      readonly key: string;
      readonly label: string;
      readonly type: 'range';
      readonly min: number;
      readonly max: number;
      readonly step: number;
      readonly default: number;
      /** Shown as a percentage of 1 in the editor. */
      readonly percent?: boolean;
      /** The key of another range setting this one may not be above (a minimum's maximum). */
      readonly atMost?: string;
    };

/**
 * Every ambience a world can pick, by the name saved in world files (AmbienceSettings.kind). Its class, which does
 * everything it does, is listed under the same name in ambienceTypes.ts.
 */
export const AMBIENCES = {
  rain: RAIN,
  snow: SNOW,
  dust: DUST,
  fog: FOG,
} as const satisfies Record<string, AmbienceInfo>;

export type AmbienceKind = keyof typeof AMBIENCES;

export const AMBIENCE_KINDS = Object.keys(AMBIENCES) as AmbienceKind[];

export function isAmbienceKind(value: unknown): value is AmbienceKind {
  return typeof value === 'string' && Object.hasOwn(AMBIENCES, value);
}
