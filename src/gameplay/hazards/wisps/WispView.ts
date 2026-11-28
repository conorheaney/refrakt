import * as THREE from 'three';
import { PADDLE } from '../../config';
import { CAMERA_HOME } from '../../CameraRig';
import { lerp } from '../../../engine/core/math';
import type { ParticleSystem } from '../../../engine/render/ParticleSystem';
import type { World } from '../../World';
import { MAX_WISPS, WISP_DEPTH, type WispQuality, type WispSettings } from './wispInfo';
import type { Wisp } from './wisps';

/**
 * Where the play's wisps are drawn (z): just in front of the bricks, over the fog in front of them (the fog draws its
 * front slice at order 12), so once out of the fog a wisp glows through it. Deeper wisps (Wisp.z) are drawn that far
 * behind this, and the scene's depth hides them behind the bricks. Their parts go back to front: the tails and veils,
 * the far side of the bell, the core glowing inside it, the near side.
 */
export const WISP_Z = 0.95;
const ORDER = { tails: 13, bellBack: 13.3, core: 13.6, bellFront: 13.9 } as const;
/** Where the camera looks from (it holds the gameplay pose): the ribbons are laid out face-on to it. */
const EYE = new THREE.Vector3(0, CAMERA_HOME.y, CAMERA_HOME.z);
const UP = new THREE.Vector3(0, 1, 0);

/**
 * How large a wisp is drawn at size 1 (WispSettings.size multiplies it): every part (bell, core, tails, swish and
 * motes) scales with it, so its proportions hold.
 */
const SCALE = 1.5;
/** The bell's radius at scale 1 (world units): with the tails the wisp is about four units tall, six at SCALE. */
const BELL = 0.68;
/** How far round the sphere the bell's cap goes (radians from the top): a little past the equator, so it curls in. */
const BELL_CAP = Math.PI * 0.6;
/** The bell's height over its width. */
const BELL_SQUASH = 0.84;
/** Where the rim is, in the bell's own space (y up, radius 1, before squashing). */
const RIM_Y = Math.cos(BELL_CAP);

/**
 * A tail or veil hanging from under the bell: where (round the rim, radians, and out from the middle, in bell
 * radii), its length and width at size 1 (world units), its points, how strongly it shows and how much it swishes,
 * and whether it is a veil (wide, short, faint, ruffling) rather than a tail (narrow, long, twisting).
 */
interface RibbonDef {
  readonly angle: number;
  readonly out: number;
  readonly length: number;
  readonly width: number;
  readonly points: number;
  readonly alpha: number;
  readonly swish: number;
  readonly veil: boolean;
}
const RIBBONS: readonly RibbonDef[] = [
  // The main tail, from the heart of the bell: the longest and brightest.
  { angle: 0, out: 0.05, length: 3.2, width: 1.0, points: 22, alpha: 1, swish: 1, veil: false },
  { angle: Math.PI * 0.85, out: 0.34, length: 2.5, width: 0.6, points: 18, alpha: 0.85, swish: 1.15, veil: false },
  // Veils: the bell's skirt trailing from its rim.
  { angle: Math.PI, out: 0.62, length: 1.5, width: 1.25, points: 12, alpha: 0.5, swish: 0.7, veil: true },
  { angle: 0, out: 0.62, length: 1.4, width: 1.25, points: 12, alpha: 0.5, swish: 0.7, veil: true },
  { angle: Math.PI * 0.2, out: 0.36, length: 2.8, width: 0.55, points: 18, alpha: 0.8, swish: 1.3, veil: false },
];
const MOST_POINTS = Math.max(...RIBBONS.map((r) => r.points));
/** Ribbons drawn by quality (the first so many of RIBBONS), and the shaders' detail (0-2). */
const RIBBON_COUNT: Record<WispQuality, number> = { low: 3, medium: 4, high: 5 };
const DETAIL: Record<WispQuality, number> = { low: 0, medium: 1, high: 2 };
const MOTES: Record<WispQuality, number> = { low: 0.35, medium: 0.65, high: 1 };

/**
 * The ribbons' motion (world units and seconds). Each is a chain of points, the first held under the bell, the rest
 * carried along (follow-the-leader with velocity correction, FOLLOW, so a chain neither stretches nor whips about):
 * they trail behind as the wisp swims and swing out when it turns. HANG draws them down and DRAG slows them. Over
 * that, an S-shaped wave swishes down each as it is drawn, in time with the wisp's swimming stroke (Wisp.stroke: one
 * swish a stroke, so the tails time and guide its surges), lagging further down the tail (SWISH: radians along its
 * length, and its sway at the tip as a share of the ribbon's length at rest), wider while the wisp moves
 * (SWISH_MOVING per unit of speed) and while it pulls (SWISH_PULL).
 */
const HANG = 5;
const DRAG = 1.8;
const FOLLOW = 0.9;
const SWISH = { along: 3.6, sway: 0.1 } as const;
const SWISH_MOVING = 0.05;
const SWISH_PULL = 0.06;
const STEP = 1 / 90;
/** How far ahead of its surge the bell contracts (radians of the stroke): the push comes first, then the glide. */
const STROKE_LEAD = 0.7;
/**
 * Turning: the bell swims bell-first, tipping towards where it is heading by up to TILT (radians) at full speed
 * (TILT_SPEED units/second); it swings round to a new heading at TURN (per second), round through the depth of the
 * scene, so reversing it turns about rather than rocking; and it spins slowly about its own axis (SPIN, rad/s).
 */
