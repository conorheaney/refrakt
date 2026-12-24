/** Slow work in small slices: it may pause at every `yield`. */
export type Slices = Generator<void, void>;

/**
 * Slow preparation that needn't hold up the start: done a slice at a time while the page is idle (workWhenIdle), or, if
 * what it prepares is needed first, all at once (`finish`).
 */
export class LateWork {
  private slices: Slices | null;

  constructor(begin: () => Slices) {
    this.slices = begin();
  }

  get done(): boolean {
    return this.slices === null;
  }

  /** Starts again on something else, whether or not it was done. */
  restart(begin: () => Slices): void {
    this.slices = begin();
  }

  /** Carries on for as long as `more` says; returns whether it is done. */
  advance(more: () => boolean): boolean {
    while (this.slices && more()) if (this.slices.next().done) this.slices = null;
    return this.done;
  }

  /** The rest of it, now. */
  finish(): void {
    this.advance(() => true);
  }
}

/** Stop this long before the browser needs the page back (milliseconds): a slice may take about as long. */
const SPARE_MS = 2;

/** Works through `works`, in order, in whatever time each frame leaves over. */
export function workWhenIdle(works: readonly LateWork[]): void {
  // Where there is no telling when the page is idle, each is done when it is first needed.
  if (typeof requestIdleCallback === 'undefined' || works.every((work) => work.done)) return;
  requestIdleCallback((deadline) => {
    for (const work of works) if (!work.advance(() => deadline.timeRemaining() > SPARE_MS)) break;
    workWhenIdle(works);
  });
}
