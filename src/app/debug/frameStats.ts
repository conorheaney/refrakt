/** Everything the performance readout measures, averaged over its last window (about half a second). */
export interface FrameStats {
  /** Frames per second. */
  fps: number;
  /** Mean and longest time between frames, ms. */
  avgMs: number;
  worstMs: number;
  /** Main-thread work per frame (simulation, view, handing the frame to the GPU), ms. */
  cpuMs: number;
  /** GPU time per frame, ms; null where the browser cannot time the GPU (no EXT_disjoint_timer_query_webgl2). */
  gpuMs: number | null;
  /** Fixed simulation steps per frame (120 Hz: about 2 at 60 fps). */
  steps: number;
  /** The renderer's internal resolution scale (ResolutionGovernor: 0.55 to 1). */
  scale: number;
  /** Draw calls and triangles per frame, every render pass included. */
  drawCalls: number;
  triangles: number;
}

/** What one frame measured (`interval` and `cpu` in ms; `gpu` null when not timed). */
export interface FrameSample {
  interval: number;
  cpu: number;
  gpu: number | null;
  steps: number;
  scale: number;
  drawCalls: number;
  triangles: number;
}

/** The readout's three headline numbers: frame rate, the worst frame, and the busier of CPU and GPU. */
export function headline(stats: FrameStats): { fps: string; worst: string; busy: string; slow: boolean } {
  const gpuBusier = stats.gpuMs !== null && stats.gpuMs > stats.cpuMs;
  return {
    fps: Math.round(stats.fps).toString(),
    worst: stats.worstMs.toFixed(0),
    busy: `${gpuBusier ? 'GPU' : 'CPU'} ${(gpuBusier ? stats.gpuMs! : stats.cpuMs).toFixed(1)}`,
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
  private steps = 0;
  private drawCalls = 0;
  private triangles = 0;

  constructor(private readonly windowMs = 500) {}

  /** Adds a frame; returns the window's stats when it completes, else null. */
  add(sample: FrameSample): FrameStats | null {
    if (sample.interval <= 0 || sample.interval > 1000) return null;
    this.time += sample.interval;
    this.count++;
    this.worst = Math.max(this.worst, sample.interval);
    this.cpu += sample.cpu;
    if (sample.gpu !== null) {
      this.gpu += sample.gpu;
      this.gpuCount++;
    }
    this.steps += sample.steps;
    this.drawCalls += sample.drawCalls;
    this.triangles += sample.triangles;
    if (this.time < this.windowMs) return null;
    const n = this.count;
    const stats: FrameStats = {
      fps: (n * 1000) / this.time,
      avgMs: this.time / n,
      worstMs: this.worst,
      cpuMs: this.cpu / n,
      gpuMs: this.gpuCount ? this.gpu / this.gpuCount : null,
      steps: this.steps / n,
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
    this.steps = this.drawCalls = this.triangles = 0;
  }
}
