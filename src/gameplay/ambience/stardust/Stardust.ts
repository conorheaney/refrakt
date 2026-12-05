import * as THREE from 'three';
import { BACKDROP_LIGHT_GLSL } from '../../../engine/render/BackdropLights';
import { reducedMotion } from '../../../engine/reducedMotion';
import type { NoiseBed } from '../../../engine/audio/AudioEngine';
import {
  between,
  envelope,
  FRONT_FADE,
  PATH_GLSL,
  particleDepth,
  Ambience,
  type AmbienceContext,
  type AmbienceFrame,
} from '../Ambience';
import { ambienceOption } from '../settings';
import { SOLAR_WIND, STARDUST, STARDUST_SPREAD } from './stardustInfo';

/** Specks drift both in front of the bricks and well behind them (see particleDepth). */
const Z_MIN = -8;
const Z_MAX = 3.5;
/** Specks per world unit of width at full density, and the most there can be. */
const PER_UNIT = 30;
const MAX_SPECKS = 1600;
/** Each line's specks wander within a band this much wider than the line at either end (wrapping round). */
const BAND = 3;
/** Speck diameter in world units, before per-speck variation. */
const SIZE = 0.075;
/** Sideways drift, world units per second: the calm's slow drift, and what the solar wind adds at its height. */
const DRIFT = 0.18;
const WIND = 6.5;
/** How far the backdrop's light reaches the specks, as a multiple of its glow's reach, and how much it brightens them. */
const LIGHT_REACH = 3;
const LIGHT_GAIN = 1.5;

/** Meteors: the most crossing at once, how many a second at the wind's height, speed, length and life. */
const METEORS = 4;
const METEOR_RATE = 1.1;
const METEOR_SPEED = 34;
const METEOR_LENGTH = 3.2;
const METEOR_LIFE: readonly [number, number] = [0.45, 0.8];
/** Meteors cross far behind the bricks. */
const METEOR_Z = -7;

/** The hum of the void (a low noise bed): calm, glimmering (the warning) and in the wind. */
const HUM = { calm: 0.05, warning: 0.1, wind: 0.16 } as const;

const VERTEX = /* glsl */ `
${PATH_GLSL}
${BACKDROP_LIGHT_GLSL}
uniform float uTime;
uniform float uDrift;
uniform float uWind;
uniform float uStir;
uniform float uSize;
uniform float uScale;
uniform float uDensity;
uniform vec2 uBall;
uniform vec3 uColor;
/** Where each speck's band starts and how wide it is (on the paths' plane). */
attribute vec2 aBand;
/** Each speck: its own variation, phase, place up or down the band (-1 to 1), and its place in the density (0-1). */
attribute vec4 aRand;
varying float vAlpha;
varying vec3 vColor;

void main() {
  if (aRand.w > uDensity) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // thinned out: off screen
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    return;
  }
  float z = position.z;
  float near = clamp((z - ${Z_MIN.toFixed(1)}) / ${(Z_MAX - Z_MIN).toFixed(1)}, 0.0, 1.0);
  float k = depthScale(z);
  vec3 start = fromPath(position.xy, z);
  // Weightless: each speck wanders slowly about its place, on its own rhythm.
  float wx = sin(uTime * (0.07 + 0.08 * aRand.x) + aRand.y) * 0.9 + sin(uTime * 0.23 + aRand.y * 3.0) * 0.25;
  float wy = cos(uTime * (0.06 + 0.07 * aRand.x) + aRand.y * 1.7) * 0.7;
  // Near specks move faster across the screen than far ones: parallax sells the depth.
  float drift = uDrift * (0.5 + 0.5 * near + 0.3 * aRand.x);
  float left = uCam.x + (aBand.x - uCam.x) * k;
  float width = aBand.y * k;
  float u = mod(start.x - left + drift + wx, width);
  vec3 p = vec3(left + u, start.y + (aRand.z * ${STARDUST_SPREAD.toFixed(1)} + wy) * k, z);
  // The ball brushes specks near the play aside.
  vec2 d = p.xy - uBall;
  float dl = length(d);
  p.xy += d / max(dl, 0.001) * (1.0 - smoothstep(0.0, 1.8, dl)) * (1.0 - smoothstep(0.0, 4.0, abs(z))) * 0.9;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vec4 clip = projectionMatrix * mv;
  gl_Position = clip;
  gl_PointSize = max(1.0, uSize * (0.5 + aRand.x) * (0.7 + 0.6 * near) * uScale / -mv.z);
  // They glimmer as the wind comes (uStir), and shine in it.
  float twinkle = 0.75 + (0.25 + 0.35 * uStir) * sin(uTime * (1.5 + 2.5 * aRand.x + 4.0 * uStir) + aRand.y * 5.0);
  float edge = smoothstep(0.0, 1.5, u) * smoothstep(width, width - 1.5, u);
  float front = z > 0.0 ? ${FRONT_FADE.toFixed(2)} : 1.0;
  vAlpha = edge * front * twinkle * (0.35 + 0.65 * aRand.x);
  // Their own faint colour, and the backdrop's light where it reaches them (a sun, a lamp in the frame).
  vec3 lit = backdropLight(clip.xy / clip.w * 0.5 + 0.5, ${LIGHT_REACH.toFixed(1)});
  vColor = uColor * (0.32 + 0.4 * uWind) + lit * ${LIGHT_GAIN.toFixed(2)};
}
`;

