import { COMBO_PAYOUT } from '../gameplay/moments';

/** Seconds a bonus takes to fly from where it was read up to the HUD's score. */
export const FLIGHT_TIME: number = COMBO_PAYOUT.flight;

/** Bonus points on their way to the HUD's score: read where they appeared for `hold` seconds, then flying up. */
export interface ScoreFlight {
  readonly points: number;
  readonly hold: number;
  age: number;
}

/**
 * The bonuses the player can see travelling to the score. The world's score has them at once; the HUD leaves
 * `held` out of the score it shows until each one lands, so the number the player watched is what makes it jump.
 * Runs on the HUD's own clock (`advance`), so a pause holds everything where it is.
 */
export class ScoreFlights {
  private items: ScoreFlight[] = [];

  /** @param flightTime Seconds in the air; 0 (reduced motion) lands each bonus as soon as it has been read. */
  constructor(private readonly flightTime = FLIGHT_TIME) {}

  /** Points not yet landed. */
  get held(): number {
    return this.items.reduce((sum, f) => sum + f.points, 0);
  }

  get flights(): readonly ScoreFlight[] {
    return this.items;
  }

  add(points: number, hold: number): void {
    if (points > 0) this.items.push({ points, hold, age: 0 });
  }

  /** How far along its flight one is: 0 while it is still being read, 1 as it lands. */
  progress(flight: ScoreFlight): number {
    if (flight.age < flight.hold) return 0;
    return this.flightTime > 0 ? Math.min(1, (flight.age - flight.hold) / this.flightTime) : 1;
  }

  /** Moves them on by `dt` seconds. Returns those taking off and those landing in that time. */
  advance(dt: number): { launched: ScoreFlight[]; landed: ScoreFlight[] } {
    const launched: ScoreFlight[] = [];
    const landed: ScoreFlight[] = [];
    for (const flight of this.items) {
      const waiting = flight.age < flight.hold;
      flight.age += dt;
      if (waiting && flight.age >= flight.hold) launched.push(flight);
      if (this.progress(flight) >= 1) landed.push(flight);
    }
    if (landed.length > 0) this.items = this.items.filter((f) => !landed.includes(f));
    return { launched, landed };
  }

  /** Gives the score those still being read at once: the text they would take off from is being replaced. */
  settle(): void {
    this.items = this.items.filter((f) => f.age >= f.hold);
  }

  clear(): void {
    this.items = [];
  }
}

/** Copies trailing a flying bonus: how far behind each is (share of the flight) and how solid. */
export const FLIGHT_TRAIL: readonly { readonly lag: number; readonly opacity: number }[] = [
  { lag: 0, opacity: 1 },
  { lag: 0.045, opacity: 0.4 },
  { lag: 0.09, opacity: 0.2 },
  { lag: 0.135, opacity: 0.1 },
];

/**
 * Where a bonus is `k` of the way through its flight (0..1) from `from` to `to`: it dips back a touch, then shoots
 * up, shrinking towards `shrink` of its size (stretched tall as it goes).
 */
export function flightPose(
  k: number,
  from: { readonly x: number; readonly y: number },
  to: { readonly x: number; readonly y: number },
  shrink: number,
): { x: number; y: number; scaleX: number; scaleY: number } {
  const along = 2.4 * k * k * k - 1.4 * k * k;
  const scale = 1 + (shrink - 1) * k * k;
  return {
    x: from.x + (to.x - from.x) * along,
    y: from.y + (to.y - from.y) * along,
    scaleX: scale,
    scaleY: scale * (1 + 0.5 * k * k),
  };
}
