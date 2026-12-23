import * as THREE from 'three';
import { BACKDROP_LIGHT_GLSL } from '../../../engine/render/BackdropLights';
import { reducedMotion } from '../../../engine/reducedMotion';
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
import solarRise from './sfx/solar-rise.mp3';
import solarGust from './sfx/solar-gust.mp3';
import solarWind from './sfx/solar-wind.mp3';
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

/**
 * The recordings' levels: the warning's distant gust and swell, and the wind through the action. They tell of a hazard, so
 * like the wisps' whispers they play as effects, not on the ambience bus.
 */
const GUST_LEVEL = 0.13;
const RISE_LEVEL = 0.2;
/**
 * The wind, under the music. It never stops: a breeze in the calm; picking up as the aurora appears, which is the
 * warning; and full in the action.
 */
const WIND_LEVEL = { calm: 0.07, warning: 0.18, action: 0.43 } as const;
/** Seconds it takes to pick up in the warning, and to come up when play starts or resumes. */
const WIND_APPEARS = 2;
/** Length of the riser's recording (seconds): it peaks at its end, as the wind comes. */
const RISE = 5.8;

/** The aurora hangs behind the bricks and in front of the painted sky. */
const AURORA_Z = -7.6;
/** How bright the aurora grows: soon in the warning, and in the wind (faint: it must never compete with the play). */
const AURORA = { warning: 0.2, wind: 0.42 } as const;
/** Seconds without play (a pause, not a hit-stop) before the wind's sound hushes. */
const HUSH_AFTER = 0.6;

const VERTEX = /* glsl */ `
${PATH_GLSL}
${BACKDROP_LIGHT_GLSL}
uniform float uTime;
uniform float uDrift;
uniform float uWind;
uniform float uStir;
uniform float uGlow;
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
  vColor = uColor * (0.32 + 0.5 * uWind + 0.7 * uGlow) + lit * ${LIGHT_GAIN.toFixed(2)};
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

const AURORA_VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * Curtains of light across the sky, faint: tall folds of drifting noise, violet above and green-blue below.
 */
const AURORA_FRAGMENT = /* glsl */ `
uniform float uFlow;
uniform float uLight;
/** The play area as seen at this depth: left, bottom, right, top. */
uniform vec4 uSky;
varying vec2 vP;
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float fold = noise(vec2(vP.x * 0.09 - uFlow * 0.25, vP.y * 0.05)) * 9.0;
  float x = vP.x + fold - uFlow;
  float rays = noise(vec2(x * 0.55, vP.y * 0.05)) * 0.6 + noise(vec2(x * 1.7, vP.y * 0.08 + 7.0)) * 0.4;
  float hem = -5.0 + 5.0 * noise(vec2(vP.x * 0.12 - uFlow * 0.3, 3.0));
  float up = vP.y - hem;
  float curtain = smoothstep(0.0, 1.6, up) * exp(-max(0.0, up) * 0.12);
  float glow = curtain * pow(rays, 2.2) * 1.5;
  vec3 hue = mix(vec3(0.12, 0.85, 0.8), vec3(0.55, 0.22, 1.0), smoothstep(0.0, 11.0, up));
  // Out in the open sky only: it fades at the edges of the play area, where a world's frame begins.
  vec2 lo = smoothstep(uSky.xy - 1.0, uSky.xy + 0.8, vP);
  vec2 hi = 1.0 - smoothstep(uSky.zw - 0.8, uSky.zw + 1.0, vP);
  float open = lo.x * lo.y * hi.x * hi.y;
  gl_FragColor = vec4(hue * glow * uLight * open, 1.0);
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
 * brushes them aside. Its pulse is a solar wind: the specks glimmer as it comes (the warning) and a faint aurora gathers,
 * with a distant gust and a swell; then they stream across the scene, brighter, under the aurora, while meteors flash by
 * far behind the bricks and the wind blows hard until the exit. It dies back to a breeze in the calm.
 */
