import * as THREE from 'three';
import { reducedMotion } from '../../../engine/reducedMotion';
import { smooth01 } from '../../../engine/core/math';
import type { ParticleSystem } from '../../../engine/render/ParticleSystem';
import { areaGeometry } from '../../arena/areaShape';
import type { PolygonBoundary } from '../../arena/boundary';

/** The streaks lie just behind the bricks. */
const Z = -1;
/** Seconds it takes to reach full strength, and to die away. */
const RISE = 1.2;
const FALL = 1.8;
/** How fast the streaks run at full flow, and as it gathers (world units a second). */
const SPEED = 15;
const GATHER_SPEED = 5;
/** How bright they are at full flow, and as it gathers. */
const LIGHT = 0.17;
const GATHER_LIGHT = 0.09;
/** Glints a second swept in at full flow, and as it gathers. */
const GLINTS = 46;
const GATHER_GLINTS = 16;
const COLOR = '#7fe6ff';

const VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** Long streaks of water in layers, each running at its own pace, gently waving. */
const FRAGMENT = /* glsl */ `
uniform float uRun;
uniform float uTime;
uniform float uLight;
uniform vec3 uColor;
varying vec2 vP;
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float streaks(vec2 p, float rows, float len, float pace) {
  float y = p.y * rows;
  float row = floor(y);
  float h = hash(vec2(row, rows));
  float x = (p.x - uRun * pace * (0.7 + 0.6 * h)) / len + h * 37.0;
  float cell = floor(x);
  float on = step(0.62, hash(vec2(cell, row)));
  float u = fract(x);
  float along = smoothstep(0.0, 0.5, u) * smoothstep(1.0, 0.5, u);
  float across = 1.0 - abs(fract(y) - 0.5) * 2.0;
  return on * along * across * across * across;
}
void main() {
  vec2 p = vP;
  p.y += sin(p.x * 0.32 + uTime * 0.7) * 0.35 + sin(p.x * 0.13 - uTime * 0.4 + p.y * 0.3) * 0.5;
  float s = streaks(p, 1.3, 7.0, 1.0) + 0.7 * streaks(p + 3.7, 2.3, 4.5, 1.35) + 0.5 * streaks(p + 9.1, 0.6, 11.0, 0.7);
  gl_FragColor = vec4(uColor * s * uLight, 1.0);
}
`;

/**
 * A current through the undersea water, one way or the other: streaks of moving water across the play area and glints
 * swept along with them. It gathers, slow and faint, as a surge comes, flows through it, and ebbs away. Scenery: it
 * carries whatever drifts in the water (Undersea) and nothing in the play.
 */
export class WaterCurrent {
  readonly mesh: THREE.Mesh;
  /** Which way it goes (or last went): 1 right, -1 left. */
  dir: 1 | -1 = 1;
  private phase: 'calm' | 'gathering' | 'flowing' = 'calm';
  /** How far it has risen, 0-1, before easing; and how far it shows as gathering, easing. */
  private risen = 0;
  private stir = 0;
  private glints = 0;
  private boundary: PolygonBoundary | null = null;
  private readonly tint = new THREE.Color(COLOR);
  private readonly uniforms = {
    uRun: { value: 0 },
    uTime: { value: 0 },
    uLight: { value: 0 },
    uColor: { value: this.tint },
  };

  constructor(private readonly particles: ParticleSystem) {
    this.mesh = new THREE.Mesh(
      // Until the area's own shape (areaGeometry), one with the same attributes, so its shader is built up front.
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.mesh.position.z = Z;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  /** The water's movement right now: -1 (full, leftwards) to 1 (rightwards). */
  get flow(): number {
    return this.risen > 0 ? this.dir * smooth01(this.risen) : 0;
  }

  /** How bright its streaks are right now (0: none). */
  get light(): number {
    return this.mesh.visible ? this.uniforms.uLight.value : 0;
  }

  gather(): void {
    this.phase = 'gathering';
    // One still dying away keeps its way: the water never jumps from one to the other.
    if (this.risen === 0) this.dir = Math.random() < 0.5 ? 1 : -1;
  }

  start(): void {
    if (this.phase === 'calm') this.gather();
    this.phase = 'flowing';
  }

  ebb(): void {
    this.phase = 'calm';
  }

  /** Still water at once. */
  clear(): void {
    this.phase = 'calm';
    this.risen = this.stir = 0;
    this.mesh.visible = false;
  }

  /** `dt`: play time, so it waits while the play is paused. */
  update(dt: number, boundary: PolygonBoundary): void {
    this.risen = this.phase === 'flowing' ? Math.min(1, this.risen + dt / RISE) : Math.max(0, this.risen - dt / FALL);
    this.stir += ((this.phase === 'gathering' ? 1 : 0) - this.stir) * Math.min(1, dt * 2);
    const level = smooth01(this.risen);
    const light = Math.max(LIGHT * level, GATHER_LIGHT * this.stir);
    this.mesh.visible = light > 0.003;
    if (!this.mesh.visible) return;
    if (this.boundary !== boundary) {
      this.boundary = boundary;
      this.mesh.geometry.dispose();
      this.mesh.geometry = areaGeometry(boundary, Z);
    }
    const calm = reducedMotion() ? 0.4 : 1;
    const speed = this.dir * Math.max(SPEED * level, GATHER_SPEED * this.stir) * calm;
    const u = this.uniforms;
    u.uRun.value = (u.uRun.value + speed * dt) % 5000;
    u.uTime.value = (u.uTime.value + dt) % 3600;
    u.uLight.value = light;
    this.sweep(dt, speed, Math.max(GLINTS * level, GATHER_GLINTS * this.stir) * calm, boundary);
  }

  /** Glints carried along at about `speed`, `rate` a second, from anywhere in the area. */
  private sweep(dt: number, speed: number, rate: number, boundary: PolygonBoundary): void {
    this.glints += dt * rate;
    const count = Math.floor(this.glints);
    this.glints -= count;
    const { left, right, top, bottom } = boundary.bounds;
    const { r, g, b } = this.tint;
    for (let i = 0; i < count; i++) {
      const x = left + Math.random() * (right - left);
      const y = bottom + 3 + Math.random() * (top - bottom - 3);
      if (!boundary.contains(x, y)) continue;
      const vx = speed * (0.6 + Math.random() * 0.6);
      const size = 0.06 + Math.random() * 0.1;
      const life = 0.4 + Math.random() * 0.5;
      this.particles.emit(x, y, -0.8, vx, 0.3 + Math.random() * 0.8, 0, r * 0.55, g * 0.55, b * 0.55, size, life, 0, 0);
    }
  }
}
