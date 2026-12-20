/** The value a quarter of the way up (sorts `values` in place). */
function lowerQuartile(values: Float64Array): number {
  values.sort();
  return values[values.length >> 2];
}

/**
 * Adaptive resolution: watches 1.5 s windows of frames and scales the internal resolution down when the frame rate
 * stays low because of the GPU, and back up when the GPU has room again.
 *
 * - Refresh: what a frame should take, from the display's own refresh (the shortest steady interval seen), so a
 *   50 Hz display is judged against 50 fps, not 60. Kept between 50 and 60 Hz: higher rates aren't chased, and a
 *   game steadily at half a 60 Hz display's rate has frames as even as a 30 Hz display's, so lower can't be told.
 * - Down: 3 consecutive slow windows (under 75% of the refresh rate) lower the scale by 0.15, to at least 0.55.
 *   When the GPU is timed, a window only counts as slow if the GPU is what's slow (over 85% of a frame's time):
 *   a CPU-bound machine gains nothing from a blur. Each change reallocates every render target (a hitch and a
 *   visible blur change), so it must not fire on a brief stall.
 * - Up: 4 consecutive windows with room raise it by 0.15, to at most 1. When timed, room means the GPU's time,
 *   grown by the next step's extra pixels, still under 70% of a frame; untimed, a frame rate of 95% of the
 *   refresh. So one bad stretch (a background hitch, battery saver, shader compiles on a world switch) doesn't
 *   cost sharpness for the rest of the session.
 * - No flip-flopping: if a step up is followed by a step down within 30 s, the machine can't hold the higher
 *   scale, so it stops stepping up until reset.
 *
 * Frames of 0.1 s or more (a tab switch, a hitch) are ignored: they aren't representative.
 * (Review 004 P4.)
 */
export class ResolutionGovernor {
  static readonly WINDOW = 1.5;
  /** Under this share of the refresh rate, a window is slow; at this share or more, it is fast (untimed). */
  static readonly SLOW_SHARE = 0.75;
  static readonly FAST_SHARE = 0.95;
  /** GPU time over this share of a frame: the GPU is what's holding the frame rate back. */
  static readonly GPU_BOUND = 0.85;
  /** The next step's GPU time (estimated) under this share of a frame: room to step up. */
  static readonly GPU_ROOM = 0.7;
  static readonly SLOW_WINDOWS = 3;
  static readonly FAST_WINDOWS = 4;
  static readonly STEP = 0.15;
  static readonly MIN = 0.55;
  static readonly MAX = 1;
  /** A drop this soon (seconds) after a raise stops further raises. */
  static readonly BACKOFF = 30;
  /** The longest a frame should take, s: the refresh is never assumed slower than 50 Hz, nor faster than 60. */
  static readonly LONGEST_REFRESH = 1 / 50;
  static readonly SHORTEST_REFRESH = 1 / 60;
  /** Frames a window holds for finding the refresh (more are counted, not kept). */
  private static readonly KEPT = 512;

  /** The current resolution scale, MIN to MAX. */
  scale: number = ResolutionGovernor.MAX;
  /** A frame's time at the display's refresh, s (see the class comment). */
  refresh: number = ResolutionGovernor.SHORTEST_REFRESH;
  private frames = 0;
  private elapsed = 0;
  private gpuCount = 0;
  private readonly intervals = new Float64Array(ResolutionGovernor.KEPT);
  private readonly gpuTimes = new Float64Array(ResolutionGovernor.KEPT);
  /** The shortest steady interval seen so far (each window's 10th percentile), s. */
  private shortest = Number.POSITIVE_INFINITY;
  private slowWindows = 0;
  private fastWindows = 0;
  /** Seconds of counted frames so far, and when the last raise happened. */
  private clock = 0;
  private raisedAt = Number.NEGATIVE_INFINITY;
  private raising = true;

