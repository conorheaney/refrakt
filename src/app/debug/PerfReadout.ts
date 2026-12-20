import type { Renderer } from '../../engine/render/Renderer';
import { FrameMeter, headline, type FrameStats } from './frameStats';

/** The part of a Long Animation Frame entry the readout uses (not yet in TypeScript's DOM types). */
interface LongAnimationFrameEntry extends PerformanceEntry {
  /** When style and layout began, ms (0: there were none). */
  readonly styleAndLayoutStart: number;
}

/**
 * Debug tool: the performance readout, a small strip pinned to the bottom centre of the in-game HUD. Exists only
 * in debug mode (`?debug`), with its own switch in the settings screen (remembered in this browser). It measures
 * everything in FrameStats every half second and shows: frames per second, the worst frame, late frames a second
 * (which catch stutters the browser spends on style, layout, paint and raster, invisible to CPU time), the longest
 * Long Animation Frame of the last few seconds with its style and layout share, CPU and GPU time per frame (which
 * says where the time goes), and the resolution scale (below 100%: the game has cut quality to keep up). Draw calls and triangles are measured but not shown (`latest`). GPU time is measured only while the
 * readout is on.
 *
 * Self-contained so it can be taken out of the game entirely: delete app/debug/PerfReadout.ts and
 * app/debug/frameStats.ts (and tests/frameStats.test.ts), and the four lines in app/Game.ts that mention
 * `perf` / PerfReadout (import, field, construction, the per-frame call). The renderer's GPU timing and UI's
 * debug hooks are general and can stay.
 */
export class PerfReadout {
  private static readonly SETTING_KEY = 'refrakt.debug.perfReadout';
  private readonly meter = new FrameMeter();
  private readonly root = document.createElement('div');
  private readonly fps: HTMLElement;
  private readonly worst: HTMLElement;
  private readonly late: HTMLElement;
  private readonly long: HTMLElement;
  /** Long Animation Frames, where the browser reports them (Chromium); null elsewhere or while off. */
  private longFrames: PerformanceObserver | null = null;
  private readonly cpu: HTMLElement;
  private readonly gpu: HTMLElement;
  private readonly scale: HTMLElement;
  private enabled: boolean;
  /** The last window's full measurements, the unshown ones included (draw calls, triangles), for later use. */
  latest: FrameStats | null = null;

  constructor(
    ui: {
      readonly hud: HTMLElement;
      addDebugSetting(label: string, checked: boolean, onChange: (on: boolean) => void): void;
    },
    private readonly renderer: Renderer,
  ) {
    injectStyles();
    this.root.className = 'perf-readout';
    this.root.innerHTML =
      '<span><b data-perf="fps">--</b> fps</span>' +
      '<span>worst <b data-perf="worst">--</b> ms</span>' +
      '<span>late <b data-perf="late">--</b>/s</span>' +
      '<span>long <b data-perf="long">--</b></span>' +
      '<span>CPU <b data-perf="cpu">--</b> ms</span>' +
      '<span>GPU <b data-perf="gpu">--</b> ms</span>' +
      '<span>scale <b data-perf="scale">--</b></span>';
    this.fps = this.root.querySelector('[data-perf="fps"]')!;
    this.worst = this.root.querySelector('[data-perf="worst"]')!;
    this.late = this.root.querySelector('[data-perf="late"]')!;
    this.long = this.root.querySelector('[data-perf="long"]')!;
    this.cpu = this.root.querySelector('[data-perf="cpu"]')!;
    this.gpu = this.root.querySelector('[data-perf="gpu"]')!;
    this.scale = this.root.querySelector('[data-perf="scale"]')!;
    ui.hud.append(this.root);
    this.enabled = PerfReadout.readSetting();
    ui.addDebugSetting('Performance readout', this.enabled, (on) => this.setEnabled(on));
    this.setEnabled(this.enabled);
  }

  /** Call once a frame, after rendering: `interval` since the last frame and `cpu` (this frame's work), ms. */
  frame(interval: number, cpu: number): void {
    if (!this.enabled) return;
    const r = this.renderer;
    const stats = this.meter.add(
      {
        interval,
        cpu,
        gpu: r.takeGpuMs(),
        scale: r.resolutionScale,
        drawCalls: r.drawCalls,
        triangles: r.triangles,
      },
      performance.now(),
    );
    if (stats) this.show(stats);
  }

  /** On unless switched off before (debug mode only, so on is the useful default). */
  private static readSetting(): boolean {
    try {
      return localStorage.getItem(PerfReadout.SETTING_KEY) !== '0';
    } catch {
      return true;
    }
  }

  private setEnabled(on: boolean): void {
    this.enabled = on;
    this.renderer.timing = on;
    this.root.style.display = on ? '' : 'none';
    this.meter.reset();
    this.watchLongFrames(on);
    try {
      localStorage.setItem(PerfReadout.SETTING_KEY, on ? '1' : '0');
    } catch {
      // Private mode or storage full: the switch just isn't remembered.
    }
  }

  /** Listens for Long Animation Frames while the readout is on, where the browser has them. */
  private watchLongFrames(on: boolean): void {
    this.longFrames?.disconnect();
    this.longFrames = null;
    if (!on || !PerformanceObserver.supportedEntryTypes?.includes('long-animation-frame')) return;
    this.longFrames = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as LongAnimationFrameEntry[]) {
        const end = entry.startTime + entry.duration;
        const styleLayout = entry.styleAndLayoutStart > 0 ? end - entry.styleAndLayoutStart : 0;
        this.meter.addLongFrame({ durationMs: entry.duration, styleLayoutMs: styleLayout }, performance.now());
      }
    });
    this.longFrames.observe({ type: 'long-animation-frame' });
  }

  private show(stats: FrameStats): void {
    this.latest = stats;
    const h = headline(stats);
    this.fps.textContent = h.fps;
    this.worst.textContent = h.worst;
    this.late.textContent = h.late;
    this.long.textContent = h.long;
    this.cpu.textContent = h.cpu;
    this.gpu.textContent = h.gpu;
    this.scale.textContent = h.scale;
    this.root.classList.toggle('slow', h.slow);
  }
}

let styled = false;
function injectStyles(): void {
  if (styled) return;
  styled = true;
  const style = document.createElement('style');
  style.textContent = `
.perf-readout {
  position: absolute;
  left: 50%;
  bottom: 10px;
  transform: translateX(-50%);
  display: flex;
  gap: 22px;
  padding: 5px 16px;
  border-radius: 6px;
  background: rgba(8, 11, 18, 0.62);
  font-family: var(--mono);
  font-size: 15px;
  color: var(--hud-dim);
  white-space: nowrap;
  pointer-events: none;
}
.perf-readout b {
  font-weight: 600;
  color: var(--hud-ink);
}
.perf-readout.slow [data-perf='worst'] {
  color: var(--orange);
}`;
  document.head.append(style);
}