const TILT = 0.9;
const TILT_SPEED = 1.8;
const TURN = 1.5;
const SPIN = 0.3;
/** It breathes in and out of sight: shown between VISIBLE_LEAST and 1, slowly (and fully while it pulls). */
const VISIBLE_LEAST = 0.6;

const NOISE_GLSL = /* glsl */ `
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
/** Soft cloudy noise, 0-1: one octave at the lowest detail, three at the highest. */
float cloud(vec2 p, int detail) {
  float n = noise(p) * 0.6;
  if (detail >= 1) n += noise(p * 2.13 + 3.7) * 0.28;
  else n += 0.14;
  if (detail >= 2) n += noise(p * 4.37 - 1.9) * 0.12;
  else n += 0.06;
  return n;
}
/**
 * Deep in the scene (haze 0-1) a wisp is dimmer, fainter and bluer, as if seen through the air between. Returns its
 * light (premultiplied) and cover, kept in range. Every input must stay finite (no pow() of a negative, no atan(0, 0)):
 * a single NaN pixel is smeared over the whole screen by the bloom, blacking it out.
 */
vec4 wispOut(vec3 col, float a, float haze) {
  col *= (1.0 - 0.55 * haze) * mix(vec3(1.0), vec3(0.78, 0.88, 1.0), haze);
  a *= 1.0 - 0.45 * haze;
  return vec4(clamp(col, 0.0, 6.0), clamp(a, 0.0, 1.0));
}
`;

const BELL_VERTEX = /* glsl */ `
attribute vec4 aState;
attribute vec2 aLook;
uniform float uTime;
varying vec3 vObj;
varying vec3 vNormal;
varying vec3 vView;
varying vec4 vState;
varying vec2 vLook;
void main() {
  vState = aState;
  vLook = aLook;
  float t = uTime * (1.0 + aState.y * 0.8) + aState.z;
  vec3 p = position;
  // The rim ruffles: a frill rippling round it and rising and falling, flaring out a little.
  float rim = smoothstep(0.1, ${RIM_Y.toFixed(3)}, p.y);
  // Nudged off zero: atan(0, 0) at the crown is undefined (NaN on some GPUs, and NaN times nothing is still NaN).
  float a = atan(p.z, p.x + 1e-4);
  p.xz *= 1.0 + rim * (0.08 + 0.05 * sin(a * 7.0 + t * 2.4) + 0.03 * sin(a * 11.0 - t * 3.3));
  p.y += rim * 0.07 * sin(a * 5.0 - t * 2.9 + aState.z * 2.0);
  vObj = p;
  vec4 view = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  vView = view.xyz;
  vNormal = normalize(mat3(modelViewMatrix * instanceMatrix) * normal);
  gl_Position = projectionMatrix * view;
}
`;

/**
 * The bell: translucent, so it shows most where its surface turns away from the eye (its rim light, like a soap
 * bubble's or a jellyfish's), with cloudy light drifting inside it, faint canals running down from the crown, a
 * brighter lip at the rim and the core's glow filling it from within. The far side (uBack) is drawn first and
 * dimmer, so the bell reads as a hollow 3D shell.
 */
const BELL_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uGlow;
uniform float uBack;
uniform int uDetail;
uniform vec3 uCore;
uniform vec3 uBody;
uniform vec3 uFringe;
varying vec3 vObj;
varying vec3 vNormal;
varying vec3 vView;
varying vec4 vState;
varying vec2 vLook;
${NOISE_GLSL}
void main() {
  float presence = vState.x;
  float pull = vState.y;
  float seed = vState.z;
  float t = uTime * (1.0 + pull * 0.8) + seed;
  vec3 n = normalize(vNormal);
  vec3 v = normalize(-vView);
  // Clamped: rounding can put |n.v| a hair over 1, and pow() of a negative is NaN.
  float facing = clamp(abs(dot(n, v)), 0.0, 1.0);
  float rimLight = pow(1.0 - facing, 2.2);
  // Cloudy light drifting slowly up through it.
  float c = cloud(vec2(vObj.x * 2.3 + vObj.z * 1.4 + seed, vObj.y * 2.8 - t * 0.28), uDetail);
  float lip = smoothstep(0.05, ${RIM_Y.toFixed(3)}, vObj.y);
  float up = clamp((vObj.y - ${RIM_Y.toFixed(3)}) / ${(1 - RIM_Y).toFixed(3)}, 0.0, 1.0);
  // Faint canals running from the crown down to the rim, as in a jellyfish's bell.
  float around = atan(vObj.z, vObj.x + 1e-4);
  float canals = smoothstep(0.82, 1.0, 0.5 + 0.5 * cos(around * 8.0 + sin(vObj.y * 3.0 + seed) * 0.4)) * (1.0 - up * 0.7);
  // The core's light from within, strongest near the heart (a little below the crown).
  vec3 heart = vObj - vec3(0.0, 0.18, 0.0);
  float within = exp(-dot(heart, heart) * 3.2);
  float throb = 0.85 + 0.15 * sin(t * 3.1) + pull * 0.8;

  vec3 col = uBody * (0.16 + 0.42 * c) * (0.7 + 0.3 * up);
  col += mix(uBody, uCore, 0.45) * rimLight * 1.15;
  col += uFringe * pow(rimLight, 5.0) * 0.6;
  col += uBody * (lip * 0.3 + canals * 0.18);
  col += uCore * within * 0.55 * throb;
  float a = 0.07 + 0.42 * rimLight + 0.1 * c + 0.14 * lip + 0.06 * canals;
  if (uBack > 0.5) {
    col *= 0.5;
    a *= 0.55;
  }
  col *= (0.65 + 0.35 * uGlow) * (1.0 + pull * 0.45);

  // Dissolving: the noise eats it away from the rim up.
  float keep = 1.0;
  if (vState.w > 0.5) {
    float erode = noise(vObj.xy * 6.0 + seed) * 0.65 + noise(vObj.zy * 13.0 - seed) * 0.35 + up * 0.25;
    keep = smoothstep(1.0 - presence - 0.12, 1.0 - presence + 0.12, erode);
  }
  float shown = presence * keep * vLook.x;
  gl_FragColor = wispOut(col * shown, a * shown * 0.7, vLook.y);
}
`;

const CORE_VERTEX = /* glsl */ `
attribute vec4 aState;
attribute vec2 aLook;
uniform float uSize;
varying vec2 vUv;
varying vec4 vState;
varying vec2 vLook;
void main() {
  vUv = uv - 0.5;
  vState = aState;
  vLook = aLook;
  vec4 centre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  centre.xy += position.xy * uSize * (0.8 + 0.2 * aState.x) * (1.0 + aState.y * 0.25);
  gl_Position = projectionMatrix * centre;
}
`;

/** The white-hot core inside the bell and the soft light round it: throbbing, hotter while it pulls (for the bloom). */
const CORE_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uGlow;
uniform vec3 uCore;
uniform vec3 uBody;
varying vec2 vUv;
varying vec4 vState;
varying vec2 vLook;
${NOISE_GLSL}
void main() {
  float presence = vState.x;
  float pull = vState.y;
  float t = uTime * (1.0 + pull) + vState.z;
  float r2 = dot(vUv, vUv);
  float throb = 0.82 + 0.18 * sin(t * 3.1) + pull * 0.9;
  vec3 col = uCore * exp(-r2 * 260.0) * 1.1 * throb;
  col += mix(uBody, uCore, 0.6) * exp(-r2 * 38.0) * 0.32 * throb;
  col += uBody * exp(-r2 * 9.0) * 0.07;
  // Additive: light only.
  gl_FragColor = wispOut(col * presence * presence * vLook.x * (0.4 + 0.6 * uGlow), 0.0, vLook.y);
}
`;

