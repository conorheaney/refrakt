import * as THREE from 'three';
import { reducedMotion } from '../../../engine/reducedMotion';
import { areaGeometry } from '../../arena/areaShape';
import type { PolygonBoundary } from '../../arena/boundary';
import { Ambience, FRONT_FADE, type AmbienceContext, type AmbienceFrame } from '../Ambience';
import { DRIFT_SPECKS_GLSL, DriftSpecks } from '../DriftSpecks';
import { ambienceOption } from '../settings';
import { Swell } from '../Swell';
import { Bubbles } from './Bubbles';
import { FishSchools } from './FishSchools';
import currentRush from './sfx/current-rush.mp3';
import underseaBed from './sfx/undersea-bed.mp3';
import { SURGE, UNDERSEA, UNDERSEA_SPREAD } from './underseaInfo';
import { WaterCurrent } from './WaterCurrent';

/** Motes drift both in front of the bricks and well behind them (see particleDepth). */
const Z_MIN = -7;
const Z_MAX = 3;
/** Specks per world unit of width at full density, and the most there can be. */
const PER_UNIT = 8;
const MAX_SPECKS = 500;
/** Sideways drift (world units a second): the still water's, and what a full current adds. */
const DRIFT = 0.12;
const FLOW = 7;

/** The light shafts hang behind the bricks and the fish, in front of the painted scene. */
const RAYS_Z = -7.6;
const RAYS = 0.2;

/** The bed's level in still water, and in a surge. */
const BED = 0.45;
const BED_SURGE = 0.6;
/** The current's rush as it gathers and at full flow, and how far it leans to the side it comes from (stereo). */
const RUSH_GATHER = 0.3;
const RUSH = 0.8;
const LEAN = 0.45;

const VERTEX = /* glsl */ `
${DRIFT_SPECKS_GLSL}
void main() {
  if (thinnedOut()) return;
  float z = position.z;
  float near = clamp((z - ${Z_MIN.toFixed(1)}) / ${(Z_MAX - Z_MIN).toFixed(1)}, 0.0, 1.0);
  float k = depthScale(z);
  vec3 start = fromPath(position.xy, z);
  // Motes hang in the water, each wandering about its place on its own rhythm, and very slowly sink.
  float wobble = sin(uTime * (0.2 + 0.2 * aRand.x) + aRand.y) * 0.7;
  vec2 band = bandAt(k);
  float u = mod(start.x - band.x + uDrift * (0.6 + 0.4 * near + 0.25 * aRand.x) + wobble, band.y);
  float height = ${(2 * UNDERSEA_SPREAD).toFixed(1)} * k;
  float v = mod(aRand.z * height - uTime * 0.05 + cos(uTime * 0.17 + aRand.y * 1.7) * 0.5, height);
  vec3 p = vec3(band.x + u, start.y - 0.5 * height + v, z);
  p.xy = brushedAside(p.xy, z);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vec4 clip = projectionMatrix * mv;
  gl_Position = clip;
  float size = 0.05 + 0.05 * aRand.x;
  gl_PointSize = max(1.0, size * (0.75 + 0.5 * near) * uScale / -mv.z);
  float edge = bandEdge(u, band.y);
  edge *= smoothstep(0.0, 2.0, v) * smoothstep(height, height - 2.0, v);
  float front = z > 0.0 ? ${FRONT_FADE.toFixed(2)} : 1.0;
  float shimmer = 0.75 + 0.25 * sin(uTime * (0.8 + aRand.x) + aRand.y * 5.0);
  vAlpha = edge * front * shimmer * (0.3 + 0.35 * aRand.x);
  // Their own faint colour, and the backdrop's light where it reaches them (glowing crystals).
  vec3 lit = backdropLight(clip.xy / clip.w * 0.5 + 0.5, 2.5);
  vColor = uColor * 0.5 + lit * 0.9;
}
`;

