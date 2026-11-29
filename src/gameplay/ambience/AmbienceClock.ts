import type { EventBus } from '../../engine/core/EventBus';
import { lerp } from '../../engine/core/math';
import type { Random } from '../../engine/core/Random';
import type { GameEvents } from '../events';
import { AMBIENCES } from './ambiences';
import type { AmbienceSettings } from './settings';

/** By a world's last level, pulses come this much sooner than on its first. */
const LAST_LEVEL_WAIT = 0.65;
/** A level's first pulse comes this far into an ordinary wait, so it is noticed early. */
const FIRST_WAIT = 0.5;

/**
 * Decides when the world's ambience pulses (part of the simulation, so it is deterministic, waits while the ball
 * is out of play and pauses with the game). With a warning (AmbienceSettings.lead), each pulse is announced first
 * (`ambienceWarning`: the foghorn) and comes `lead` seconds later. The wait for the next one starts once a pulse has
 * played out (AmbienceInfo.pulseSeconds: a fog bank clearing), so pulses never overlap. Each
 * pulse it first calls `onPulse`, for what the simulation does with
 * a pulse (World sets off the hazards cued by it, gameplay/hazards/HazardTriggers.ts), then announces
 * `ambiencePulse` for presentation: the view passes it to the ambience itself (gameplay/ambience/Ambience.ts).
 * The simulation is called directly rather than through the event bus, so an error there is not swallowed by the
 * bus's listener isolation and a step never carries on half-applied. The ambience knows nothing of hazards.
 */
export class AmbienceClock {
  private settings: AmbienceSettings | undefined;
  private difficulty = 0;
  /** Seconds until the next pulse, or its warning (Infinity without ambience). */
  private untilPulse = Infinity;
  /** Seconds from a warning until its pulse arrives (Infinity when none is on its way). */
  private untilArrival = Infinity;
  /** Seconds until the last pulse has played out (AmbienceInfo.pulseSeconds); the next wait starts after. */
  private untilQuiet = 0;

  constructor(
    private readonly rng: Random,
    private readonly events: EventBus<GameEvents>,
    private readonly onPulse: () => void = () => {},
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
   * A fresh wait (a level start, or a life lost). A pulse already announced is called off with the level, but kept
   * through a lost life: it comes once the ball is back in play, so a warning is always followed by its pulse.
   */
  reset(firstOfLevel = false): void {
    if (firstOfLevel) {
      this.untilArrival = Infinity;
      this.untilQuiet = 0;
    }
    this.untilPulse = this.settings ? this.wait() * (firstOfLevel ? FIRST_WAIT : 1) : Infinity;
  }

  /** Seconds until the next pulse. */
  get untilNext(): number {
    return this.untilPulse;
  }

  /** `live`: the ball is in play (the wait only counts down then). */
  update(dt: number, live: boolean): void {
    const settings = this.settings;
    if (!settings || !live) return;
    if (this.untilArrival !== Infinity) {
      // Warned: the pulse arrives when its lead runs out; the next wait starts after it.
      this.untilArrival -= dt;
      if (this.untilArrival <= 0) {
        this.untilArrival = Infinity;
        this.arrive(settings);
      }
      return;
    }
    if (this.untilQuiet > 0) {
      this.untilQuiet -= dt;
      return;
    }
    this.untilPulse -= dt;
    if (this.untilPulse > 0) return;
    this.untilPulse = this.wait();
    const lead = settings.lead ?? 0;
    if (lead > 0) {
      this.untilArrival = lead;
      this.events.emit('ambienceWarning', { kind: settings.kind, lead });
    } else this.arrive(settings);
  }

  private arrive(settings: AmbienceSettings): void {
    // The next wait starts once this pulse has played out (a fog bank clearing).
    this.untilQuiet = AMBIENCES[settings.kind].pulseSeconds ?? 0;
    this.onPulse();
    this.events.emit('ambiencePulse', { kind: settings.kind });
  }

  private wait(): number {
    const [shortest, longest] = this.settings!.every;
    const scale = lerp(1, LAST_LEVEL_WAIT, this.difficulty);
    return this.rng.range(shortest * scale, longest * scale);
  }
}
