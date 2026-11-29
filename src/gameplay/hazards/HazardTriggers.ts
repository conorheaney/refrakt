import type { HazardCue, HazardCues, HazardSystem } from './hazards';

/**
 * Hands the world's ambience cycle to its hazards, as the world asks (`hazardCues`): World calls `cue` at each of
 * the cycle's three moments (AmbienceClock: its warning, action and exit pulses) and every hazard with a response
 * for that cue carries it out (scarabs swarm, wisps appear or dissolve). So the ambience never knows about hazards,
 * and hazards never know what made the cue. It is called directly, not through the event bus, so a hazard that
 * fails while responding stops the step instead of being logged and skipped.
 */
export class HazardTriggers {
  private cues: HazardCues = {};

  constructor(private readonly hazards: readonly HazardSystem[]) {}

  /** A level loads with these cues (undefined: none). Call before the hazards load, so they know what to wait for. */
  load(cues: HazardCues | undefined): void {
    this.cues = cues ?? {};
    for (const hazard of this.hazards) if (hazard.cueable) hazard.cues = { ...this.cues[hazard.cueable] };
  }

  /** The ambience cycle reached `cue`: each hazard responds as the world asks. */
  cue(cue: HazardCue): void {
    for (const hazard of this.hazards) {
      const response = hazard.cueable ? this.cues[hazard.cueable]?.[cue] : undefined;
      if (response) hazard.respond?.(response);
    }
  }
}
