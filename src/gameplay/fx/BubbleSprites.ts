import * as THREE from 'three';
import { BACKDROP_LIGHT_GLSL, type BackdropLights } from '../../engine/render/BackdropLights';
import { uploadFirst } from '../../engine/render/uploads';

const VERTEX = /* glsl */ `
${BACKDROP_LIGHT_GLSL}
uniform float uScale;
/** Diameter, how squashed it is (-1 to 1), how it is tilted (radians), and how far through popping (0: whole). */
attribute vec4 aShape;
/** How solid it is, and its own variation (0-1). */
attribute vec2 aLook;
varying vec4 vShape;
varying vec2 vLook;
varying vec3 vLight;
varying float vPixels;
void main() {
  vShape = aShape;
  vLook = aLook;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec4 clip = projectionMatrix * mv;
  gl_Position = clip;
  // Drawn into a sprite with room round it to stretch, and to burst.
  vPixels = aShape.x * uScale / -mv.z;
  gl_PointSize = max(2.0, vPixels * 1.6);
  vLight = backdropLight(clip.xy / clip.w * 0.5 + 0.5, 2.5);
}
`;

/**
 * A bubble of air under water, as an eye sees one: nearly clear in the middle, its edge a mirror of the bright surface
 * above and the dark below, a sharp glint of the sun, and the light it gathers glowing low on the far side.
 */
const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
varying vec4 vShape;
varying vec2 vLook;
varying vec3 vLight;
varying float vPixels;
void main() {
  vec2 q = (gl_PointCoord * 2.0 - 1.0) * 1.6;
  q.y = -q.y;
  float px = 2.0 / max(vPixels, 1.0);
  vec3 colour;
  float a;
  if (vShape.w > 0.0) {
    // Popping: the skin springs out into a broken ring of droplets.
    float r = length(q);
    // (No angle at the very middle, where atan is undefined.)
    float ang = r > 0.01 ? atan(q.y, q.x) : 0.0;
    float ring = 0.95 + 0.55 * vShape.w;
    float width = 0.16 * (1.0 - vShape.w) + px;
    float drops = 0.35 + 0.65 * smoothstep(0.0, 0.6, sin(ang * 7.0 + vLook.y * 40.0));
    a = (1.0 - smoothstep(0.0, width, abs(r - ring))) * drops * (1.0 - vShape.w) * 0.8;
    colour = mix(uColor, vec3(1.0), 0.4);
  } else {
    // Squashed one way and stretched the other as it wobbles, on a tilt.
    float c = cos(vShape.z);
    float s = sin(vShape.z);
    vec2 b = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);
    b /= vec2(1.0 + vShape.y, 1.0 - vShape.y);
    float r = length(b);
    float inside = 1.0 - smoothstep(1.0 - px, 1.0 + px, r);
    if (inside <= 0.0) discard;
    vec2 e = q / max(length(q), 0.001);
    float edge = pow(min(r, 1.0), 5.0);
    float rim = smoothstep(0.7 - px, 0.93, r);
    // The rim carries the surface's light above, thins out at the sides, and darkens underneath.
    float sky = smoothstep(-0.35, 0.9, e.y * 0.86 - e.x * 0.5);
    float cup = smoothstep(0.35, 1.0, -(e.y * 0.8 - e.x * 0.55)) * smoothstep(0.45, 0.78, r) * (1.0 - smoothstep(0.8, 0.95, r));
    // A slip of colour in the skin, like oil.
    float film = vLook.y * 6.28 + r * 5.0 + e.y * 2.0;
    vec3 sheen = 0.5 + 0.5 * cos(film + vec3(0.0, 2.1, 4.2));
    // The sun, and a small window of it low on the other side.
    float glint = 1.0 - smoothstep(0.09, 0.2 + px, length((b - vec2(-0.4, 0.46)) * vec2(1.0, 1.35)));
    float glint2 = 1.0 - smoothstep(0.03, 0.11 + px, length(b - vec2(0.42, -0.46)));
    vec3 bright = mix(uColor, vec3(1.0), 0.35);
    colour = mix(vec3(0.01, 0.14, 0.2), bright, 0.18 + 0.82 * sky);
    colour += sheen * 0.16 * edge;
    colour = mix(colour, bright, cup * 0.8);
    a = 0.05 + 0.1 * edge + rim * (0.2 + 0.6 * sky) + cup * 0.32;
    colour = mix(colour, vec3(1.0), max(glint, glint2 * 0.7));
    a = max(a, max(glint * 0.95, glint2 * 0.55));
    // Too small to show its skin, a bubble is a soft bead of light.
    float bead = 1.0 - smoothstep(4.0, 8.0, vPixels);
    colour = mix(colour, bright, bead * 0.7);
    a = mix(a, 0.42 * (1.0 - r * r * 0.6), bead);
    a *= inside;
  }
  a *= vLook.x;
  if (a < 0.004) discard;
  gl_FragColor = vec4(colour + vLight * 0.8, a);
}
`;

/**
 * Bubbles of air under water, as drawn: up to `capacity` of them in one draw call. Whoever owns them moves them, and
 * writes each one's place and look every frame (`set`, then `commit`).
 */
export class BubbleSprites {
  readonly points: THREE.Points;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly position: THREE.BufferAttribute;
  private readonly shape: THREE.BufferAttribute;
  private readonly look: THREE.BufferAttribute;

  /** `uScale`: a sprite's pixels across for each unit at a depth of one; `uColor`: the light through the water. */
  constructor(
    capacity: number,
    uniforms: { uScale: { value: number }; uColor: { value: THREE.Color } },
    light: BackdropLights,
  ) {
    const attribute = (size: number) =>
      new THREE.BufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage);
    this.position = attribute(3);
    this.shape = attribute(4);
    this.look = attribute(2);
    this.geometry.setAttribute('position', this.position);
    this.geometry.setAttribute('aShape', this.shape);
    this.geometry.setAttribute('aLook', this.look);
    this.geometry.setDrawRange(0, 0);
    this.points = new THREE.Points(
      this.geometry,
      new THREE.ShaderMaterial({
        uniforms: { ...light.uniforms, uScale: uniforms.uScale, uColor: uniforms.uColor },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  /**
   * Bubble `i`: where it is, its diameter, how squashed it is (-1 to 1) and tilted (radians), how far through popping
   * (0: whole, to 1), how solid it looks (0-1) and its own variation (0-1).
   */
  set(
    i: number,
    at: { x: number; y: number; z: number },
    size: number,
    squash: number,
    tilt: number,
    pop: number,
    solid: number,
    seed: number,
  ): void {
    this.position.setXYZ(i, at.x, at.y, at.z);
    this.shape.setXYZW(i, size, squash, tilt, pop);
    this.look.setXY(i, solid, seed);
  }

  /** The first `count` are drawn as they were last set. */
  commit(count: number): void {
    this.geometry.setDrawRange(0, count);
    for (const attribute of [this.position, this.shape, this.look]) uploadFirst(attribute, count);
  }
}
