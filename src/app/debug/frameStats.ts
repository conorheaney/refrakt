/** Everything the performance readout measures, averaged over its last window (about half a second). */
export interface FrameStats {
  /** Frames per second. */
  fps: number;
  /** Longest time between two frames in the window, ms (a stutter that the frame rate averages away). */
  worstMs: number;
  /**
   * Frames a second that came late: over LATE_FACTOR times the window's median interval. Catches stutters that main
   * thread timing cannot see (style, layout, paint and raster in the browser), at any refresh rate.
   */
  latePerSec: number;
  /**
   * The longest frame the browser reported as a Long Animation Frame (over 50 ms) in the last LONG_HOLD_MS, and how
   * much of it went on style and layout, ms; null if none. Held for seconds, as one would only flash in a window.
   */
  long: LongFrame | null;
  /** Main-thread work per frame (simulation, view, handing the frame to the GPU), ms. */
  cpuMs: number;
  /** GPU time per frame, ms; null where the browser cannot time the GPU (no EXT_disjoint_timer_query_webgl2). */
  gpuMs: number | null;
  /** The renderer's internal resolution scale (ResolutionGovernor: 0.55 to 1; below 1, it has cut quality). */
  scale: number;
  /** Draw calls and triangles per frame, every render pass included. Not shown; kept for optimising scenes. */
  drawCalls: number;
  triangles: number;
}

/** A Long Animation Frame: its whole length, and the style and layout at its end, ms. */
export interface LongFrame {
  durationMs: number;
  styleLayoutMs: number;
}

/** A frame is late past this many times the window's median interval (one missed vsync at any refresh rate). */
export const LATE_FACTOR = 1.5;
/** How long the readout keeps showing a long frame. */
export const LONG_HOLD_MS = 5000;

/** What one frame measured (`interval` and `cpu` in ms; `gpu` null when not timed). */
export interface FrameSample {
  interval: number;
  cpu: number;
  gpu: number | null;
  scale: number;
  drawCalls: number;
  triangles: number;
}

/** The readout's numbers as shown: frame rate, the worst frame, CPU and GPU time, and the resolution scale. */
export function headline(stats: FrameStats): {
  fps: string;
  worst: string;
  late: string;
  long: string;
  cpu: string;
  gpu: string;
  scale: string;
  slow: boolean;
} {
  return {
    fps: Math.round(stats.fps).toString(),
    worst: stats.worstMs.toFixed(0),
    late: stats.latePerSec.toFixed(0),
    long: stats.long ? `${stats.long.durationMs.toFixed(0)} ms, ${stats.long.styleLayoutMs.toFixed(0)} style` : '--',
    cpu: stats.cpuMs.toFixed(1),
    gpu: stats.gpuMs === null ? 'n/a' : stats.gpuMs.toFixed(1),
    scale: `${Math.round(stats.scale * 100)}%`,
    // Longer than 25 ms: about a dropped frame at 60 fps.
    slow: stats.worstMs > 25,
  };
}

/**
 * Collects frame samples into FrameStats every `windowMs` of frames. Skips gaps that are not frame times (the
 * first frame, a return from a hidden tab: anything over a second). GPU time averages only the frames that
 * reported one (its results arrive a few frames late).
 */
export class FrameMeter {
  private time = 0;
  private count = 0;
  private worst = 0;
  private cpu = 0;
  private gpu = 0;
  private gpuCount = 0;
  private drawCalls = 0;
  private triangles = 0;
  /** The window's intervals, for its median. */
  private readonly intervals: number[] = [];
  /** The longest long frame lately, and when it was reported (performance.now() ms). */
  private longFrame: (LongFrame & { at: number }) | null = null;

  constructor(private readonly windowMs = 500) {}

  /** A Long Animation Frame the browser reported at `now`: kept on show for LONG_HOLD_MS, or until a longer one. */
  addLongFrame(frame: LongFrame, now: number): void {
    const held = this.longFrame;
    if (!held || now - held.at > LONG_HOLD_MS || frame.durationMs >= held.durationMs)
      this.longFrame = { ...frame, at: now };
  }

  /** Adds a frame at `now` (performance.now() ms); returns the window's stats when it completes, else null. */
  add(sample: FrameSample, now = 0): FrameStats | null {
    if (sample.interval <= 0 || sample.interval > 1000) return null;
    this.intervals.push(sample.interval);
    this.time += sample.interval;
    this.count++;
    this.worst = Math.max(this.worst, sample.interval);
    this.cpu += sample.cpu;
    if (sample.gpu !== null) {
      this.gpu += sample.gpu;
      this.gpuCount++;
    }
    this.drawCalls += sample.drawCalls;
    this.triangles += sample.triangles;
    if (this.time < this.windowMs) return null;
    const n = this.count;
    const sorted = this.intervals.slice().sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];
    const late = sorted.filter((ms) => ms > LATE_FACTOR * median).length;
    if (this.longFrame && now - this.longFrame.at > LONG_HOLD_MS) this.longFrame = null;
    const stats: FrameStats = {
      fps: (n * 1000) / this.time,
      worstMs: this.worst,
      latePerSec: (late * 1000) / this.time,
      long: this.longFrame && { durationMs: this.longFrame.durationMs, styleLayoutMs: this.longFrame.styleLayoutMs },
      cpuMs: this.cpu / n,
      gpuMs: this.gpuCount ? this.gpu / this.gpuCount : null,
      scale: sample.scale,
      drawCalls: Math.round(this.drawCalls / n),
      triangles: Math.round(this.triangles / n),
    };
    this.reset();
    return stats;
  }

  /** Starts a fresh window (after the readout is switched back on, so old frames don't count). */
  reset(): void {
    this.time = this.count = this.worst = this.cpu = this.gpu = this.gpuCount = 0;
    this.drawCalls = this.triangles = 0;
    this.intervals.length = 0;
  }
}