const FRAGMENT = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float a = vAlpha * (1.0 - smoothstep(0.2, 1.0, length(q)));
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor, a);
}
`;

const RAYS_VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** Shafts of light fanning down from a place above the water, swaying as the surface moves. */
const RAYS_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uLight;
uniform float uSun;
uniform float uTop;
uniform float uSway;
uniform vec3 uColor;
varying vec2 vP;
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float noise(float x) {
  float i = floor(x);
  float f = fract(x);
  return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f));
}
void main() {
  vec2 from = vec2(uSun, uTop + 9.0);
  vec2 d = vP - from;
  float a = d.x / max(1.0, -d.y);
  float shaft = noise(a * 9.0 + uTime * 0.09 + uSway) * noise(a * 21.0 - uTime * 0.13 + 40.0);
  shaft = smoothstep(0.22, 0.75, shaft);
  shaft *= 0.7 + 0.3 * sin(uTime * 0.6 + a * 14.0);
  // Brightest near the surface and straight on from the light, gone before the sea floor.
  float deep = max(0.0, uTop - vP.y);
  float fade = exp(-deep * 0.13) * smoothstep(17.0, 9.0, deep) * smoothstep(0.0, 1.5, deep);
  gl_FragColor = vec4(uColor * shaft * fade * exp(-a * a * 0.22) * uLight, 1.0);
}
`;

/**
 * Undersea: a world under water. Shafts of light sway down from the surface and motes hang in the water (one draw
 * call, animated on the GPU, taking the backdrop's light where it reaches them), bubbles wind up from the sea bed
 * (Bubbles), and now and then a school of fish swims by behind the bricks (FishSchools). The ball knocks the bubbles
 * aside, and the fish part around it. Its pulse is a surge: the fish take fright as it comes (the warning), then
 * bubbles stream up and the light shimmers until the exit.
 *
 * A current gathers with the warning, flows through the surge and ebbs away (WaterCurrent); motes, bubbles and fish are
 * carried along with it. The ball and paddle are not: it is scenery.
 */
export class Undersea extends Ambience {
  static readonly info = UNDERSEA;
  static readonly samples = { underseaBed, currentRush };

  private readonly motes = new DriftSpecks(MAX_SPECKS, Z_MIN, Z_MAX).addVariation();
  private readonly uniforms = {
    ...this.pathUniforms,
    ...this.ctx.backdropLights.uniforms,
    uTime: { value: 0 },
    uDrift: { value: 0 },
    uScale: { value: 600 },
    uDensity: { value: 1 },
    uBall: { value: new THREE.Vector2(999, 999) },
    uColor: { value: new THREE.Color() },
  };
  private readonly rays = {
    uTime: this.uniforms.uTime,
    uLight: { value: 0 },
    uSun: { value: 0 },
    uTop: { value: 10 },
    uSway: { value: 0 },
    uColor: this.uniforms.uColor,
  };
  private readonly shafts: THREE.Mesh;
  private readonly fish = new FishSchools();
  private readonly air = new Bubbles(this.uniforms, this.ctx.backdropLights);
  private readonly current = new WaterCurrent(this.ctx.particles);
  private boundary: PolygonBoundary | null = null;
  private readonly swell = new Swell(SURGE.rise, SURGE.fall);
  private heard = 0;
  private rush = 0;
  /** The water has its bubbles on their way up (Bubbles.settle). */
  private settled = false;

