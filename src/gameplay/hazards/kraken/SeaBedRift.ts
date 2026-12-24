import * as THREE from 'three';
import { ROOT_Z } from './TentacleMesh';

/** How wide and how deep (into the scene) the patch of floor is, and how tall the light over it. */
const WIDE = 7.5;
const DEEP = 5.6;
const TALL = 7;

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
}
float fbm(vec2 p) { return 0.55 * noise(p) + 0.3 * noise(p * 2.1 + 7.3) + 0.15 * noise(p * 4.3 + 3.1); }
`;

const VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** The floor: light welling up through it, foam seething outwards, a dark rift where it breaks, and a ring of silt. */
const FLOOR = /* glsl */ `
${NOISE}
uniform float uTime;
uniform float uSeed;
uniform float uHeat;
uniform float uOpen;
uniform float uRing;
uniform vec3 uColor;
varying vec2 vP;
void main() {
  float r = length(vP);
  if (r > 1.0) discard;
  vec2 dir = vP / max(r, 0.001);
  float rag = fbm(dir * 2.2 + uSeed) - 0.5;
  // Foam: cells welling up and spreading, two layers sliding over each other.
  vec2 q = vP * vec2(4.2, 4.2);
  float seethe = 0.5 * fbm(q * (1.5 - 0.3 * uHeat) - dir * uTime * 1.1 + uSeed) + 0.5 * fbm(q * 2.3 + vec2(uTime * 0.6, -uTime * 0.9) + uSeed * 2.0);
  seethe = 1.0 - abs(seethe - 0.48) * 5.0;
  float reach = 0.24 + 0.46 * uHeat;
  float foam = (0.25 + 0.75 * smoothstep(0.35, 0.95, seethe)) * smoothstep(reach + 0.18, reach - 0.12, r + rag * 0.25) * uHeat;
  float well = exp(-r * r * 9.0) * uHeat;
  float hole = smoothstep(0.02, -0.06, r - 0.3 * uOpen + rag * 0.2) * step(0.01, uOpen);
  float lip = smoothstep(0.12, 0.0, abs(r - 0.3 * uOpen + rag * 0.2)) * uOpen;
  float ring = smoothstep(0.1, 0.0, abs(r + rag * 0.08 - uRing)) * (1.0 - uRing) * step(0.001, uRing);
  vec3 light = uColor * (well * 1.5 + lip * 0.7) + mix(uColor, vec3(1.0), 0.6) * (foam * 0.45 + ring * 0.6);
  float a = clamp(well * 0.7 + foam * 0.6 + lip * 0.5 + ring * 0.6, 0.0, 1.0);
  light = mix(light, uColor * 0.02, hole);
  a = max(a, hole * 0.92) * smoothstep(1.0, 0.8, r);
  gl_FragColor = vec4(light, a);
}
`;

/** Over it: a shaft of light with the water boiling up through it, there to be seen from the corner of an eye. */
const SHAFT = /* glsl */ `
${NOISE}
uniform float uTime;
uniform float uSeed;
uniform float uHeat;
uniform vec3 uColor;
varying vec2 vP;
void main() {
  float up = vP.y * 0.5 + 0.5;
  float wide = 0.32 + 0.35 * up;
  float wave = (noise(vec2(up * 3.0 - uTime * 1.7, uSeed)) - 0.5) * 0.3 * up;
  float x = (vP.x + wave) / wide;
  float body = exp(-x * x * 2.6);
  float boil = 0.45 + 0.9 * fbm(vec2(x * 2.4 + uSeed, up * 6.0 - uTime * 3.2));
  float fade = pow(max(0.0, 1.0 - up), 1.6) * smoothstep(0.0, 0.05, up);
  gl_FragColor = vec4(uColor * body * boil * fade * uHeat * 0.5, 1.0);
}
`;

/** The place on the sea bed where a tentacle comes through: the warning before it, and the hole it stands in. */
export class SeaBedRift {
  readonly group = new THREE.Group();
  private readonly uniforms = {
    uTime: { value: 0 },
    uSeed: { value: 0 },
    uHeat: { value: 0 },
    uOpen: { value: 0 },
    uRing: { value: 0 },
    uColor: { value: new THREE.Color() },
  };

  constructor() {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(WIDE, DEEP),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERTEX,
        fragmentShader: FLOOR,
        transparent: true,
        depthWrite: false,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.03, ROOT_Z);
    floor.renderOrder = 3;
    const shaft = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, TALL),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERTEX,
        fragmentShader: SHAFT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    shaft.position.set(0, TALL / 2, ROOT_Z - 0.8);
    shaft.renderOrder = 3;
    this.group.add(floor, shaft);
    this.group.visible = false;
  }

  /** `heat`: how hard it boils, 0-1; `open`: how far the floor has broken; `ring`: how far the blast has spread (0-1). */
  show(x: number, floor: number, look: { heat: number; open: number; ring: number }, dt: number): void {
    const u = this.uniforms;
    if (!this.group.visible) u.uSeed.value = Math.random() * 50;
    this.group.visible = true;
    this.group.position.set(x, floor, 0);
    u.uTime.value = (u.uTime.value + dt) % 600;
    u.uHeat.value = look.heat;
    u.uOpen.value = look.open;
    u.uRing.value = look.ring;
  }

  tint(color: THREE.Color): void {
    this.uniforms.uColor.value.copy(color);
  }

  get heat(): number {
    return this.group.visible ? this.uniforms.uHeat.value : 0;
  }
}
