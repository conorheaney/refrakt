import type { HazardCue, HazardCues, HazardSystem } from './hazards';

/**
 * Sets hazards off on cues from the rest of the game instead of their own timers, as the world asks
 * (`hazardCues`). World calls `cue` when something makes one (an ambience pulse: AmbienceClock's onPulse) and the
 * hazards waiting on it are triggered, so whatever makes the cue never knows about hazards, and hazards never know
 * what made it. It is called directly, not through the event bus, so a hazard that fails while triggering stops
 * the step instead of being logged and skipped. A new cue is one more entry in HAZARD_CUES (hazards.ts) and one
 * more call to `cue` where it happens.
 */
export class HazardTriggers {
  private cues: HazardCues = {};

  constructor(private readonly hazards: readonly HazardSystem[]) {}

  /** A level loads with these cues (undefined: none). Call before the hazards load, so they know to wait. */
  load(cues: HazardCues | undefined): void {
    this.cues = cues ?? {};
    for (const hazard of this.hazards) if (hazard.cueable) hazard.cued = this.cues[hazard.cueable] !== undefined;
  }

  /** Something that makes `cue` happened: the hazards waiting on it come out. */
  cue(cue: HazardCue): void {
    for (const hazard of this.hazards) if (hazard.cueable && this.cues[hazard.cueable] === cue) hazard.trigger?.();
  }
}
