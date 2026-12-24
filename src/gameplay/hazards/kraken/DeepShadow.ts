import { clamp } from '../../../engine/core/math';
import * as THREE from 'three';
import { areaGeometry } from '../../arena/areaShape';
import type { PolygonBoundary } from '../../arena/boundary';
import type { KrakenPhase } from './kraken';

/** Behind everything in the water, in front of the painted scene. */
const Z = -7.4;
/** How dark the deep goes as it stirs, and while it attacks. */
const STIRRING = 1;
const ATTACKING = 0.8;

const VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** The dark coming down, and in it the kraken: one soft-edged body, lit faintly from above, and two watching eyes. */
const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uDark;
uniform float uEyes;
uniform float uLook;
uniform vec3 uColor;
varying vec2 vP;

// Joins two shapes with a fillet k wide, as flesh does.
float join(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float oval(vec2 p, vec2 r) {
  float k = length(p / r);
  return (k - 1.0) * min(r.x, r.y) * mix(1.0, 1.25, clamp(k - 1.0, 0.0, 1.0));
}
// An arm hanging from under the head, fanned out to 'side' (-1 to 1), swaying and thinning to its tip.
float arm(vec2 p, float side, float seed, float reach) {
  float down = max(0.0, 0.9 - p.y);
  float t = down / reach;
  float fan = side * (1.7 + 4.6 * t * t * (1.6 - 0.6 * t) + 1.6 * t);
  float wave = down * 0.75 - uTime * 0.8 + seed;
  float swing = 0.15 + 1.15 * t;
  float x = fan + sin(wave) * swing;
  // Across the arm rather than along the level, so it keeps its girth where it leans.
  float slope = side * (1.6 + 9.0 * t) / reach + cos(wave) * swing * 0.75;
  float wide = 0.86 * pow(max(0.0, 1.0 - t), 0.75) + 0.03;
  float d = abs(p.x - x) / sqrt(1.0 + slope * slope) - wide;
  return max(d, max(down - reach, p.y - 1.4) * 0.8);
}
float shape(vec2 p) {
  float breathe = 1.0 + 0.025 * sin(uTime * 1.1);
  // The mantle: a great egg lolling a little to one side; the brow; and the web between the arms.
  vec2 m = p - vec2(0.35 * sin(uTime * 0.33) * smoothstep(1.0, 8.0, p.y), 5.0);
  m.x *= 1.0 + 0.055 * m.y * (m.y < 0.0 ? -1.0 : 0.6);
  float d = oval(m, vec2(3.35 * breathe, 3.9));
  d = join(d, oval(p - vec2(0.0, 1.5), vec2(2.75, 1.5)), 1.5);
  d = join(d, min(oval(p - vec2(-1.75, 1.75), vec2(1.15, 0.95)), oval(p - vec2(1.75, 1.75), vec2(1.15, 0.95))), 0.7);
  d = join(d, oval(p - vec2(0.0, 0.1), vec2(2.5, 1.2)), 1.2);
  for (int i = 0; i < 8; i++) {
    float k = (float(i) - 3.5) / 3.5;
    float odd = mod(float(i), 2.0);
    d = join(d, arm(p, k, float(i) * 2.4, 10.5 - 2.6 * abs(k) - odd * 1.6), 0.75);
  }
  return d;
}
void main() {
  vec2 p = vP - vec2(sin(uTime * 0.21) * 0.6, 1.0 + sin(uTime * 0.37) * 0.3);
  float d = shape(p);
  // Softer the further down it hangs, lost in the murk.
  float murk = smoothstep(0.0, -10.0, p.y);
  float soft = 0.4 + 1.1 * murk;
  float body = smoothstep(soft * 0.5, -soft, d) * (1.0 - 0.6 * murk);
  vec3 colour = vec3(0.002, 0.014, 0.027);
  float a = uDark * (0.27 + 0.5 * body);
  // What light reaches down there catches its upper edges.
  float above = shape(p + vec2(-0.25, 0.55)) - d;
  float rim = smoothstep(0.1, 0.55, above) * smoothstep(-1.5, -0.1, d) * body * (1.0 - murk);
  colour += vec3(0.01, 0.075, 0.1) * rim;

  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? -1.0 : 1.0;
    // Turned so that its inner corner sits lower: 'e' is in units of the eye, x outwards.
    vec2 e = p - vec2(s * 1.7, 1.62);
    e.x *= s;
    e = vec2(e.x * 0.966 + e.y * 0.259, e.y * 0.966 - e.x * 0.259) / 0.86;
    float across = max(0.0, 1.0 - e.x * e.x);
    // A heavy lid above, a fuller curve below.
    float top = 0.34 * across * uEyes;
    float bottom = -0.5 * pow(across, 0.8) * uEyes;
    float open = smoothstep(0.0, 0.09, min(top - e.y, e.y - bottom)) * step(abs(e.x), 1.0) * smoothstep(0.02, 0.2, uEyes);
    // The iris, brightest round the pupil and dark at its rim.
    vec2 g = e - vec2(uLook * s * 0.26, -0.07);
    float r = length(g * vec2(1.0, 1.05));
    float iris = smoothstep(1.0, 0.15, r);
    vec3 glow = uColor * (0.07 + 0.72 * iris * iris) + vec3(0.25, 0.5, 0.35) * exp(-r * r * 9.0) * 0.4;
    // Faint cloudy flecks in it, and a darker band round its edge.
    glow *= 0.86 + 0.14 * sin(g.x * 17.0 + sin(g.y * 23.0) * 1.7) * sin(g.y * 19.0 + g.x * 6.0);
    glow *= 1.0 - 0.45 * smoothstep(0.1, 0.0, abs(r - 0.68));
    // A level pupil, drawn out to a point at each end and sagging a little in the middle.
    float along = clamp(g.x / 0.42, -1.0, 1.0);
    float slot = abs(g.y + 0.05 * (1.0 - along * along)) - 0.12 * (1.0 - along * along) + max(0.0, abs(g.x) - 0.3) * 0.9;
    glow *= smoothstep(-0.03, 0.09, slot);
    // The lid's shadow over the top of it.
    glow *= 0.3 + 0.7 * smoothstep(0.0, 0.3, top - e.y);
    colour = mix(colour, glow, open);
    a = max(a, open * uDark * 0.96);
    float halo = exp(-dot(e, e) * 0.9) * uEyes * uDark;
    colour += uColor * halo * 0.07 * (1.0 - open);
  }
  gl_FragColor = vec4(colour, clamp(a, 0.0, 1.0));
}
`;

/** The kraken itself, far down behind the play: a vast shape in the dark that opens its eyes as it stirs. */
export class DeepShadow {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = {
    uTime: { value: 0 },
    uDark: { value: 0 },
    uEyes: { value: 0 },
    uLook: { value: 0 },
    uColor: { value: new THREE.Color() },
  };
  private boundary: PolygonBoundary | null = null;
  private blink = 3;

  constructor() {
    this.mesh = new THREE.Mesh(
      // Until the area's own shape (areaGeometry), one with the same attributes, so its shader is built up front.
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.mesh.position.z = Z;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
  }

  tint(color: THREE.Color): void {
    this.uniforms.uColor.value.copy(color);
  }

  /** How dark the deep is now, 0-1. */
  get dark(): number {
    return this.mesh.visible ? this.uniforms.uDark.value : 0;
  }

  update(phase: KrakenPhase, dt: number, paddleX: number, boundary: PolygonBoundary): void {
    const u = this.uniforms;
    const goal = phase === 'stirring' ? STIRRING : phase === 'attacking' ? ATTACKING : 0;
    u.uDark.value += (goal - u.uDark.value) * Math.min(1, dt * (goal > 0 ? 1.1 : 0.8));
    if (goal === 0 && u.uDark.value < 0.004) u.uDark.value = 0;
    this.mesh.visible = u.uDark.value > 0;
    if (!this.mesh.visible) {
      u.uEyes.value = 0;
      return;
    }
    if (this.boundary !== boundary) {
      this.boundary = boundary;
      this.mesh.geometry.dispose();
      this.mesh.geometry = areaGeometry(boundary, Z);
    }
    u.uTime.value = (u.uTime.value + dt) % 3600;
    // They open once it is dark, and now and then blink.
    this.blink -= dt;
    if (this.blink < -0.16) this.blink = 2 + Math.random() * 3;
    const open = goal > 0 && u.uDark.value > 0.45 && this.blink > 0 ? 1 : 0;
    u.uEyes.value += (open - u.uEyes.value) * Math.min(1, dt * (this.blink <= 0 ? 26 : 5));
    u.uLook.value += (clamp(paddleX / 10, -1, 1) - u.uLook.value) * Math.min(1, dt * 3);
  }
}
