import { damp } from './math';

/**
 * Accumulator-based fixed timestep. Rendering runs at display rate while the
 * simulation always advances in identical increments, which keeps physics
 * deterministic and independent of frame rate.
 */
export class FixedStepper {
  private accumulator = 0;

  constructor(
    readonly step: number,
    private readonly maxSteps: number,
  ) {}

  /** Runs as many fixed steps as `dt` allows; returns the interpolation alpha in [0, 1). */
  advance(dt: number, tick: (step: number) => void): number {
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= this.step) {
      if (steps === this.maxSteps) {
        // Spiral-of-death guard: drop the backlog instead of stalling.
        this.accumulator = 0;
        break;
      }
      tick(this.step);
      this.accumulator -= this.step;
      steps++;
    }
    return this.accumulator / this.step;
  }

  /** Unsimulated time carried over from previous frames (always < step after advance). */
  get pending(): number {
    return this.accumulator;
  }

  reset(): void {
    this.accumulator = 0;
  }
}

/**
 * Where the end of fixed step `index` (0-based, within one advance() call) falls inside that frame, as a
 * fraction 0..1 of the frame's simulated time. `carry` is the stepper's pending time before the frame.
 * Used to feed each step the per-frame input (e.g. the pointer) at the matching moment, so input-driven
 * motion is evenly spread across steps however many run in a given frame.
 */
export function stepFraction(index: number, step: number, carry: number, frameDt: number): number {
  if (frameDt <= 0) return 1;
  const f = ((index + 1) * step - carry) / frameDt;
  return f < 0 ? 0 : f > 1 ? 1 : f;
}

/** Game-feel time warping: hit-stop freezes and smooth slow motion. */
export class TimeFx {
  private hitStopLeft = 0;
  /** A hit-stop still to come: seconds until it starts, and how long it lasts. */
  private hitStopNext: { in: number; seconds: number } | null = null;
  private slowLeft = 0;
  private slowScale = 1;
  private current = 1;

  /** True while a hit-stop holds the simulation still. */
  get frozen(): boolean {
    return this.hitStopLeft > 0;
  }

  /** Freezes the simulation for `seconds`, now or `delay` seconds (real time) from now. */
  hitStop(seconds: number, delay = 0): void {
    if (delay > 0) this.hitStopNext = { in: delay, seconds };
    else this.hitStopLeft = Math.max(this.hitStopLeft, seconds);
  }

  slowMo(scale: number, seconds: number): void {
    this.slowScale = scale;
    this.slowLeft = seconds;
  }

  reset(): void {
    this.hitStopLeft = 0;
    this.hitStopNext = null;
    this.slowLeft = 0;
    this.current = 1;
  }

  /** Converts real elapsed time into simulation time. */
  apply(realDt: number): number {
    const next = this.hitStopNext;
    if (next) {
      next.in -= realDt;
      if (next.in <= 0) {
        this.hitStopNext = null;
        this.hitStop(next.seconds);
      }
    }
    if (this.hitStopLeft > 0) {
      this.hitStopLeft -= realDt;
      return 0;
    }
    let target = 1;
    if (this.slowLeft > 0) {
      this.slowLeft -= realDt;
      target = this.slowScale;
    }
    this.current = damp(this.current, target, 10, realDt);
    return realDt * this.current;
  }
}

/**
 * One frame's time on each of the game's clocks, in seconds. Which part of a moment runs on which clock is set out in
 * gameplay/moments.ts.
 */
export interface FrameTime {
  /** Wall-clock time. */
  readonly real: number;
  /** The game's time: slowed by slow motion, stopped by a hit-stop, and 0 while play is not stepped (a pause). */
  readonly sim: number;
  /** The effects' time: the game's, except that it runs on through a hit-stop so a frozen moment still moves. */
  readonly fx: number;
  /** Wall-clock time while the effects run, 0 while they are held: for an effect that keeps its own pace in slow motion. */
  readonly present: number;
}

/** The frame's clocks from wall-clock and game time; `frozen`: a hit-stop holds the game. */
export function frameTime(real: number, sim: number, frozen = false): FrameTime {
  const fx = frozen ? real : sim;
  return { real, sim, fx, present: fx > 0 ? real : 0 };
}
