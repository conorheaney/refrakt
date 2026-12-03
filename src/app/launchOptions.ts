/**
 * The game's URL flags, read once at boot (main.ts) and passed to Game and GameView, so nothing reads the URL
 * while the game runs and both can be built in tests.
 */
export interface LaunchOptions {
  /** `?level=N`: start a run on level N (1-based; checked against the campaign by Game). Practice and QA. */
  readonly level: number | null;
  /** `?autopilot`: the attract-mode AI plays a real run (HUD, scoring, lives). QA captures. */
  readonly autopilot: boolean;
  /**
   * `?editorPreview&stage=N`: the editor's test play. The world comes from session storage (main.ts) and a
   * run starts straight away on its level N (0-based; 0 when missing or invalid) and lasts that level only.
   */
  readonly editorPreview: { readonly stage: number } | null;
  /**
   * `?debug`: debug mode. Debug tools (app/debug/) are available, each with its own switch in the settings
   * screen: the performance readout. On by default under `npm run dev` (`?debug=0` turns it off there);
   * production builds need the flag.
   */
  readonly debug: boolean;
  /** `?debugArena`: draw the walls the ball bounces off over the scene (GameView). */
  readonly debugArena: boolean;
  /**
   * `?debugWisps`: the will-o'-the-wisp panel (app/WispDebugPanel.ts): force them on in any world, spawn and
   * remove them, draw their fields and tune their settings live.
   */
  readonly debugWisps: boolean;
  /**
   * `?debugLights`: an experiment (review 003 P1). Only the level's own ambience keeps its lights switched on; the
   * other ambiences' lights, dark but still shaded for every pixel, are switched off. Compare the debug readout's GPU
   * time with and without it.
   */
  readonly debugLights: boolean;
}

export const DEFAULT_LAUNCH_OPTIONS: LaunchOptions = {
  level: null,
  autopilot: false,
  editorPreview: null,
  debug: false,
  debugArena: false,
  debugWisps: false,
  debugLights: false,
};

/**
 * Reads the flags from a URL query string (`location.search`). Malformed numbers count as absent. `dev`: running
 * under the dev server (`import.meta.env.DEV`), where debug mode is on unless `?debug=0`.
 */
export function parseLaunchOptions(search: string, dev = false): LaunchOptions {
  const params = new URLSearchParams(search);
  const integer = (key: string): number | null => {
    const value = params.get(key);
    const n = value === null || value.trim() === '' ? Number.NaN : Number(value);
    return Number.isInteger(n) ? n : null;
  };
  const stage = integer('stage');
  return {
    level: integer('level'),
    autopilot: params.has('autopilot'),
    editorPreview: params.has('editorPreview') ? { stage: stage !== null && stage >= 0 ? stage : 0 } : null,
    debug: params.get('debug') === '0' ? false : dev || params.has('debug'),
    debugArena: params.has('debugArena'),
    debugWisps: params.has('debugWisps'),
    debugLights: params.has('debugLights'),
  };
}
