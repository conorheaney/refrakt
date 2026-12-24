import type { WorldHazard } from './hazards';

/**
 * The three moments of the world's ambience cycle (gameplay/ambience/AmbienceClock.ts): its warning (a foghorn), its
 * action (the fog bank rolling in) and its exit (the bank thinning away), each the `warningPulse`, `actionPulse` and
 * `exitPulse` event. The ambience never knows what a hazard does with them.
 */
export const HAZARD_CUES = ['warning', 'action', 'exit'] as const;
export type HazardCue = (typeof HAZARD_CUES)[number];

/**
 * What each cueable hazard can do on a cue: wall snakes slide in from off the scene along their bodies, start
 * striking, or slide back out; scarabs swarm out of their nests; wisps appear, or dissolve away; wormholes start
 * to blink in and out, or stop; the kraken stirs, attacks, or withdraws.
 */
export const HAZARD_RESPONSES = {
  snakes: ['slideIn', 'strike', 'slideOut'],
  scarabs: ['swarm'],
  wisps: ['appear', 'dissolve'],
  wormholes: ['open', 'close'],
  kraken: ['stir', 'attack', 'withdraw'],
} as const satisfies Partial<Record<WorldHazard, readonly string[]>>;
/** Hazards that can respond to the world's ambience cycle instead of (or as well as) their own timer. */
export type CueableHazard = keyof typeof HAZARD_RESPONSES;
export const CUEABLE_HAZARDS = Object.keys(HAZARD_RESPONSES) as readonly CueableHazard[];
/** Something a hazard can do on a cue. */
export type HazardResponse = (typeof HAZARD_RESPONSES)[CueableHazard][number];

/** What one hazard does on each cue (a cue left out: nothing). */
export type CueResponses = Partial<Record<HazardCue, HazardResponse>>;
/**
 * Saved on the world (`hazardCues`): what each hazard does on each cue of the ambience cycle. A hazard that neither
 * appears nor swarms on a cue keeps its own timer.
 */
export type HazardCues = Partial<Record<CueableHazard, CueResponses>>;

/** Cues as older files saved them: one name for "comes with each pulse", now its first response on the action. */
const OLD_CUES = new Set(['pulse', 'storm']);

/** Checks a world's `hazardCues` (upgrading older files' `{ scarabs: 'pulse' }` to `{ scarabs: { action: 'swarm' } }`). */
export function validateHazardCues(value: unknown): HazardCues {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid hazard cues.');
  const cues: HazardCues = {};
  for (const [hazard, saved] of Object.entries(value)) {
    if (!(CUEABLE_HAZARDS as readonly string[]).includes(hazard))
      throw new Error(`Unsupported hazard to cue: ${hazard}.`);
    const responses: readonly string[] = HAZARD_RESPONSES[hazard as CueableHazard];
    if (typeof saved === 'string') {
      if (!OLD_CUES.has(saved)) throw new Error(`Unsupported hazard cue: ${saved}.`);
      cues[hazard as CueableHazard] = { action: responses[0] as HazardResponse };
      continue;
    }
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Invalid hazard cues.');
    const out: CueResponses = {};
    for (const [cue, response] of Object.entries(saved)) {
      if (!(HAZARD_CUES as readonly string[]).includes(cue)) throw new Error(`Unsupported hazard cue: ${cue}.`);
      if (typeof response !== 'string' || !responses.includes(response))
        throw new Error(`The ${hazard} can't do "${String(response)}" on a cue.`);
      out[cue as HazardCue] = response as HazardResponse;
    }
    if (Object.keys(out).length) cues[hazard as CueableHazard] = out;
  }
  return cues;
}

/** What one kind of hazard does on the ambience cycle's cues in the world being played (HazardTriggers sets it). */
export class CueSet {
  private set: CueResponses = {};
  /** Every response they ask for, worked out once when they are set (looked up every step). */
  private awaited: ReadonlySet<HazardResponse> = new Set();

  constructor(readonly hazard: CueableHazard) {}

  get responses(): CueResponses {
    return this.set;
  }

  load(responses: CueResponses = {}): void {
    this.set = { ...responses };
    this.awaited = new Set(Object.values(responses));
  }

  /** Whether some cue brings `response`, so the hazard is not to do it in its own time. */
  awaits(response: HazardResponse): boolean {
    return this.awaited.has(response);
  }
}