const FRAGMENT = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
  float a = vAlpha * (1.0 - smoothstep(0.3, 1.0, length(gl_PointCoord - 0.5) * 2.0));
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor, a);
}
`;

/** One meteor crossing: where its head is, where it is going, and how far through its life. */
interface Meteor {
  x: number;
  y: number;
  dx: number;
  dy: number;
  age: number;
  life: number;
}

/**
 * Stardust: fine specks drifting weightless along the stardust's paths, in one draw call animated on the GPU,
 * additive so they shine against the dark. They take the backdrop's light where it reaches them (BackdropLights:
 * a painted sun, the lamps of a frame), warming and brightening near it, whatever world they are in. The ball
 * brushes them aside. Its pulse is a solar wind: the specks glimmer as it comes (the warning), then stream across the
 * scene, brighter, while meteors flash by far behind the bricks; heard as the low hum of the void rising to a rush.
 */
export class Stardust extends Ambience {
  static readonly info = STARDUST;
  static readonly samples = {};

  private readonly geometry = new THREE.BufferGeometry();
  private readonly starts = new Float32Array(MAX_SPECKS * 3);
  private readonly band = new Float32Array(MAX_SPECKS * 2);
  private readonly startAttr = new THREE.BufferAttribute(this.starts, 3);
  private readonly bandAttr = new THREE.BufferAttribute(this.band, 2);
  private readonly uniforms = {
    ...this.pathUniforms,
    ...this.ctx.backdropLights.uniforms,
    uTime: { value: 0 },
    uDrift: { value: 0 },
    uWind: { value: 0 },
    uStir: { value: 0 },
    uSize: { value: SIZE },
    uScale: { value: 600 },
    uDensity: { value: 1 },
    uBall: { value: new THREE.Vector2(999, 999) },
    uColor: { value: new THREE.Color() },
  };
  private readonly meteorPos = new Float32Array(METEORS * 2 * 3);
  private readonly meteorColor = new Float32Array(METEORS * 2 * 3);
  private readonly meteorGeometry = new THREE.BufferGeometry();
  private readonly meteors: Meteor[] = [];
  private time = 0;
  private drift = 0;
  /** The solar wind now, 0-1; seconds since it began (-1: none) and how long it holds. */
  private windNow = 0;
  private windAge = -1;
  private windHold = 0;
  /** The glimmer before the wind: 0-1, rising over the warning. */
  private stir = 0;
  private stirRate = 0;
  private untilMeteor = 0;
  private hum: NoiseBed | null = null;

  constructor(ctx: AmbienceContext) {
    super(ctx, STARDUST, Stardust.samples);
    const rand = new Float32Array(MAX_SPECKS * 4);
    for (let i = 0; i < MAX_SPECKS; i++) {
      this.starts[i * 3 + 2] = particleDepth(Z_MIN, Z_MAX);
      rand[i * 4] = Math.random();
      rand[i * 4 + 1] = Math.random() * Math.PI * 2;
      rand[i * 4 + 2] = Math.random() * 2 - 1;
      rand[i * 4 + 3] = Math.random();
    }
    const geometry = this.geometry;
    geometry.setAttribute('position', this.startAttr);
    geometry.setAttribute('aBand', this.bandAttr);
    geometry.setAttribute('aRand', new THREE.BufferAttribute(rand, 4));
    const specks = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    // Specks are placed in the vertex shader, so the geometry's bounds say nothing about what is on screen.
    specks.frustumCulled = false;
    specks.renderOrder = 10;

    this.meteorGeometry.setAttribute('position', new THREE.BufferAttribute(this.meteorPos, 3));
    this.meteorGeometry.setAttribute('color', new THREE.BufferAttribute(this.meteorColor, 3));
    const meteors = new THREE.LineSegments(
      this.meteorGeometry,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    meteors.frustumCulled = false;
    meteors.renderOrder = 9;
    this.group.add(specks, meteors);
  }

  /** How strong the solar wind is right now, 0 (calm) to 1. */
  get wind(): number {
    return this.active ? this.windNow : 0;
  }

  /** How many specks there are (more for wider paths; fewer drawn at lower density). */
  get specks(): number {
    return this.geometry.drawRange.count;
  }

  /** Where speck `i` starts on its path, and the band (left, width) it wanders in. */
  speck(i: number): { x: number; y: number; left: number; width: number } {
    return { x: this.starts[i * 3], y: this.starts[i * 3 + 1], left: this.band[i * 2], width: this.band[i * 2 + 1] };
  }

  /** Meteors crossing now. */
  get meteorCount(): number {
    return this.meteors.length;
  }

  protected onStart(fresh: boolean): void {
    let width = 0;
    for (let p = 0; p < this.pathCount; p++) {
      const [left, right] = this.pathSpan(p);
      width += right - left + 2 * BAND;
    }
    const count = Math.min(MAX_SPECKS, Math.round(width * PER_UNIT));
    for (let i = 0; i < count; i++) {
      const at = this.pointOnPaths();
      const [left, right] = this.pathSpan(at.path);
      this.starts[i * 3] = at.x;
      this.starts[i * 3 + 1] = at.y;
      this.band[i * 2] = left - BAND;
      this.band[i * 2 + 1] = right - left + 2 * BAND;
    }
    this.geometry.setDrawRange(0, count);
    this.startAttr.needsUpdate = true;
    this.bandAttr.needsUpdate = true;
    this.uniforms.uColor.value.set(String(ambienceOption(this.settings, 'color')));
    this.uniforms.uDensity.value = Number(ambienceOption(this.settings, 'density'));
    if (fresh) this.drift = 0;
  }

  protected onStop(): void {
    this.windAge = -1;
    this.windNow = 0;
    this.stir = 0;
    this.stirRate = 0;
    this.meteors.length = 0;
    this.drawMeteors();
  }

  /** The warning (the wind in `seconds`): the specks begin to glimmer, and the hum swells. */
  protected override onWarning(seconds: number): void {
    this.stirRate = 1 / Math.max(0.5, seconds);
    this.hum?.setLevel(HUM.warning, Math.max(0.5, seconds));
  }

  /** The solar wind: it rises, holds until the exit (`seconds`), and dies away. */
  protected onAction(seconds: number): void {
    this.windAge = 0;
    this.windHold = Math.max(0.5, seconds - SOLAR_WIND.rise);
    this.stirRate = 0;
    this.stir = 1;
    this.untilMeteor = 0.4;
    const sound = this.sound;
    if (!sound) return;
    this.hum?.setLevel(HUM.wind, SOLAR_WIND.rise);
    // The rush of the wind: a long, airy swell sweeping up.
    sound.audio.swell({
      source: 'noise',
      filterType: 'bandpass',
      filter: 260,
      endFilter: 1300,
      q: 0.7,
      vol: 0.11,
      attack: SOLAR_WIND.rise,
      hold: this.windHold,
      release: SOLAR_WIND.fall,
      pan: -0.3,
      when: sound.now,
      bus: 'ambience',
    });
  }

  protected override onSound(on: boolean): void {
    if (on) return;
    this.hum?.stop(1.5);
    this.hum = null;
  }

  protected override onViewport(pointScale: number): void {
    this.uniforms.uScale.value = pointScale;
  }

  protected onFrame(frame: AmbienceFrame): void {
    const dt = frame.realDt;
    const calm = reducedMotion() ? 0.4 : 1;
    // Wrap before float32 loses precision in the shader.
    this.time = (this.time + dt) % 3600;
    this.uniforms.uTime.value = this.time;

    // The wind plays out on the wall clock, like the dust itself.
    this.windNow = 0;
    if (this.windAge >= 0) {
      this.windAge += dt;
      this.windNow = envelope(this.windAge, SOLAR_WIND.rise, this.windHold, SOLAR_WIND.fall);
      if (this.windAge > SOLAR_WIND.rise + this.windHold + SOLAR_WIND.fall) {
        this.windAge = -1;
        this.hum?.setLevel(HUM.calm, 3);
      }
    }
    this.stir = this.windAge >= 0 ? this.windNow : Math.min(1, this.stir + this.stirRate * dt);
    this.drift += (DRIFT + WIND * this.windNow) * calm * dt;
    this.uniforms.uDrift.value = this.drift;
    this.uniforms.uWind.value = this.windNow;
    this.uniforms.uStir.value = this.stir;
    const ball = frame.ball;
    this.uniforms.uBall.value.set(ball ? ball.x : 999, ball ? ball.y : 999);

    this.updateMeteors(dt);
    // The hum needs a running audio context, so it starts on the first frame that has one.
    const sound = this.sound;
    if (sound && !this.hum) {
      this.hum = sound.audio.noiseBed({ filter: 110, q: 0.8, bus: 'ambience' });
      this.hum?.setLevel(HUM.calm, 3);
    }
  }

  /** Meteors flash by in the wind (none with reduced motion), each crossing far behind the bricks. */
  private updateMeteors(dt: number): void {
    if (this.windNow > 0.3 && !reducedMotion()) {
      this.untilMeteor -= dt;
      if (this.untilMeteor <= 0 && this.meteors.length < METEORS) {
        this.untilMeteor = between(0.5, 1.5) / (METEOR_RATE * this.windNow);
        // From the upper part of the sky, down and across, the way the wind blows.
        const angle = between(0.3, 0.55);
        this.meteors.push({
          x: between(-26, 18),
          y: between(4, 15),
          dx: Math.cos(angle) * METEOR_SPEED,
          dy: -Math.sin(angle) * METEOR_SPEED,
          age: 0,
          life: between(...METEOR_LIFE),
        });
        this.meteorSound(this.meteors[this.meteors.length - 1].x);
      }
    }
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      m.age += dt;
      m.x += m.dx * dt;
      m.y += m.dy * dt;
      if (m.age >= m.life) this.meteors.splice(i, 1);
    }
    this.drawMeteors();
  }

  private drawMeteors(): void {
    const pos = this.meteorPos;
    const col = this.meteorColor;
    pos.fill(0);
    col.fill(0);
    this.meteors.forEach((m, i) => {
      // Bright as it streaks, fading at the end of its life; the tail is dark.
      const t = m.age / m.life;
      const glow = Math.min(1, t * 6) * (1 - t * t);
      const len = METEOR_LENGTH / METEOR_SPEED;
      pos.set([m.x, m.y, METEOR_Z, m.x - m.dx * len, m.y - m.dy * len, METEOR_Z], i * 6);
      col.set([0.9 * glow, 0.95 * glow, 1 * glow, 0, 0, 0], i * 6);
    });
    this.meteorGeometry.getAttribute('position').needsUpdate = true;
    this.meteorGeometry.getAttribute('color').needsUpdate = true;
  }

  /** A meteor's faint hiss, from where it is. */
  private meteorSound(x: number): void {
    const sound = this.sound;
    if (!sound) return;
    sound.audio.noise({
      dur: 0.5,
      vol: 0.035,
      filterType: 'highpass',
      filter: 2600,
      endFilter: 5200,
      pan: Math.max(-0.8, Math.min(0.8, x / 24)),
      when: sound.now,
      bus: 'ambience',
    });
  }
}
