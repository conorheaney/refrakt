import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SCREEN_FX_SHADER } from './shaders';
import { ResolutionGovernor } from './ResolutionGovernor';

export type Quality = 'low' | 'medium' | 'high';

interface QualityProfile {
  readonly pixelRatio: number;
  readonly msaa: number;
}

export const QUALITY_PROFILES: Readonly<Record<Quality, QualityProfile>> = {
  low: { pixelRatio: 1, msaa: 0 },
  medium: { pixelRatio: 1.5, msaa: 2 },
  high: { pixelRatio: 2, msaa: 4 },
};

/** Exposure of the ACES tone mapping. */
const TONE_EXPOSURE = 0.95;

/** Strength of the soft bloom pass. */
const BLOOM_STRENGTH = 0.3;
/** Scene luminance (three.js luminance(), Rec. 709 weights, as the bloom's high pass measures it) above which pixels bloom. */
const BLOOM_THRESHOLD = 1.25;

/**
 * WebGL renderer + HDR post-processing chain tuned for a clean "product
 * render" look: scene -> soft bloom -> gentle vignette / grade -> ACES tone
 * mapping. Also scales its internal resolution to hold the frame rate (ResolutionGovernor), and survives the
 * browser taking the WebGL context away and giving it back (a GPU reset, memory pressure, a laptop waking).
 */
export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private scenePass: RenderPass | null = null;
  private fx: ShaderPass | null = null;
  private bloom: UnrealBloomPass | null = null;
  private profile: QualityProfile = QUALITY_PROFILES.high;
  private readonly governor = new ResolutionGovernor();
  /** True while the browser has taken the WebGL context away: nothing is drawn until it comes back. */
  private contextLost = false;
  /** Called when the context is lost (the game pauses) and when it is back (the game resizes and redraws). */
  onContextLost: () => void = () => {};
  onContextRestored: () => void = () => {};
  private cssWidth = 1920;
  private cssHeight = 1080;
  /**
   * GPU timing (EXT_disjoint_timer_query_webgl2), where the browser offers it; null elsewhere. Made again when a
   * lost context is restored: extensions, like the queries, go with the context.
   */
  private timer: GpuTimer | null;
  /** Measure each frame's GPU time (takeGpuMs): on only while something reads it (the debug perf readout). */
  timing = false;
  /** The last frame's draw calls and triangles, every pass included. */
  drawCalls = 0;
  triangles = 0;

  constructor(canvas: HTMLCanvasElement) {
    try {
      this.gl = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        powerPreference: 'high-performance',
        stencil: false,
      });
    } catch (err) {
      throw new Error('WebGL 2 is required to run Refrakt, but it could not be initialised on this device.', {
        cause: err,
      });
    }
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = TONE_EXPOSURE;
    // Counted over the whole frame (every pass), not reset by each pass's render call.
    this.gl.info.autoReset = false;
    this.timer = GpuTimer.create(this.gl.getContext());
    // three.js keeps the loss recoverable (preventDefault) and rebuilds its GPU state on restore.
    canvas.addEventListener('webglcontextlost', () => {
      this.contextLost = true;
      this.timer?.forget();
      this.onContextLost();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.timer = GpuTimer.create(this.gl.getContext());
      this.applySize();
      this.onContextRestored();
    });
  }

  attach(scene: THREE.Scene, camera: THREE.Camera): void {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: this.profile.msaa });
    const composer = new EffectComposer(this.gl, target);
    this.scenePass = new RenderPass(scene, camera);
    composer.addPass(this.scenePass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM_STRENGTH, 0.55, BLOOM_THRESHOLD);
    composer.addPass(this.bloom);
    this.fx = new ShaderPass(SCREEN_FX_SHADER);
    composer.addPass(this.fx);
    composer.addPass(new OutputPass());
    this.composer = composer;
    this.applySize();
  }

  /**
   * Builds the shaders of every material in `scene`, ready for play. three.js builds a different program for
   * each kind of target: the composer draws the scene into its own target (linear, not tone mapped), so
   * compiling for the canvas would build programs play never uses. Where the browser can (it nearly always can),
   * the driver builds them off the main thread; resolves once they are all ready.
   */
  compile(scene: THREE.Object3D, camera: THREE.Camera): Promise<unknown> {
    if (!this.composer) throw new Error('Renderer.compile before attach');
    const previous = this.gl.getRenderTarget();
    // Both of the composer's targets are alike, and the scene pass draws into either.
    this.gl.setRenderTarget(this.composer.renderTarget1);
    try {
      return this.gl.compileAsync(scene, camera);
    } finally {
      this.gl.setRenderTarget(previous);
    }
  }

  get bufferHeight(): number {
    return this.gl.domElement.height;
  }

  setQuality(quality: Quality): void {
    this.profile = QUALITY_PROFILES[quality];
    this.governor.reset();
    if (this.composer) {
      for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
        if (rt.samples !== this.profile.msaa) {
          rt.samples = this.profile.msaa;
          rt.dispose();
        }
      }
    }
    this.applySize();
  }

  /** Refrakt's screen light: the edge spectrum's strength (0..1) and hue, and a colour split (screen UV). */
  setRefrakt(glow: number, hue: number, chroma: number): void {
    if (!this.fx) return;
    const u = this.fx.uniforms;
    u.uSpectrum.value = glow;
    u.uHue.value = hue;
    u.uChroma.value = chroma;
  }

  /** Sets the CSS size of the (letterboxed) stage the canvas fills. */
  resize(width: number, height: number): void {
    this.cssWidth = Math.max(1, width);
    this.cssHeight = Math.max(1, height);
    this.applySize();
  }

  private applySize(): void {
    const ratio = Math.min(window.devicePixelRatio || 1, this.profile.pixelRatio) * this.governor.scale;
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(this.cssWidth, this.cssHeight, false);
    this.composer?.setPixelRatio(ratio);
    this.composer?.setSize(this.cssWidth, this.cssHeight);
  }

  /** @returns true when the internal resolution changed (callers may need the new buffer size). */
  render(realDt: number): boolean {
    if (!this.composer || !this.fx || this.contextLost) return false;
    // Chromatic aberration is off except for Refrakt's brief colour split (setRefrakt).
    this.gl.info.reset();
    const timer = this.timing ? this.timer : null;
    timer?.begin();
    try {
      this.composer.render(realDt);
    } finally {
      // Closed even if drawing throws, so the next frame's query can begin.
      timer?.end();
    }
    this.drawCalls = this.gl.info.render.calls;
    this.triangles = this.gl.info.render.triangles;
    return this.adapt(realDt);
  }

  /** The internal resolution scale the governor has chosen (0.55 to 1). */
  get resolutionScale(): number {
    return this.governor.scale;
  }

  /**
   * GPU time of the most recently finished frame, ms, and forgets it (so each is counted once); null when none
   * has finished since the last call, or the GPU can't be timed. Results arrive a few frames late.
   */
  takeGpuMs(): number | null {
    return this.timer?.take() ?? null;
  }

  /** Lets the governor follow the frame rate; resizes the targets when it changes the resolution. */
  private adapt(realDt: number): boolean {
    if (!this.governor.frame(realDt)) return false;
    this.applySize();
    return true;
  }
}

