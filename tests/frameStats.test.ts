import { describe, expect, it } from 'vitest';
import { FrameMeter, headline, type FrameSample, type FrameStats } from '../src/app/debug/frameStats';

const sample = (over: Partial<FrameSample> = {}): FrameSample => ({
  interval: 16,
  cpu: 3,
  gpu: 5,
  steps: 2,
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
    expect(stats.avgMs).toBeCloseTo(16, 6);
    expect(stats.fps).toBeCloseTo(62.5, 6);
    expect(stats.worstMs).toBe(20);
    expect(stats.cpuMs).toBeCloseTo(4, 6);
    // GPU time averages only the frames that had a result.
    expect(stats.gpuMs).toBeCloseTo(6, 6);
    expect(stats.steps).toBeCloseTo(2, 6);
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

describe('perf readout headline', () => {
  const stats = (over: Partial<FrameStats>): FrameStats => ({
    fps: 59.6,
    avgMs: 16.8,
    worstMs: 18.4,
    cpuMs: 3.04,
    gpuMs: 7.26,
    steps: 2,
    scale: 1,
    drawCalls: 100,
    triangles: 1000,
    ...over,
  });

  it('shows the frame rate, the worst frame, and the busier of CPU and GPU', () => {
    expect(headline(stats({}))).toEqual({ fps: '60', worst: '18', busy: 'GPU 7.3', slow: false });
    expect(headline(stats({ cpuMs: 9.1 })).busy).toBe('CPU 9.1');
    // Without GPU timing, the CPU's.
    expect(headline(stats({ gpuMs: null })).busy).toBe('CPU 3.0');
  });

  it('flags a window with a frame over 25 ms', () => {
    expect(headline(stats({ worstMs: 25 })).slow).toBe(false);
    expect(headline(stats({ worstMs: 33 })).slow).toBe(true);
  });
});
