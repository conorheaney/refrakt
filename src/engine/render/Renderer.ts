import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { Bloom } from './Bloom';
import { HDR_FORMAT } from './hdrFormat';
import { installBumpMapGuard } from './bumpMapGuard';
import { SCREEN_FX_SHADER } from './shaders';
import { ResolutionGovernor } from './ResolutionGovernor';

export type Quality = 'low' | 'medium' | 'high';

interface QualityProfile {
  readonly pixelRatio: number;
  readonly msaa: number;
}

/**
 * Each quality's most pixels per CSS pixel and its multisampling. High (the default) stops at 1.5: on a 2x screen it
 * looks all but the same as 2 with its edges as smooth, for 5.0 ms of GPU a frame instead of 8.3 (review 004 P3,
 * measured on a Radeon 680M). Dropping the multisampling at 2 costs the same 5.0 ms but leaves stepped edges.
 */
export const QUALITY_PROFILES: Readonly<Record<Quality, QualityProfile>> = {
  low: { pixelRatio: 1, msaa: 0 },
  medium: { pixelRatio: 1.5, msaa: 2 },
  high: { pixelRatio: 1.5, msaa: 4 },
};

/** Exposure of the ACES tone mapping. */
const TONE_EXPOSURE = 0.95;

/** Strength of the soft bloom pass. */
const BLOOM_STRENGTH = 0.3;
/** Scene luminance (three.js luminance(), Rec. 709 weights, as the bloom's high pass measures it) above which pixels bloom. */
const BLOOM_THRESHOLD = 1.25;

/**
 * WebGL renderer + HDR post-processing chain tuned for a clean "product render" look: scene -> soft bloom ->
 * gentle vignette / grade -> ACES tone mapping. Kept to three steps, as multisampled targets are costly to move
 * through (review 004 P2): the scene into its multisampled target, resolved once; its bloom, from that; one pass
 * to the canvas that adds the two and applies the rest. Also scales its internal resolution to hold the frame rate
 * (ResolutionGovernor), and survives the browser taking the WebGL context away and giving it back (a GPU reset,
 * memory pressure, a laptop waking).
 */