  constructor(ctx: AmbienceContext) {
    super(ctx, UNDERSEA, Undersea.samples);
    const look = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    const specks = this.motes.points(
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        ...look,
      }),
    );
    this.shafts = new THREE.Mesh(
      // Until the area's own shape (areaGeometry), one with the same attributes, so its shader is built up front.
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({
        uniforms: this.rays,
        vertexShader: RAYS_VERTEX,
        fragmentShader: RAYS_FRAGMENT,
        ...look,
      }),
    );
    this.shafts.position.z = RAYS_Z;
    this.shafts.renderOrder = 1;
    this.group.add(this.current.mesh, this.shafts, this.fish.mesh, specks, this.air.points);
  }

  /** How strong the surge is right now, 0 (still) to 1. */
  get surge(): number {
    return this.active ? this.swell.level : 0;
  }

  /** How many specks there are (more for wider paths; fewer drawn at lower density). */
  get specks(): number {
    return this.motes.count;
  }

  /** How far the water has carried what drifts in it. */
  get drift(): number {
    return this.uniforms.uDrift.value;
  }

  get schools(): FishSchools {
    return this.fish;
  }

  get bubbles(): Bubbles {
    return this.air;
  }

  get water(): WaterCurrent {
    return this.current;
  }

  protected onStart(): void {
    this.scatter(this.motes, PER_UNIT);
    const option = (key: string) => Number(ambienceOption(this.settings, key));
    this.uniforms.uColor.value.set(String(ambienceOption(this.settings, 'color')));
    this.uniforms.uDensity.value = option('density');
    this.rays.uSun.value = option('sun');
    this.air.plenty = option('density');
    this.fish.plenty = option('fish');
  }

  protected onStop(): void {
    this.swell.clear();
    this.fish.clear();
    this.air.clear();
    this.current.clear();
    this.hearRush(0, 1);
    this.settled = false;
  }

  /** The warning: a current gathers; the fish feel it coming, and bolt. */
  protected override onWarning(): void {
    this.fish.bolt();
    this.current.gather();
    this.hearRush(RUSH_GATHER, 1.5);
  }

  protected onAction(): void {
    this.swell.start();
    this.hear(BED_SURGE, SURGE.rise);
    this.current.start();
    this.hearRush(RUSH, 1.5);
  }

  protected override onExit(): void {
    this.swell.release();
    this.hear(BED, SURGE.fall);
    this.current.ebb();
    this.hearRush(0, 2.5);
  }

  protected override onSound(on: boolean): void {
    this.heard = -1;
    if (on) this.hear(BED, 3);
    else {
      this.ctx.audio?.setLoop('underseaBed', 0, 1);
      this.ctx.audio?.setLoop('currentRush', 0, 1);
      this.rush = 0;
    }
  }

  /** The current, welling up from the side it comes from. */
  private hearRush(level: number, fade: number): void {
    if (level === this.rush || !this.sound) return;
    this.rush = level;
    this.sound.audio.setLoop('currentRush', level, fade);
    if (level > 0) this.sound.audio.setLoopPan('currentRush', -this.current.dir * LEAN);
  }

  private hear(level: number, fade: number): void {
    if (level === this.heard || !this.sound) return;
    this.heard = level;
    this.sound.audio.setLoop('underseaBed', level, fade);
  }

  protected override onViewport(pointScale: number): void {
    this.uniforms.uScale.value = pointScale;
  }

  protected onFrame(frame: AmbienceFrame): void {
    const dt = frame.realDt;
    const calm = reducedMotion() ? 0.4 : 1;
    const u = this.uniforms;
    // Wrap before float32 loses precision in the shader.
    u.uTime.value = (u.uTime.value + dt) % 3600;
    this.swell.update(dt);
    // The current waits while the play is paused.
    this.current.update(frame.simDt, frame.world.boundary);
    const flow = frame.simDt > 0 ? this.current.flow : 0;
    u.uDrift.value += (DRIFT + FLOW * flow) * calm * dt;
    u.uBall.value.set(frame.ball ? frame.ball.x : 999, frame.ball ? frame.ball.y : 999);

    if (this.boundary !== frame.world.boundary) {
      this.boundary = frame.world.boundary;
      this.shafts.geometry.dispose();
      this.shafts.geometry = areaGeometry(this.boundary, RAYS_Z);
      this.shafts.geometry.computeBoundingBox();
      this.rays.uTop.value = this.shafts.geometry.boundingBox!.max.y;
    }
    this.rays.uLight.value = RAYS * Number(ambienceOption(this.settings, 'rays')) * (1 + 0.5 * this.swell.level);
    this.rays.uSway.value += flow * 0.25 * calm * dt;
    this.fish.update(dt * calm, flow, this.boundary.bounds, frame.ball);
    if (!this.settled) this.air.settle(this.boundary);
    this.settled = true;
    this.air.update(dt * calm, flow, this.swell.level, this.boundary, frame.ball);
  }
}