const RIBBON_VERTEX = /* glsl */ `
attribute vec2 aUv;
attribute vec4 aInfo;
attribute vec2 aLook;
varying vec2 vUv;
varying vec4 vInfo;
varying vec2 vLook;
void main() {
  vUv = aUv;
  vInfo = aInfo;
  vLook = aLook;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

/**
 * A tail or veil: smoke-soft at its edges, with wisps of brighter smoke streaming down it, a bright filament down a
 * tail's middle, fading in where it leaves the bell and out towards its tip. Its edges take the fringe colour.
 */
const RIBBON_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uGlow;
uniform int uDetail;
uniform vec3 uCore;
uniform vec3 uBody;
uniform vec3 uFringe;
varying vec2 vUv;
varying vec4 vInfo;
varying vec2 vLook;
${NOISE_GLSL}
void main() {
  float s = clamp(vUv.x, 0.0, 1.0);
  float across = min(1.0, abs(vUv.y));
  float presence = vInfo.x;
  float pull = vInfo.y;
  float seed = vInfo.z;
  float strength = abs(vInfo.w);
  float veil = step(1.5, strength);
  strength -= veil * 2.0;
  float t = uTime * (1.0 + pull * 0.6) + seed;

  float edge = 1.0 - smoothstep(0.25, 1.0, across);
  float smoke = cloud(vec2(s * 5.5 - t * 0.4, vUv.y * 1.6 + seed * 0.37), uDetail);
  float streaks = smoothstep(0.3, 0.85, smoke);
  float filament = exp(-across * across * 14.0) * (1.0 - veil);
  float along = smoothstep(0.0, 0.1, s) * pow(1.0 - s, 1.2);

  vec3 col = mix(uBody, uFringe, smoothstep(0.35, 1.0, across) * 0.7);
  col = mix(col, uCore, filament * 0.55 * pow(1.0 - s, 2.0));
  col *= (0.55 + 0.75 * streaks + filament * 0.5) * (0.65 + 0.35 * uGlow) * (1.0 + pull * 0.4);
  float a = edge * (0.3 + 0.7 * streaks) * along * strength;

  // Dissolving: it goes from the tip up, frayed by the smoke.
  if (vInfo.w < 0.0) a *= smoothstep(-0.15, 0.15, presence * 1.3 - s - (smoke - 0.5) * 0.5);
  float shown = presence * vLook.x;
  gl_FragColor = wispOut(col * a * shown * 1.05, a * shown * 0.42, vLook.y);
}
`;

/** One ribbon's chain of points (world units) and their velocities. */
interface Chain {
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
}

/** What the view remembers of each wisp slot between frames. */
interface Slot {
  seed: number;
  live: boolean;
  chains: Chain[];
  /** Which way the bell is heading (radians round the vertical: 0 to the right, π/2 into the scene) and its tilt. */
  heading: number;
  tilt: number;
  spin: number;
  readonly quat: THREE.Quaternion;
  /** Seconds this slot's ribbons have run, for their slow twist. */
  clock: number;
}