export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  /** What attach set up: the scene and its camera, and the passes that draw them (see render). */
  private chain: {
    readonly scene: THREE.Scene;
    readonly camera: THREE.Camera;
    /** The scene's target: multisampled at the quality's MSAA, resolved once a frame for the passes after. */
    readonly target: THREE.WebGLRenderTarget;
    readonly bloom: Bloom;
    readonly screen: FullScreenQuad;
    readonly screenMaterial: THREE.ShaderMaterial;
  } | null = null;
  private readonly bufferSize = new THREE.Vector2();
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
  /** The last GPU time that came in, ms, until takeGpuMs reads it. */
  private gpuMs: number | null = null;
  /** The last frame's draw calls and triangles, every pass included. */
  drawCalls = 0;
  triangles = 0;

  constructor(canvas: HTMLCanvasElement) {
    installBumpMapGuard();
    try {
      this.gl = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        powerPreference: 'high-performance',
        stencil: false,
        // Only the final screen pass draws to the canvas; the scene has its own depth buffer.
        depth: false,
      });
    } catch (err) {
      throw new Error('WebGL 2 is required to run Refrakt, but it could not be initialised on this device.', {
        cause: err,
      });
    }
    // Checking each program's link status and log on its first draw waits for the driver, which can take a long
    // time behind a full GPU queue (up to 0.8 s measured, review 005 P6). Shipped shaders are known good: check only
    // while developing.
    this.gl.debug.checkShaderErrors = import.meta.env.DEV;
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
    const target = new THREE.WebGLRenderTarget(1, 1, { ...HDR_FORMAT, samples: this.profile.msaa });
    // Nothing reads the scene's depth after it is drawn: resolve only its colour.
    target.resolveDepthBuffer = false;
    const screenMaterial = new THREE.ShaderMaterial({
      ...SCREEN_FX_SHADER,
      uniforms: THREE.UniformsUtils.clone(SCREEN_FX_SHADER.uniforms),
      depthTest: false,
      depthWrite: false,
    });
    this.chain = {
      scene,
      camera,
      target,
      bloom: new Bloom(new THREE.Vector2(1, 1), BLOOM_STRENGTH, 0.55, BLOOM_THRESHOLD),
      screen: new FullScreenQuad(screenMaterial),
      screenMaterial,
    };
    this.applySize();
  }

  /**
   * Builds the shaders of every material in `scene`, ready for play. three.js builds a different program for
   * each kind of target: the scene is drawn into its own target (linear, not tone mapped), so compiling for the
   * canvas would build programs play never uses. Where the browser can (it nearly always can), the driver builds
   * them off the main thread; resolves once they are all ready.
   */
  compile(scene: THREE.Object3D, camera: THREE.Camera): Promise<unknown> {
    if (!this.chain) throw new Error('Renderer.compile before attach');
    const previous = this.gl.getRenderTarget();
    this.gl.setRenderTarget(this.chain.target);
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
    const target = this.chain?.target;
    if (target && target.samples !== this.profile.msaa) {
      target.samples = this.profile.msaa;
      target.dispose();
    }
    this.applySize();
  }

  /** Refrakt's screen light: the edge spectrum's strength (0..1) and hue. */
  setRefrakt(glow: number, hue: number): void {
    if (!this.chain) return;
    const u = this.chain.screenMaterial.uniforms;
    u.uSpectrum.value = glow;
    u.uHue.value = hue;
  }

  /** How far the frame is dimmed and drained of colour (0..1; a lost life). */
  setDim(amount: number): void {
    if (this.chain) this.chain.screenMaterial.uniforms.uDim.value = amount;
  }

  /** How far the frame's colours are split apart towards its corners (screen UV; 0: not at all). */
  setColorSplit(amount: number): void {
    if (this.chain) this.chain.screenMaterial.uniforms.uChroma.value = amount;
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
    if (!this.chain) return;
    // The scene is drawn at the canvas's own size, pixel for pixel.
    const { x, y } = this.gl.getDrawingBufferSize(this.bufferSize);
    this.chain.target.setSize(x, y);
    this.chain.bloom.setSize(x, y);
  }

  /** @returns true when the internal resolution changed (callers may need the new buffer size). */
  render(realDt: number): boolean {
    const chain = this.chain;
    if (!chain || this.contextLost) return false;
    const gl = this.gl;
    gl.info.reset();
    // Every frame is timed (one query a frame): the governor steps resolution by the GPU's time (review 004 P4).
    const timer = this.timer;
    timer?.begin();
    try {
      // The scene, multisampled, resolved once into its target's texture.
      gl.setRenderTarget(chain.target);
      gl.render(chain.scene, chain.camera);
      // Its bloom, and then one pass to the canvas: frame plus bloom, screen effects, tone mapping.
      const u = chain.screenMaterial.uniforms;
      u.tScene.value = chain.target.texture;
      u.tBloom.value = chain.bloom.renderBloom(gl, chain.target.texture);
      gl.setRenderTarget(null);
      chain.screen.render(gl);
    } finally {
      // Closed even if drawing throws, so the next frame's query can begin.
      timer?.end();
    }
    this.drawCalls = this.gl.info.render.calls;
    this.triangles = this.gl.info.render.triangles;
    const gpuMs = timer?.take() ?? null;
    if (gpuMs !== null) this.gpuMs = gpuMs;
    return this.adapt(realDt, gpuMs);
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
    const value = this.gpuMs;
    this.gpuMs = null;
    return value;
  }

  /** Lets the governor follow the frame rate and GPU time; resizes the targets when it changes the resolution. */
  private adapt(realDt: number, gpuMs: number | null): boolean {
    if (!this.governor.frame(realDt, gpuMs)) return false;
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
  /** Answered queries, to be used again. */
  private readonly spare: WebGLQuery[] = [];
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
    const query = this.spare.pop() ?? this.gl.createQuery();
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
    this.pending.length = this.spare.length = 0;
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
      this.spare.push(query);
      if (!disjoint) this.latest = ns / 1e6;
    }
  }
}
