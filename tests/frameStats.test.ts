import { describe, expect, it } from 'vitest';
import { FrameMeter, headline, LONG_HOLD_MS, type FrameSample, type FrameStats } from '../src/app/debug/frameStats';

const sample = (over: Partial<FrameSample> = {}): FrameSample => ({
  interval: 16,
  cpu: 3,
  gpu: 5,
  scale: 1,
  drawCalls: 120,
  triangles: 40000,
  ...over,
});

describe('frame meter', () => {
  it('reports once per half-second window, averaging the frames in it', () => {
    const meter = new FrameMeter();
    let stats: FrameStats | null = null;
    let frames = 0;
    while (!stats) {
      stats = meter.add(sample({ interval: frames % 2 ? 20 : 12, cpu: 4, gpu: frames % 2 ? null : 6 }));
      frames++;
    }
    expect(frames).toBe(32); // 32 frames of 16 ms on average reach 512 ms
    expect(stats.fps).toBeCloseTo(62.5, 6);
    expect(stats.worstMs).toBe(20);
    expect(stats.cpuMs).toBeCloseTo(4, 6);
    // GPU time averages only the frames that had a result.
    expect(stats.gpuMs).toBeCloseTo(6, 6);
    expect(stats.drawCalls).toBe(120);
    expect(stats.triangles).toBe(40000);
    // A fresh window follows.
    expect(meter.add(sample())).toBeNull();
  });

  it('skips gaps that are not frame times, and reports no GPU time where there is none', () => {
    const meter = new FrameMeter(100);
    expect(meter.add(sample({ interval: 0 }))).toBeNull();
    expect(meter.add(sample({ interval: 5000 }))).toBeNull();
    let stats: FrameStats | null = null;
    while (!stats) stats = meter.add(sample({ gpu: null }));
    expect(stats.worstMs).toBe(16);
    expect(stats.gpuMs).toBeNull();
  });

  it('starts over after a reset', () => {
    const meter = new FrameMeter(100);
    for (let i = 0; i < 5; i++) meter.add(sample({ interval: 18 }));
    meter.reset();
    let stats: FrameStats | null = null;
    while (!stats) stats = meter.add(sample({ interval: 10 }));
    expect(stats.worstMs).toBe(10);
  });
});

describe('late and long frames', () => {
  /** Frames into the meter until its window reports, at `now`. */
  const run = (meter: FrameMeter, intervals: number[], now = 0): FrameStats => {
    for (let i = 0; ; i++) {
      const stats = meter.add(sample({ interval: intervals[i % intervals.length] }), now);
      if (stats) return stats;
    }
  };

  it('counts frames over one and a half times the median as late, per second', () => {
    // 28 frames at 60 Hz and two that missed a vsync: 2 late in 534 ms (the window closes on the second).
    const twice = [...Array<number>(14).fill(16.7), 33.4, ...Array<number>(14).fill(16.7), 33.4];
    const stats = run(new FrameMeter(530), twice);
    expect(stats.latePerSec).toBeCloseTo(2 / (28 * 0.0167 + 2 * 0.0334), 6);
  });

  it('judges lateness by the display, not by 60 Hz', () => {
    // At 120 Hz, a 16.7 ms frame is late; at 60 Hz the same frame is on time.
    expect(run(new FrameMeter(100), [8.3, 8.3, 8.3, 16.7]).latePerSec).toBeGreaterThan(0);
    expect(run(new FrameMeter(100), [16.7]).latePerSec).toBe(0);
  });

  it('shows the longest long frame of the last few seconds, then lets it go', () => {
    const meter = new FrameMeter(100);
    expect(run(meter, [16]).long).toBeNull();
    meter.addLongFrame({ durationMs: 120, styleLayoutMs: 80 }, 1000);
    meter.addLongFrame({ durationMs: 60, styleLayoutMs: 5 }, 1500); // shorter: the longer one stays
    expect(run(meter, [16], 2000).long).toEqual({ durationMs: 120, styleLayoutMs: 80 });
    expect(run(meter, [16], 1000 + LONG_HOLD_MS - 1).long).toEqual({ durationMs: 120, styleLayoutMs: 80 });
    expect(run(meter, [16], 1001 + LONG_HOLD_MS).long).toBeNull();
    // Once its time is up, a shorter one takes its place.
    meter.addLongFrame({ durationMs: 120, styleLayoutMs: 80 }, 10000);
    meter.addLongFrame({ durationMs: 55, styleLayoutMs: 30 }, 10000 + LONG_HOLD_MS + 1);
    expect(run(meter, [16], 10000 + LONG_HOLD_MS + 2).long).toEqual({ durationMs: 55, styleLayoutMs: 30 });
  });

  it('reads a long frame with its style and layout share', () => {
    expect(headline({ ...run(new FrameMeter(100), [16]), long: { durationMs: 351.4, styleLayoutMs: 290 } }).long).toBe(
      '351 ms, 290 style',
    );
  });
});

describe('perf readout headline', () => {
  const stats = (over: Partial<FrameStats>): FrameStats => ({
    fps: 59.6,
    worstMs: 18.4,
    latePerSec: 0,
    long: null,
    cpuMs: 3.04,
    gpuMs: 7.26,
    scale: 1,
    drawCalls: 100,
    triangles: 1000,
    ...over,
  });

  it('shows the frame rate, the worst frame, CPU and GPU time, and the resolution scale', () => {
    expect(headline(stats({ scale: 0.85 }))).toEqual({
      fps: '60',
      worst: '18',
      late: '0',
      long: '--',
      cpu: '3.0',
      gpu: '7.3',
      scale: '85%',
      slow: false,
    });
    // Where the browser cannot time the GPU.
    expect(headline(stats({ gpuMs: null })).gpu).toBe('n/a');
  });

  it('flags a window with a frame over 25 ms', () => {
    expect(headline(stats({ worstMs: 25 })).slow).toBe(false);
    expect(headline(stats({ worstMs: 33 })).slow).toBe(true);
  });
});
