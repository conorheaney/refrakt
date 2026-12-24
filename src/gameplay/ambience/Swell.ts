import { envelope } from './Ambience';

/**
 * How strongly a cycle's action is felt: it rises when the action comes, holds until the exit releases it (however long
 * that takes: the cycle waits while no ball is in play), then dies away. Rising and dying away keep their own pace.
 */
export class Swell {
  /** Seconds since it began (-1: none), and when it was let go. */
  private age = -1;
  private releasedAt = Infinity;
  private now = 0;

  constructor(
    private readonly rise: number,
    private readonly fall: number,
  ) {}

  /** Its strength right now, 0-1. */
  get level(): number {
    return this.now;
  }

  /** From its start until it has died away. */
  get active(): boolean {
    return this.age >= 0;
  }

  /** Rising or holding: not dying away yet. */
  get sustained(): boolean {
    return this.active && this.age < this.releasedAt;
  }

  /** The cycle's action. */
  start(): void {
    this.age = 0;
    this.releasedAt = Infinity;
  }

  /** The cycle's exit. One still rising reaches its height first. */
  release(): void {
    if (this.sustained) this.releasedAt = Math.min(this.releasedAt, Math.max(this.age, this.rise));
  }

  /** Calm at once. */
  clear(): void {
    this.age = -1;
    this.now = 0;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.age += dt;
    if (this.age > this.releasedAt + this.fall) this.clear();
    else this.now = envelope(this.age, this.rise, this.releasedAt - this.rise, this.fall);
  }
}