/**
 * Times the GPU's work on each frame with WebGL 2 timer queries. A query's result arrives a few frames after the
 * frame, so up to MAX_PENDING are kept in flight; a result is dropped when the GPU reports a disjoint (its clock
 * was disturbed, so the time is meaningless).
 */
class GpuTimer {
  private static readonly MAX_PENDING = 4;
  private readonly pending: WebGLQuery[] = [];
  private active: WebGLQuery | null = null;
  private latest: number | null = null;

  private constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number },
  ) {}

  static create(gl: WebGLRenderingContext | WebGL2RenderingContext): GpuTimer | null {
    if (!('createQuery' in gl)) return null;
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as {
      TIME_ELAPSED_EXT: number;
      GPU_DISJOINT_EXT: number;
    } | null;
    return ext ? new GpuTimer(gl, ext) : null;
  }

  begin(): void {
    this.collect();
    // Too many unanswered: skip timing this frame rather than pile them up.
    if (this.pending.length >= GpuTimer.MAX_PENDING) return;
    const query = this.gl.createQuery();
    if (!query) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
    this.active = query;
  }

  end(): void {
    if (!this.active) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = null;
  }

  take(): number | null {
    const value = this.latest;
    this.latest = null;
    return value;
  }

  /** The context was lost: its queries went with it. */
  forget(): void {
    this.pending.length = 0;
    this.active = null;
    this.latest = null;
  }

  private collect(): void {
    const gl = this.gl;
    while (this.pending.length) {
      const query = this.pending[0];
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
      this.pending.shift();
      const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT) as boolean;
      const ns = gl.getQueryParameter(query, gl.QUERY_RESULT) as number;
      gl.deleteQuery(query);
      if (!disjoint) this.latest = ns / 1e6;
    }
  }
}
