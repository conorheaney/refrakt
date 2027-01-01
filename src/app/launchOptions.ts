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
   * Adding `manualRun` starts a recorded world run at level 1 instead.
   */
  readonly editorPreview: { readonly stage: number; manualRun?: boolean } | null;
  /**
   * `?debug`: debug mode. Debug tools (app/debug/) are available, each with its own switch in the settings
   * screen: the performance readout. On by default under `npm run dev` (`?debug=0` turns it off there);
   * production builds need the flag.
   */
  readonly debug: boolean;
  /** `?debugArena`: draw the walls the ball bounces off over the scene (GameView). */
  readonly debugArena: boolean;
  /**
   * `?debugWisps`: the will-o'-the-wisp panel (app/debug/WispDebugPanel.ts): force them on in any world, spawn and
   * remove them, draw their fields and tune their settings live.
   */
  readonly debugWisps: boolean;
  /**
   * `?debugLights`: the light rig's free slots (engine/render/LightRig.ts) are switched off rather than left dark, so
   * the debug readout's GPU time with and without it shows what the lights no one is using cost (review 003 P1).
   */
  readonly debugLights: boolean;
  /** `?debugPower=magnet`: that lasting power-up (by its name in play) starts again whenever it is not running, to try it out. */
  readonly debugPower: string | null;
}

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
    editorPreview: params.has('editorPreview')
      ? params.has('manualRun')
        ? { stage: 0, manualRun: true }
        : { stage: stage !== null && stage >= 0 ? stage : 0 }
      : null,
    debug: params.get('debug') === '0' ? false : dev || params.has('debug'),
    debugArena: params.has('debugArena'),
    debugWisps: params.has('debugWisps'),
    debugLights: params.has('debugLights'),
    debugPower: params.get('debugPower')?.toUpperCase() || null,
  };
}
