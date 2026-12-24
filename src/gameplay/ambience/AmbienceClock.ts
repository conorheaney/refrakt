import type { EventBus } from '../../engine/core/EventBus';
import { lerp } from '../../engine/core/math';
import type { Random } from '../../engine/core/Random';
import type { GameEvents } from '../events';
import type { HazardCue } from '../hazards/hazardCues';
import type { AmbienceSettings, SecondsRange } from './settings';

/** By a world's last level, the calm between cycles is this much shorter than on its first. */
export const LAST_LEVEL_WAIT = 0.65;
/** A level's first cycle comes this far into an ordinary calm, so it is noticed early. */
export const FIRST_WAIT = 0.5;

/**
 * Runs the world's ambience cycle (part of the simulation, so it is deterministic; it counts only while the ball is in
 * play and pauses with the game). Each cycle has three pulses (AmbienceSettings):
 *
 *   warning pulse ──(warning s)──▶ action pulse ──(action s)──▶ exit pulse ──(calm s)──▶ warning pulse …
 *   (a foghorn)                    (a fog bank rolls in)         (it thins away)
 *
 * Each time is a range, and each cycle picks its own within it (from the ambience stream, so still deterministic).
 *
 * A warning of 0 skips the warning pulse (the action comes straight away); an action of 0 has the exit straight after
 * it. At each pulse it first calls `onCue` (World hands it to the hazards: gameplay/hazards/HazardTriggers.ts), then
 * announces it (`warningPulse`, `actionPulse`, `exitPulse`) for presentation: the view passes it to the ambience
 * itself (gameplay/ambience/Ambience.ts). The simulation is called directly rather than through the event bus, so an
 * error there is not swallowed by the bus's listener isolation and a step never carries on half-applied. The
 * ambience knows nothing of hazards. A lost life holds the cycle where it is; a new level starts it again in calm.
 */
export class AmbienceClock {
  private settings: AmbienceSettings | undefined;
  private difficulty = 0;
  /** Where the cycle is: calm (waiting for the next warning), warned (the action is coming) or in its action. */
  private phase: 'calm' | 'warned' | 'action' = 'calm';
  /** Seconds left of the calm (Infinity without ambience). */
  private untilWarning = Infinity;
  /** Seconds left of the warning, or of the action. */
  private untilNext = 0;

  constructor(
    private readonly rng: Random,
    private readonly events: EventBus<GameEvents>,
    private readonly onCue: (cue: HazardCue) => void = () => {},
  ) {}

  /**
   * A level loads with this ambience (undefined: none). `difficulty` is 0 on a world's first level, 1 on its
   * tenth.
   */
  load(settings: AmbienceSettings | undefined, difficulty: number): void {
    this.settings = settings;
    this.difficulty = Math.min(1, Math.max(0, difficulty));
    this.reset(true);
  }

  /**
   * A fresh calm (a level start, or a life lost). A new level starts the cycle again in calm; a lost life keeps a
   * warning or action under way (it carries on once the ball is back in play), so a warning is always followed by
   * its action and an action by its exit.
   */
  reset(firstOfLevel = false): void {
    if (firstOfLevel) this.phase = 'calm';
    this.untilWarning = this.settings ? this.wait() * (firstOfLevel ? FIRST_WAIT : 1) : Infinity;
  }

  /** Seconds of calm left before the next cycle begins. */
  get calmLeft(): number {
    return this.untilWarning;
  }

  /** `live`: the ball is in play (the cycle only moves on then). */
  update(dt: number, live: boolean): void {
    const settings = this.settings;
    if (!settings || !live) return;
    if (this.phase !== 'calm') {
      this.untilNext -= dt;
      if (this.untilNext > 0) return;
      if (this.phase === 'warned') this.act(settings);
      else this.exit(settings);
      return;
    }
    this.untilWarning -= dt;
    if (this.untilWarning > 0) return;
    this.untilWarning = this.wait();
    const warning = this.pick(settings.warning);
    if (warning > 0) {
      this.phase = 'warned';
      this.untilNext = warning;
      this.onCue('warning');
      this.events.emit('warningPulse', { kind: settings.kind, warning });
    } else this.act(settings);
  }

  private act(settings: AmbienceSettings): void {
    const action = this.pick(settings.action);
    this.phase = 'action';
    this.untilNext = action;
    this.onCue('action');
    this.events.emit('actionPulse', { kind: settings.kind, action });
    if (action <= 0) this.exit(settings);
  }

  /**
   * This cycle's time from a range: anywhere within it, so cycles vary. A range with equal ends is always that long
   * (drawing nothing from the stream, so a fixed cycle plays exactly as it always has).
   */
  private pick([shortest, longest]: SecondsRange): number {
    return shortest === longest ? shortest : this.rng.range(shortest, longest);
  }

  private exit(settings: AmbienceSettings): void {
    this.phase = 'calm';
    this.onCue('exit');
    this.events.emit('exitPulse', { kind: settings.kind });
  }

  private wait(): number {
    const [shortest, longest] = this.settings!.calm;
    const scale = lerp(1, LAST_LEVEL_WAIT, this.difficulty);
    return this.rng.range(shortest * scale, longest * scale);
  }
}