/**
 * Draws the will-o'-the-wisps (gameplay/hazards/wisps/wisps.ts) as luminous, jellyfish-like spirits:
 *
 * - a translucent 3D bell (a sphere's cap past its equator), lit at the edges where it turns from the eye, cloudy
 *   inside, faint canals running down it, its rim frilled and rippling, its far side drawn dimmer behind so it reads
 *   as a hollow shell. It swims bell-first in strokes (Wisp.stroke: contracting just before each surge), tips
 *   towards where it is heading, turns about through the depth of the scene when it changes course, and spins slowly;
 * - a white-hot core glowing inside it, throbbing, and hotter while it pulls;
 * - tails and veils of smoke hanging from under it: chains of points carried along behind the bell (so they trail
 *   as it swims, swing out as it turns, and swirl round as it spins) with a slow swish running down them on each
 *   stroke, drawn as soft ribbons that twist as they go. They unfurl as it arrives and fray from their tips as it
 *   goes.
 *
 * It roams back into the scene and out again (Wisp.z): smaller with distance (true perspective), hazier and
 * fainter, and hidden behind the bricks there. It breathes slowly in and out of sight. While its field pulls on a
 * ball it brightens, swims faster and swishes harder, and a stream of motes runs from the ball into it, so the pull
 * can be seen. It sheds motes as it swims, gathers them as it comes and scatters them as it goes. The bell halves,
 * the core and all the ribbons are one draw call each; no lights or textures.
 *
 * `showFields` (the wisp debug panel) also draws each wisp's reach and the paddle's safe zone.
 */
export class WispView {
  private readonly bellFront: THREE.InstancedMesh;
  private readonly bellBack: THREE.InstancedMesh;
  private readonly core: THREE.InstancedMesh;
  private readonly state: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly ribbons: THREE.Mesh;
  private readonly ribbonPos: THREE.BufferAttribute;
  private readonly ribbonUv: THREE.BufferAttribute;
  private readonly ribbonInfo: THREE.BufferAttribute;
  private readonly ribbonLook: THREE.BufferAttribute;
  /** Each ribbon's first vertex in the shared ribbon buffers (two vertices per point). */
  private readonly ribbonStart: number[] = [];
  private readonly materials: THREE.ShaderMaterial[] = [];
  private readonly uniforms = {
    uTime: { value: 0 },
    uGlow: { value: 1 },
    uDetail: { value: DETAIL.high },
    uCore: { value: new THREE.Color() },
    uBody: { value: new THREE.Color() },
    uFringe: { value: new THREE.Color() },
  };
  private readonly coreSize = { value: BELL * 2.6 };
  private readonly slots: Slot[];
  /** Scratch for the chain solver: where each point was, and how far the solver moved it. */
  private readonly was = {
    x: new Float32Array(MOST_POINTS),
    y: new Float32Array(MOST_POINTS),
    z: new Float32Array(MOST_POINTS),
  };
  private readonly moved = {
    x: new Float32Array(MOST_POINTS),
    y: new Float32Array(MOST_POINTS),
    z: new Float32Array(MOST_POINTS),
  };
  private readonly matrix = new THREE.Matrix4();
  private readonly spinQuat = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  private readonly pos = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly tangent = new THREE.Vector3();
  private readonly across = new THREE.Vector3();
  private readonly mote = new THREE.Color();
  private readonly hsl = { h: 0, s: 0, l: 0 };
  private coreHex = '';
  private bodyHex = '';
  private time = 0;
  /** Debug: each wisp's field and the safe zone. Made the first time they are asked for. */
  showFields = false;
  private fields: { rings: THREE.LineLoop[]; safe: THREE.Line } | null = null;