  /**
   * Counts a frame of `realDt` seconds, with a GPU time (ms) when one has come in (they arrive a few frames late,
   * and not at all where the GPU can't be timed); returns true when the scale changed.
   */
  frame(realDt: number, gpuMs: number | null = null): boolean {
    if (realDt >= 0.1) return false;
    if (this.frames < ResolutionGovernor.KEPT) this.intervals[this.frames] = realDt;
    this.frames++;
    this.elapsed += realDt;
    this.clock += realDt;
    if (gpuMs !== null && this.gpuCount < ResolutionGovernor.KEPT) this.gpuTimes[this.gpuCount++] = gpuMs;
    if (this.elapsed < ResolutionGovernor.WINDOW) return false;
    this.learnRefresh();
    const fps = this.frames / this.elapsed;
    // The window's lower quartile: a starved CPU leaves gaps inside many frames' GPU timings (at 8x CPU throttling
    // half of them read twice the GPU's work), which mustn't read as a slow GPU; a GPU that is too slow is slow in
    // every frame.
    const gpu = this.gpuCount > 0 ? lowerQuartile(this.gpuTimes.subarray(0, this.gpuCount)) / 1000 : null;
    this.frames = this.elapsed = this.gpuCount = 0;

    const rate = 1 / this.refresh;
    const next = Math.min(ResolutionGovernor.MAX, this.scale + ResolutionGovernor.STEP);
    const slow =
      fps < rate * ResolutionGovernor.SLOW_SHARE && (gpu === null || gpu > this.refresh * ResolutionGovernor.GPU_BOUND);
    const fast =
      gpu === null
        ? fps >= rate * ResolutionGovernor.FAST_SHARE
        : gpu * (next / this.scale) ** 2 < this.refresh * ResolutionGovernor.GPU_ROOM;
    this.slowWindows = slow ? this.slowWindows + 1 : 0;
    this.fastWindows = fast ? this.fastWindows + 1 : 0;
    if (this.slowWindows >= ResolutionGovernor.SLOW_WINDOWS && this.scale > ResolutionGovernor.MIN) {
      if (this.clock - this.raisedAt < ResolutionGovernor.BACKOFF) this.raising = false;
      return this.setScale(this.scale - ResolutionGovernor.STEP);
    }
    if (this.raising && this.fastWindows >= ResolutionGovernor.FAST_WINDOWS && this.scale < ResolutionGovernor.MAX) {
      this.raisedAt = this.clock;
      return this.setScale(next);
    }
    return false;
  }

  /** Back to full resolution with a clean slate (a quality change). The display's refresh is kept. */
  reset(): void {
    this.scale = ResolutionGovernor.MAX;
    this.frames = this.elapsed = this.gpuCount = this.slowWindows = this.fastWindows = 0;
    this.raisedAt = Number.NEGATIVE_INFINITY;
    this.raising = true;
  }

  /**
   * Frames wait for the display, so their intervals come in whole refreshes even when the game can't keep up: the
   * shortest steady ones (a window's 10th percentile, so one early frame after a late one doesn't count) are the
   * refresh itself.
   */
  private learnRefresh(): void {
    const kept = this.intervals.subarray(0, Math.min(this.frames, ResolutionGovernor.KEPT)).sort();
    this.shortest = Math.min(this.shortest, kept[Math.floor(kept.length * 0.1)]);
    this.refresh = Math.min(
      ResolutionGovernor.LONGEST_REFRESH,
      Math.max(ResolutionGovernor.SHORTEST_REFRESH, this.shortest),
    );
  }

  private setScale(scale: number): boolean {
    // Rounded so repeated steps land exactly on 0.55, 0.7, 0.85 and 1.
    this.scale = Math.round(Math.min(ResolutionGovernor.MAX, Math.max(ResolutionGovernor.MIN, scale)) * 100) / 100;
    this.slowWindows = 0;
    this.fastWindows = 0;
    return true;
  }
}