export class Stardust extends Ambience {
  static readonly info = STARDUST;
  static readonly samples = { solarGust, solarRise, solarWind };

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
    uGlow: { value: 0 },
    uSize: { value: SIZE },
    uScale: { value: 600 },
    uDensity: { value: 1 },
    uBall: { value: new THREE.Vector2(999, 999) },
    uColor: { value: new THREE.Color() },
  };
  private readonly aurora = {
    uFlow: { value: 0 },
    uLight: { value: 0 },
    uSky: { value: new THREE.Vector4() },
  };
  private readonly sky: THREE.Mesh;
  /** How bright the aurora is, easing. */
  private light = 0;
  /** How loud the wind was last asked to be (0: silent). */
  private blowing = 0;
  /** Seconds since play last moved on. */
  private still = 0;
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
    this.sky = new THREE.Mesh(
      new THREE.PlaneGeometry(110, 50),
      new THREE.ShaderMaterial({
        uniforms: this.aurora,
        vertexShader: AURORA_VERTEX,
        fragmentShader: AURORA_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.sky.position.z = AURORA_Z;
    this.sky.renderOrder = 1;
    this.sky.visible = false;
    this.group.add(this.sky, specks, meteors);
  }

  /** How strong the solar wind is right now, 0 (calm) to 1. */
  get wind(): number {
    return this.active ? this.windNow : 0;
  }

  /** How bright the aurora is right now (0: none). */
  get auroraLight(): number {
    return this.sky.visible ? this.aurora.uLight.value : 0;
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
    this.light = 0;
    this.sky.visible = false;
    this.setWind(0, 1);
    this.meteors.length = 0;
    this.drawMeteors();
  }

  /** The warning (the wind in `seconds`): a distant gust, then a swell that peaks as it comes, and the specks begin to glimmer. */
  protected override onWarning(seconds: number): void {
    this.stirRate = 1 / Math.max(0.5, seconds);
    const sound = this.sound;
    if (!sound) return;
    sound.audio.sample('solarGust', { vol: GUST_LEVEL, pan: -0.3, when: sound.now });
    sound.audio.sample('solarRise', {
      vol: RISE_LEVEL,
      offset: Math.max(0, RISE - seconds),
      when: sound.now + Math.max(0, seconds - RISE),
    });
  }

  /** The solar wind: it rises, holds until the exit (`seconds`), and dies away. */
  protected onAction(seconds: number): void {
    this.windAge = 0;
    this.windHold = Math.max(0.5, seconds - SOLAR_WIND.rise);
    this.stirRate = 0;
    this.stir = 1;
    this.untilMeteor = 0.4;
  }

  /** Takes the wind's sound to `level` over `fade` seconds. */
  private setWind(level: number, fade: number): void {
    if (level === this.blowing) return;
    this.blowing = level;
    this.ctx.audio?.setLoop('solarWind', level, fade, 'sfx');
  }

  protected override onSound(on: boolean): void {
    if (!on) this.setWind(0, 1);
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
      // Rising and dying away keep their own pace; holding, it waits with the play (a pause does not run it down).
      const holding = this.windAge >= SOLAR_WIND.rise && this.windAge < SOLAR_WIND.rise + this.windHold;
      this.windAge += holding ? frame.simDt : dt;
      this.windNow = envelope(this.windAge, SOLAR_WIND.rise, this.windHold, SOLAR_WIND.fall);
      if (this.windAge > SOLAR_WIND.rise + this.windHold + SOLAR_WIND.fall) this.windAge = -1;
    }
    this.stir = this.windAge >= 0 ? this.windNow : Math.min(1, this.stir + this.stirRate * frame.simDt);
    this.drift += (DRIFT + WIND * this.windNow) * calm * dt;
    this.uniforms.uDrift.value = this.drift;
    this.uniforms.uWind.value = this.windNow;
    this.uniforms.uStir.value = this.stir;
    this.updateSky(frame, calm);
    const ball = frame.ball;
    this.uniforms.uBall.value.set(ball ? ball.x : 999, ball ? ball.y : 999);

    this.updateMeteors(dt);
  }

  /** The aurora, and the wind's sound, which follow the wind. */
  private updateSky(frame: AmbienceFrame, calm: number): void {
    const dt = frame.realDt;
    const wind = this.windNow;
    const warning = this.windAge < 0 && this.stirRate > 0 ? this.stir : 0;
    const light = Math.max(AURORA.warning * Math.min(1, warning * 2), AURORA.wind * wind);
    // It carries over from the warning into the wind with no dip.
    this.light += (light - this.light) * Math.min(1, dt * 1.5);
    const a = this.aurora;
    a.uFlow.value = (a.uFlow.value + (0.4 + 1.8 * wind) * calm * dt) % 4000;
    a.uLight.value = this.light;
    const cam = this.pathUniforms.uCam.value;
    const far = (cam.z - AURORA_Z) / cam.z;
    const b = frame.world.boundary.bounds;
    a.uSky.value.set(
      cam.x + (b.left - cam.x) * far,
      cam.y + (b.bottom - cam.y) * far,
      cam.x + (b.right - cam.x) * far,
      cam.y + (b.top - cam.y) * far,
    );
    this.sky.visible = this.light > 0.004;
    this.uniforms.uGlow.value = 0.5 * warning;
    this.still = frame.simDt > 0 ? 0 : this.still + dt;
    const blows = this.windAge >= 0 && this.windAge < SOLAR_WIND.rise + this.windHold;
    if (this.still > HUSH_AFTER) this.setWind(0, 0.4);
    else if (this.sound) {
      if (blows) this.setWind(WIND_LEVEL.action, SOLAR_WIND.rise);
      else if (this.windAge < 0 && this.stirRate > 0) this.setWind(WIND_LEVEL.warning, WIND_APPEARS);
      else this.setWind(WIND_LEVEL.calm, this.blowing === 0 ? WIND_APPEARS : SOLAR_WIND.fall);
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
}