  constructor(private readonly scene: THREE.Scene) {
    const shared = this.uniforms;
    const material = (
      vertexShader: string,
      fragmentShader: string,
      extra: Record<string, THREE.IUniform> = {},
      side: THREE.Side = THREE.FrontSide,
    ): THREE.ShaderMaterial => {
      const m = new THREE.ShaderMaterial({
        uniforms: { ...shared, ...extra },
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        // Tested against the scene's depth, so a wisp deep in the scene is hidden behind the bricks.
        depthTest: true,
        side,
        // Premultiplied: each part partly hides what is behind it (so it keeps its colour over fog and bright
        // scenery) and adds its light.
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      });
      this.materials.push(m);
      return m;
    };

    // The bell: its far and near sides as two instanced meshes over one geometry, sharing their state.
    const bell = new THREE.SphereGeometry(1, 56, 28, 0, Math.PI * 2, 0, BELL_CAP);
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(MAX_WISPS * 4), 4);
    this.state.setUsage(THREE.DynamicDrawUsage);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(MAX_WISPS * 2), 2);
    this.look.setUsage(THREE.DynamicDrawUsage);
    bell.setAttribute('aState', this.state);
    bell.setAttribute('aLook', this.look);
    const instanced = (geometry: THREE.BufferGeometry, m: THREE.ShaderMaterial, order: number): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geometry, m, MAX_WISPS);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.count = 0;
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    };
    this.bellBack = instanced(
      bell,
      material(BELL_VERTEX, BELL_FRAGMENT, { uBack: { value: 1 } }, THREE.BackSide),
      ORDER.bellBack,
    );
    this.bellFront = instanced(bell, material(BELL_VERTEX, BELL_FRAGMENT, { uBack: { value: 0 } }), ORDER.bellFront);

    const quad = new THREE.PlaneGeometry(1, 1);
    quad.setAttribute('aState', this.state);
    quad.setAttribute('aLook', this.look);
    this.core = instanced(quad, material(CORE_VERTEX, CORE_FRAGMENT, { uSize: this.coreSize }), ORDER.core);

    // The ribbons: every ribbon of every wisp in one strip buffer, rewritten each frame.
    let vertices = 0;
    const index: number[] = [];
    for (let k = 0; k < MAX_WISPS; k++)
      for (const def of RIBBONS) {
        this.ribbonStart.push(vertices);
        for (let i = 0; i < def.points - 1; i++) {
          const a = vertices + i * 2;
          index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
        vertices += def.points * 2;
      }
    const dynamic = (size: number): THREE.BufferAttribute =>
      new THREE.BufferAttribute(new Float32Array(vertices * size), size).setUsage(THREE.DynamicDrawUsage);
    this.ribbonPos = dynamic(3);
    this.ribbonUv = dynamic(2);
    this.ribbonInfo = dynamic(4);
    this.ribbonLook = dynamic(2);
    const ribbonGeometry = new THREE.BufferGeometry();
    ribbonGeometry.setAttribute('position', this.ribbonPos);
    ribbonGeometry.setAttribute('aUv', this.ribbonUv);
    ribbonGeometry.setAttribute('aInfo', this.ribbonInfo);
    ribbonGeometry.setAttribute('aLook', this.ribbonLook);
    ribbonGeometry.setIndex(index);
    this.ribbons = new THREE.Mesh(ribbonGeometry, material(RIBBON_VERTEX, RIBBON_FRAGMENT, {}, THREE.DoubleSide));
    this.ribbons.frustumCulled = false;
    this.ribbons.renderOrder = ORDER.tails;
    this.ribbons.visible = false;
    scene.add(this.ribbons);

    this.slots = Array.from({ length: MAX_WISPS }, () => ({
      seed: -1,
      live: false,
      chains: RIBBONS.map((def) => ({
        x: new Float32Array(def.points),
        y: new Float32Array(def.points),
        z: new Float32Array(def.points),
        vx: new Float32Array(def.points),
        vy: new Float32Array(def.points),
        vz: new Float32Array(def.points),
      })),
      heading: 0,
      tilt: 0,
      spin: 0,
      quat: new THREE.Quaternion(),
      clock: 0,
    }));
  }

  update(world: World, alpha: number, simDt: number, particles: ParticleSystem): void {
    const wisps = world.wisps;
    const s = wisps.settings;
    this.time += simDt;
    this.applyLook(s);
    const ribbonCount = RIBBON_COUNT[s.quality];
    const motes = MOTES[s.quality];
    const state = this.state.array as Float32Array;
    const look = this.look.array as Float32Array;
    let n = 0;
    for (let k = 0; k < wisps.items.length; k++) {
      const w = wisps.items[k];
      const slot = this.slots[k];
      if (!w.active) {
        slot.live = false;
        this.hideRibbons(k);
        continue;
      }
      const x = lerp(w.px, w.x, alpha);
      const y = lerp(w.py, w.y, alpha);
      const z = WISP_Z + lerp(w.pz, w.z, alpha);
      const fresh = !slot.live || slot.seed !== w.seed;
      if (fresh) {
        slot.live = true;
        slot.seed = w.seed;
        slot.heading = Math.PI / 2;
        slot.tilt = 0;
        slot.spin = w.seed;
        slot.clock = 0;
      }
      if (simDt > 0 || fresh) this.steer(slot, w, simDt);

      // Contracting (beat > 0: narrower and taller) just ahead of each surge of its stroke; it arrives smaller and
      // swells into being with a slight overshoot; pulling, it swells a little.
      const beat = Math.sin(w.stroke + STROKE_LEAD);
      const arrive = w.dissolving ? 1 : easeOutBack(w.presence);
      const scale = s.size * SCALE;
      const size = BELL * scale * (0.55 + 0.45 * arrive) * (1 + w.influence * 0.1);
      const wide = size * (1 - 0.09 * beat);
      const tall = size * BELL_SQUASH * (1 + 0.08 * beat);
      this.pos.set(x, y, z);
      this.scale.set(wide, tall, wide);
      this.matrix.compose(this.pos, slot.quat, this.scale);
      this.bellFront.setMatrixAt(n, this.matrix);
      this.bellBack.setMatrixAt(n, this.matrix);
      this.v.set(0, 0.12 * size, 0).applyQuaternion(slot.quat);
      this.matrix.makeTranslation(x + this.v.x, y + this.v.y, z + this.v.z);
      this.core.setMatrixAt(n, this.matrix);
      // Breathing in and out of sight (fully there while it pulls), and hazier the deeper it is.
      const breathe = 0.5 + 0.5 * Math.sin(this.time * 0.37 + w.seed) * Math.sin(this.time * 0.23 + w.seed * 1.3);
      const visible = Math.max(VISIBLE_LEAST + (1 - VISIBLE_LEAST) * breathe, Math.min(1, 0.6 + w.influence));
      const haze = Math.min(1, Math.max(0, -w.z / WISP_DEPTH));
      state.set([w.presence, w.influence, w.seed, w.dissolving ? 1 : 0], n * 4);
      look.set([visible, haze], n * 2);
      n++;

      // The ribbons, hung from under the bell as it tips, turns and pulses.
      const speed = Math.hypot(w.vx, w.vy, w.vz);
      const unfurl = w.dissolving ? 1 : 0.3 + 0.7 * w.presence;
      for (let r = 0; r < RIBBONS.length; r++) {
        if (r >= ribbonCount) {
          this.hideRibbon(k, r);
          continue;
        }
        const def = RIBBONS[r];
        this.v
          .set(Math.cos(def.angle) * def.out * wide, RIM_Y * 0.85 * tall, Math.sin(def.angle) * def.out * wide)
          .applyQuaternion(slot.quat);
        const ax = x + this.v.x;
        const ay = y + this.v.y;
        const az = z + this.v.z;
        const seg = (def.length * scale * unfurl) / (def.points - 1);
        const chain = slot.chains[r];
        if (fresh) hangChain(chain, ax, ay, az, seg);
        if (simDt > 0) this.swing(chain, def.points, ax, ay, az, seg, simDt);
        const sway = def.length * scale * (SWISH.sway + Math.min(2, speed) * SWISH_MOVING + w.influence * SWISH_PULL);
        this.writeRibbon(k, r, chain, def, scale, w, slot.clock, sway, visible, haze);
      }
      if (simDt > 0) slot.clock += simDt;

      if (simDt <= 0) continue;
      this.shed(w, x, y, z, simDt * motes * visible, s, particles);
      if (w.influence > 0.06) this.stream(world, x, y, z, w.influence, alpha, simDt * motes, s, particles);
    }
    for (const mesh of [this.bellFront, this.bellBack, this.core]) {
      mesh.count = n;
      mesh.visible = n > 0;
      if (n > 0) mesh.instanceMatrix.needsUpdate = true;
    }
    this.ribbons.visible = n > 0;
    if (n > 0) {
      this.state.needsUpdate = true;
      this.look.needsUpdate = true;
      this.ribbonPos.needsUpdate = true;
      this.ribbonUv.needsUpdate = true;
      this.ribbonInfo.needsUpdate = true;
      this.ribbonLook.needsUpdate = true;
    }
    this.updateFields(world, alpha);
  }

  /**
   * Turns the bell towards where the wisp is swimming: tipped towards its heading by more the faster it goes, the
   * heading swinging round (the short way, through the depth of the scene) rather than snapping, and spinning slowly.
   */
  private steer(slot: Slot, w: Wisp, dt: number): void {
    const flat = Math.hypot(w.vx, w.vz);
    if (flat > 0.05) {
      const target = Math.atan2(-w.vz, w.vx);
      let turn = target - slot.heading;
      turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
      // Dead about: turn the same way each time for this wisp, round into the scene or out of it.
      if (Math.abs(Math.abs(turn) - Math.PI) < 0.05) turn = Math.PI * (w.seed % 2 < 1 ? 1 : -1);
      slot.heading += turn * Math.min(1, dt * TURN);
    }
    const tilt = TILT * Math.min(1, flat / TILT_SPEED) * (1 + 0.15 * Math.sin(w.stroke));
    slot.tilt += (tilt - slot.tilt) * Math.min(1, dt * 2);
    slot.spin += dt * SPIN;
    const st = Math.sin(slot.tilt);
    this.axis.set(st * Math.cos(slot.heading), Math.cos(slot.tilt), -st * Math.sin(slot.heading));
    slot.quat.setFromUnitVectors(UP, this.axis);
    this.spinQuat.setFromAxisAngle(UP, slot.spin);
    slot.quat.multiply(this.spinQuat);
  }

  /** Colours, glow, size and detail; the colours re-read only when they change. */
  private applyLook(s: WispSettings): void {
    const u = this.uniforms;
    u.uTime.value = this.time;
    u.uGlow.value = s.glow;
    u.uDetail.value = DETAIL[s.quality];
    this.coreSize.value = BELL * 2.6 * s.size * SCALE;
    if (s.coreColor !== this.coreHex || s.flameColor !== this.bodyHex) {
      this.coreHex = s.coreColor;
      this.bodyHex = s.flameColor;
      u.uCore.value.set(s.coreColor);
      u.uBody.value.set(s.flameColor);
      // The fringe: the body's colour turned a little towards violet, for the soft iridescent edges.
      u.uBody.value.getHSL(this.hsl);
      u.uFringe.value.setHSL((this.hsl.h + 0.16) % 1, Math.min(1, this.hsl.s * 0.8 + 0.25), this.hsl.l * 0.85);
    }
  }

  /**
   * Moves a ribbon's chain on by `dt` (follow-the-leader with velocity correction): the first point is held under
   * the bell (ax, ay, az); each other point carries on as it was going (damped) and is drawn down, then is put back
   * its segment's length from the point above. Each point's new velocity is how far it really went, less a share
   * (FOLLOW) of the correction made to the point below it, which keeps the chain from whipping or gaining energy.
   */
  private swing(chain: Chain, n: number, ax: number, ay: number, az: number, seg: number, dt: number): void {
    const { x, y, z, vx, vy, vz } = chain;
    const was = this.was;
    const moved = this.moved;
    const steps = Math.max(1, Math.ceil(dt / STEP));
    const h = dt / steps;
    const damp = Math.exp(-DRAG * h);
    for (let step = 0; step < steps; step++) {
      x[0] = ax;
      y[0] = ay;
      z[0] = az;
      for (let i = 1; i < n; i++) {
        was.x[i] = x[i];
        was.y[i] = y[i];
        was.z[i] = z[i];
        vx[i] *= damp;
        vy[i] = vy[i] * damp - HANG * h;
        vz[i] *= damp;
        const px = x[i] + vx[i] * h;
        const py = y[i] + vy[i] * h;
        const pz = z[i] + vz[i] * h;
        const ox = px - x[i - 1];
        const oy = py - y[i - 1];
        const oz = pz - z[i - 1];
        const d = Math.hypot(ox, oy, oz) || 1e-6;
        x[i] = x[i - 1] + (ox / d) * seg;
        y[i] = y[i - 1] + (oy / d) * seg;
        z[i] = z[i - 1] + (oz / d) * seg;
        moved.x[i] = x[i] - px;
        moved.y[i] = y[i] - py;
        moved.z[i] = z[i] - pz;
      }
      for (let i = 1; i < n; i++) {
        const below = i < n - 1 ? FOLLOW : 0;
        const j = Math.min(n - 1, i + 1);
        vx[i] = (x[i] - was.x[i] - below * moved.x[j]) / h;
        vy[i] = (y[i] - was.y[i] - below * moved.y[j]) / h;
        vz[i] = (z[i] - was.z[i] - below * moved.z[j]) / h;
      }
    }
  }

  /**
   * Writes a ribbon's strip: two vertices a point, either side of it, across the line it runs along and face-on to
   * the eye, its width tapering to the tip, the whole swished sideways by an S-shaped wave running down it in time
   * with the wisp's stroke (`sway`: how far its tip swings, world units). A tail's width swells and narrows down its
   * length (it twists, seen edge-on and then face-on); a veil ruffles.
   */
  private writeRibbon(
    k: number,
    r: number,
    chain: Chain,
    def: RibbonDef,
    size: number,
    wisp: Wisp,
    clock: number,
    sway: number,
    visible: number,
    haze: number,
  ): void {
    const { presence, influence: pull, seed, dissolving, stroke } = wisp;
    const pos = this.ribbonPos.array as Float32Array;
    const uv = this.ribbonUv.array as Float32Array;
    const info = this.ribbonInfo.array as Float32Array;
    const look = this.ribbonLook.array as Float32Array;
    const start = this.ribbonStart[k * RIBBONS.length + r];
    const { x, y, z } = chain;
    const n = def.points;
    const phase = seed * 0.37 + r * 2.3;
    // The tails swish nearly together, each a little after the last, so the stroke reads as one movement.
    const lag = r * 0.45;
    const strength = (def.alpha + (def.veil ? 2 : 0)) * (dissolving ? -1 : 1);
    const t = this.tangent;
    const side = this.across;
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(n - 1, i + 1);
      t.set(x[i1] - x[i0], y[i1] - y[i0], z[i1] - z[i0]);
      // Across the ribbon, face-on to the eye.
      side.set(EYE.x - x[i], EYE.y - y[i], EYE.z - z[i]).cross(t);
      if (side.lengthSq() < 1e-12) side.set(1, 0, 0);
      side.normalize();
      // The swish: across the ribbon, growing towards the tip, so it curls in an S as the wave runs down it.
      const wave = Math.sin(stroke - lag - f * SWISH.along * def.swish) * sway * f ** 1.2;
      const cx = x[i] + side.x * wave;
      const cy = y[i] + side.y * wave;
      const cz = z[i] + side.z * wave;
      let w = def.width * size;
      if (def.veil) w *= (1 - f) ** 0.7 * (0.75 + 0.25 * Math.sin(f * 7 - clock * 1.1 + phase));
      else w *= (1 - f) ** 1.15 * (0.35 + 0.65 * Math.abs(Math.cos(f * 3.4 - clock * 0.6 + phase)));
      w *= 0.5;
      const v = start + i * 2;
      pos.set(
        [cx - side.x * w, cy - side.y * w, cz - side.z * w, cx + side.x * w, cy + side.y * w, cz + side.z * w],
        v * 3,
      );
      uv.set([f, -1, f, 1], v * 2);
      info.set([presence, pull, seed + r * 17.3, strength, presence, pull, seed + r * 17.3, strength], v * 4);
      look.set([visible, haze, visible, haze], v * 2);
    }
  }

  private hideRibbons(k: number): void {
    for (let r = 0; r < RIBBONS.length; r++) this.hideRibbon(k, r);
  }

  /** Collapses a ribbon's strip to nothing (no area, nothing drawn). */
  private hideRibbon(k: number, r: number): void {
    const start = this.ribbonStart[k * RIBBONS.length + r];
    const count = RIBBONS[r].points * 2;
    (this.ribbonPos.array as Float32Array).fill(0, start * 3, (start + count) * 3);
    (this.ribbonInfo.array as Float32Array).fill(0, start * 4, (start + count) * 4);
  }

  /** The motes a wisp sheds this frame (`dt` already scaled by quality and how visible it is). */
  private shed(w: Wisp, x: number, y: number, z: number, dt: number, s: WispSettings, particles: ParticleSystem): void {
    const { presence, influence: pull, dissolving } = w;
    const size = s.size * SCALE;
    const arriving = !dissolving && presence < 1;
    const rate = 5 + pull * 26 + (dissolving ? 70 : 0) + (arriving ? 24 : 0);
    const count = Math.floor(rate * dt + Math.random());
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      this.pickMote();
      const bright = 1.1 + s.glow * 0.6 + pull * 0.8;
      let px = x;
      let py = y;
      let mx: number;
      let my: number;
      if (arriving) {
        // Drawn in from the fog around it, gathering into the bell.
        const d = (1.2 + Math.random()) * size;
        px += Math.cos(a) * d;
        py += Math.sin(a) * d;
        mx = -Math.cos(a) * d * 1.1;
        my = -Math.sin(a) * d * 1.1;
      } else if (dissolving) {
        // Scattered outwards and upwards, slow and spectral.
        const v = (0.5 + Math.random() * 1.4) * size;
        px += Math.cos(a) * 0.6 * size;
        py += Math.sin(a) * 0.5 * size - Math.random() * 1.5 * size;
        mx = Math.cos(a) * v;
        my = Math.sin(a) * v + 0.4;
      } else {
        // Sparks drifting off the bell and down the tails, left behind as it swims.
        const v = 0.15 + Math.random() * 0.35 + pull;
        px += (Math.random() - 0.5) * 1.1 * size;
        py += (0.3 - Math.random() * 2.2) * size;
        mx = Math.cos(a) * v * 0.4 - w.vx * 0.35;
        my = Math.sin(a) * v * 0.4 + 0.15 - w.vy * 0.35;
      }
      particles.emit(
        px,
        py,
        z,
        mx,
        my,
        0,
        this.mote.r * bright,
        this.mote.g * bright,
        this.mote.b * bright,
        (0.05 + Math.random() * 0.08) * size,
        dissolving ? 0.9 + Math.random() * 0.9 : 0.7 + Math.random() * 0.9,
        dissolving ? 0.8 : 1.3,
        -0.25,
      );
    }
  }

  /** While it pulls: motes streaming from each ball in its reach into it, so the pull can be seen. */
  private stream(
    world: World,
    x: number,
    y: number,
    z: number,
    pull: number,
    alpha: number,
    dt: number,
    s: WispSettings,
    particles: ParticleSystem,
  ): void {
    const reach = s.radius * s.radius;
    for (const b of world.balls.items) {
      if (!b.active || b.stuck) continue;
      const bx = lerp(b.px, b.x, alpha);
      const by = lerp(b.py, b.y, alpha);
      const dx = x - bx;
      const dy = y - by;
      const d2 = dx * dx + dy * dy;
      if (d2 >= reach) continue;
      const count = Math.floor(70 * pull * dt + Math.random());
      const d = Math.sqrt(d2) || 1;
      for (let i = 0; i < count; i++) {
        // Mostly near the ball, drawn along the line into the wisp, wavering a little.
        const f = Math.random() * Math.random() * 0.8;
        const side = (Math.random() - 0.5) * 0.4;
        const speed = 3 + Math.random() * 3;
        this.pickMote();
        const bright = 1.6 + pull;
        particles.emit(
          bx + dx * f - (dy / d) * side,
          by + dy * f + (dx / d) * side,
          lerp(WISP_Z, z, f),
          (dx / d) * speed,
          (dy / d) * speed,
          0,
          this.mote.r * bright,
          this.mote.g * bright,
          this.mote.b * bright,
          0.05 + Math.random() * 0.06,
          Math.min(0.6, (d * (1 - f)) / speed),
          0.3,
          0,
        );
      }
    }
  }

  /** A mote's colour: white-hot, the body's colour or its violet fringe. */
  private pickMote(): void {
    const r = Math.random();
    const u = this.uniforms;
    if (r < 0.35) this.mote.copy(u.uCore.value);
    else if (r < 0.8) this.mote.copy(u.uBody.value);
    else this.mote.copy(u.uFringe.value);
  }

  private updateFields(world: World, alpha: number): void {
    if (!this.showFields) {
      if (this.fields) {
        for (const ring of this.fields.rings) ring.visible = false;
        this.fields.safe.visible = false;
      }
      return;
    }
    const fields = this.fields ?? this.makeFields();
    const wisps = world.wisps;
    const s = wisps.settings;
    for (let k = 0; k < wisps.items.length; k++) {
      const w = wisps.items[k];
      const ring = fields.rings[k];
      ring.visible = w.active;
      if (!w.active) continue;
      ring.position.set(lerp(w.px, w.x, alpha), lerp(w.py, w.y, alpha), WISP_Z + lerp(w.pz, w.z, alpha));
      ring.scale.setScalar(s.radius);
      (ring.material as THREE.LineBasicMaterial).color.setRGB(0.3 + w.influence, 1, 0.8 - w.influence * 0.6);
    }
    fields.safe.visible = true;
    fields.safe.position.y = world.paddle.y + PADDLE.halfH + s.safeZone;
  }

  private makeFields(): NonNullable<WispView['fields']> {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      points.push(new THREE.Vector3(Math.cos(a), Math.sin(a), 0));
    }
    const circle = new THREE.BufferGeometry().setFromPoints(points);
    const rings = Array.from({ length: MAX_WISPS }, () => {
      const ring = new THREE.LineLoop(
        circle,
        new THREE.LineBasicMaterial({ color: 0x7affd8, transparent: true, opacity: 0.7, depthTest: false }),
      );
      ring.renderOrder = 20;
      ring.visible = false;
      this.scene.add(ring);
      return ring;
    });
    const line = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-30, 0, WISP_Z),
      new THREE.Vector3(30, 0, WISP_Z),
    ]);
    const safe = new THREE.Line(
      line,
      new THREE.LineBasicMaterial({ color: 0xff6a8a, transparent: true, opacity: 0.6, depthTest: false }),
    );
    safe.renderOrder = 20;
    this.scene.add(safe);
    this.fields = { rings, safe };
    return this.fields;
  }

  /** Frees the GPU resources. */
  dispose(): void {
    for (const mesh of [this.bellFront, this.bellBack, this.core, this.ribbons]) this.scene.remove(mesh);
    this.bellFront.geometry.dispose();
    this.core.geometry.dispose();
    this.ribbons.geometry.dispose();
    for (const m of this.materials) m.dispose();
    if (this.fields) {
      for (const ring of this.fields.rings) {
        this.scene.remove(ring);
        (ring.material as THREE.Material).dispose();
      }
      this.fields.rings[0]?.geometry.dispose();
      this.scene.remove(this.fields.safe);
      this.fields.safe.geometry.dispose();
      (this.fields.safe.material as THREE.Material).dispose();
      this.fields = null;
    }
  }
}

/** A chain hung straight down from (x, y, z), at rest. */
function hangChain(chain: Chain, x: number, y: number, z: number, seg: number): void {
  for (let i = 0; i < chain.x.length; i++) {
    chain.x[i] = x;
    chain.y[i] = y - i * seg;
    chain.z[i] = z;
    chain.vx[i] = chain.vy[i] = chain.vz[i] = 0;
  }
}

/** 0 to 1 with a slight overshoot past 1 before settling (the bell swelling into being). */
function easeOutBack(t: number): number {
  const c = 1.4;
  const u = t - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
}
