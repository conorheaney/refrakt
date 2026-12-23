import * as THREE from 'three';
import { reducedMotion } from '../../../engine/reducedMotion';
import type { World } from '../../World';

/** Drawn behind the play, so the ball passes over it. */
const MOUTH_Z = -0.62;
/** The dark that falls over the play while a ball is inside: in front of it all, how deep, and how fast it comes (a second). */
const VEIL_Z = 3;
const VEIL_DEPTH = 0.35;
const VEIL_SPEED = 5;
/** Half the drawn square's width, in its radii: room for the swirl's outer dust. */
const EXTENT = 2;

const NOISE = /* glsl */ `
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
}`;

const MOUTH_VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/**
 * A wormhole, in its own radii from the middle: spiral arms of dust winding in, a bright uneven rim, and a dark throat
 * with stars turning deep inside. Colour is added and only the throat covers what is behind it (premultiplied).
 */
const MOUTH_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uAperture;
uniform float uFlare;
uniform float uGlow;
uniform float uSeed;
uniform vec3 uColor;
uniform vec3 uRim;
varying vec2 vP;
${NOISE}
vec2 turn(vec2 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}
void main() {
  float r = length(vP);
  if (r > ${EXTENT.toFixed(1)}) discard;
  float wind = log(max(r, 0.02));
  // The dust, sampled in a frame wound tighter towards the middle (no seam, as an angle would have).
  vec2 q = turn(vP, wind * 2.6 + uTime * 0.9);
  float dust = noise(q * 3.2 + uSeed) * 0.65 + noise(q * 8.0 + uSeed * 2.0) * 0.35;
  float a = atan(q.y, q.x);
  float arms = pow(0.5 + 0.5 * cos(a * 3.0), 2.0);
  float throat = 0.8 * uAperture;
  float reach = mix(1.95, 1.55, uAperture);
  float disc = smoothstep(reach, throat + 0.12, r) * smoothstep(throat - 0.14, throat + 0.06, r + 0.001);
  float swirl = disc * (0.18 + 0.95 * arms) * (0.25 + 1.1 * dust) * smoothstep(0.0, 0.35, uAperture);
  // As it snaps open or shut, the light is a point.
  float seed = exp(-r * r * 22.0) * smoothstep(0.0, 0.1, uAperture) * (1.0 - uAperture);
  float edge = (r - throat) / (0.055 + 0.05 * dust);
  float rim = exp(-edge * edge) * uAperture * (0.65 + 0.7 * dust);
  float halo = exp(-max(0.0, r - throat) * 3.4) * uAperture * step(throat, r) * 0.3;
  // Deep inside: stars turning the other way, and a last tint of light down the throat.
  float inside = smoothstep(throat + 0.02, throat - 0.05, r) * step(0.02, uAperture);
  vec2 deep = turn(vP, -uTime * 0.35 + r * 1.4) * 7.0;
  vec2 cell = floor(deep);
  vec2 at = fract(deep) - 0.5;
  float star = step(0.8, hash(cell + uSeed)) * smoothstep(0.2, 0.0, length(at));
  float depth = smoothstep(0.0, max(throat, 0.01), r);
  vec3 light = uColor * (swirl * 1.15 + halo) + uRim * (rim * 1.25 + swirl * dust * 0.35 + seed * 1.6);
  light += inside * (uColor * depth * depth * 0.35 + uRim * star * 0.75);
  light *= uGlow * (1.0 + uFlare * 1.6);
  gl_FragColor = vec4(light, inside * 0.94);
}`;

/**
 * The wormhole that is out, as seen (there is only ever one). Its shader is built before play (GameView.prewarm), as
 * the mesh is in the scene, hidden, from the start.
 */
export class WormholeView {
  private readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly veil: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  /** How far the dark has fallen, 0-1. */
  private dark = 0;
  private clock = 0;
  /** How bright a ball going in or coming out has left it, 1 fading to 0. */
  private flare = 0;

  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(EXTENT * 2, EXTENT * 2),
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uAperture: { value: 0 },
          uFlare: { value: 0 },
          uGlow: { value: 1 },
          uSeed: { value: 3.7 },
          uColor: { value: new THREE.Color() },
          uRim: { value: new THREE.Color() },
        },
        vertexShader: MOUTH_VERTEX,
        fragmentShader: MOUTH_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    );
    this.mesh.position.z = MOUTH_Z;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.veil = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 80),
      new THREE.MeshBasicMaterial({
        color: 0x05020f,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: false,
      }),
    );
    this.veil.position.z = VEIL_Z;
    this.veil.renderOrder = 50;
    this.veil.visible = false;
    scene.add(this.veil);
  }

  /** Lights up as a ball goes through. */
  flash(): void {
    this.flare = 1;
  }

  update(world: World, simDt: number): void {
    const w = world.wormholes;
    // Dark while the ball is gone; the exit opening brings the light back.
    const gone = w.carried !== null && !w.exit;
    this.dark = Math.min(1, Math.max(0, this.dark + (gone ? 1 : -1) * VEIL_SPEED * simDt));
    this.veil.visible = this.dark > 0;
    this.veil.material.opacity = this.dark * VEIL_DEPTH;
    const out = w.phase !== 'hidden';
    this.mesh.visible = out;
    if (!out) {
      this.flare = 0;
      return;
    }
    // An exit turns the other way: it lets out rather than draws in.
    this.clock += simDt * (reducedMotion() ? 0.3 : 1.6) * (w.exit ? -1 : 1);
    this.flare = Math.max(0, this.flare - simDt * 2.4);
    const s = w.settings;
    this.mesh.position.x = w.x;
    this.mesh.position.y = w.y;
    this.mesh.scale.setScalar(s.size * (0.25 + 0.75 * w.aperture));
    const u = this.mesh.material.uniforms;
    u.uTime.value = this.clock;
    u.uAperture.value = w.aperture;
    u.uFlare.value = this.flare * this.flare;
    u.uGlow.value = s.glow;
    (u.uColor.value as THREE.Color).set(s.color);
    (u.uRim.value as THREE.Color).set(s.rimColor);
  }
}
