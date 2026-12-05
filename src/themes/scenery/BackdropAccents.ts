import * as THREE from 'three';
import { MAX_ACCENTS, type BackdropAccent } from '../../content/backdropAccents';
import { reducedMotion } from '../../engine/reducedMotion';

/** Pollen motes each accent that sheds pollen keeps in the air, and how long each takes to rise and fade (s). */
const POLLEN = 14;
const POLLEN_LIFE: readonly [number, number] = [4.5, 8];
/** The glow's strength at the top of a breath, and how far it falls between (share of the top). */
const GLOW = 0.42;
const BREATH_DEPTH = 0.55;
/** Seconds for one breath (each accent breathes on its own rhythm, a little off this). */
const BREATH = 4.2;

/** Shared by both shaders: a point on screen (0-1, y up) as a point on the painting (0-1, y down), and back. */
const FIT_GLSL = /* glsl */ `
uniform vec2 uRepeat;
uniform vec2 uOffset;
uniform float uImageAspect;
uniform float uTime;
uniform int uCount;
/** Each accent: x, y and size on the painting, and whether it breathes (1) or not (0). */
uniform vec4 uSpot[${MAX_ACCENTS}];
/** Each accent: its colour (linear RGB), and whether it sheds pollen (1) or not (0). */
uniform vec4 uLook[${MAX_ACCENTS}];

vec2 toArt(vec2 screen) {
  vec2 uv = uOffset + screen * uRepeat;
  return vec2(uv.x, 1.0 - uv.y);
}
vec2 toScreen(vec2 art) {
  return (vec2(art.x, 1.0 - art.y) - uOffset) / uRepeat;
}
`;

const GLOW_VERTEX = /* glsl */ `
varying vec2 vScreen;
void main() {
  vScreen = position.xy * 0.5 + 0.5;
  // Pinned to the far plane: over the backdrop, under everything else.
  gl_Position = vec4(position.xy, 0.99999, 1.0);
}
`;

const GLOW_FRAGMENT = /* glsl */ `
${FIT_GLSL}
varying vec2 vScreen;
void main() {
  vec2 art = toArt(vScreen);
  vec3 c = vec3(0.0);
  for (int i = 0; i < ${MAX_ACCENTS}; i++) {
    if (i >= uCount) break;
    vec4 spot = uSpot[i];
    if (spot.w < 0.5) continue;
    // Distance in heights of the painting, so the glow is round whatever its shape.
    vec2 d = (art - spot.xy) * vec2(uImageAspect, 1.0) / spot.z;
    float phase = float(i) * 1.73;
    float breath = 0.5 + 0.5 * sin(uTime * ${((2 * Math.PI) / BREATH).toFixed(4)} * (0.85 + 0.1 * float(i)) + phase);
    float level = 1.0 - ${BREATH_DEPTH.toFixed(2)} * (1.0 - breath * breath);
    c += uLook[i].rgb * exp(-dot(d, d) * 1.6) * level;
  }
  gl_FragColor = vec4(c * ${GLOW.toFixed(2)}, 1.0);
}
`;

const POLLEN_VERTEX = /* glsl */ `
${FIT_GLSL}
uniform float uScale;
attribute float aAccent;
attribute vec3 aSeed;
varying float vAlpha;
varying vec3 vColor;
void main() {
  int i = int(aAccent);
  vec4 spot = uSpot[0];
  vec4 look = uLook[0];
  for (int k = 0; k < ${MAX_ACCENTS}; k++) {
    if (k == i) { spot = uSpot[k]; look = uLook[k]; }
  }
  if (i >= uCount || look.w < 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // off screen
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    return;
  }
  // Each mote loops on its own life: leaves the plant, rises and drifts, fades.
  float life = ${POLLEN_LIFE[0].toFixed(1)} + aSeed.x * ${(POLLEN_LIFE[1] - POLLEN_LIFE[0]).toFixed(1)};
  float age = fract(uTime / life + aSeed.y);
  vec2 from = spot.xy + (aSeed.yz - 0.5) * spot.z * vec2(0.9 / uImageAspect, 0.6);
  float rise = age * spot.z * (1.6 + aSeed.z);
  float sway = sin(uTime * (0.6 + aSeed.x) + aSeed.z * 6.28) * spot.z * 0.25 * age;
  vec2 art = from + vec2(sway / uImageAspect, -rise);
  gl_Position = vec4(toScreen(art) * 2.0 - 1.0, 0.99999, 1.0);
  gl_PointSize = uScale * (0.0035 + 0.003 * aSeed.z);
  vAlpha = smoothstep(0.0, 0.15, age) * (1.0 - smoothstep(0.55, 1.0, age)) * (0.45 + 0.55 * aSeed.x);
  // Warmer and paler than the plant: pollen catching the light.
  vColor = mix(look.rgb, vec3(1.0, 0.78, 0.45), 0.55);
}
`;

const POLLEN_FRAGMENT = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float a = vAlpha * (1.0 - smoothstep(0.15, 0.5, length(p)));
  if (a <= 0.003) discard;
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

/**
 * Draws a world's backdrop accents (content/backdropAccents.ts) over its painting: a breathing glow round each
 * accent that breathes, and a trickle of pollen from each that sheds it. Two draw calls (one screen-filling glow
 * pass, one set of points) whatever the number of accents, both pinned to the backdrop: they follow its crop as
 * the stage changes shape (`fit`, Environment's), so they stay on the painted things. Shown only over the world's
 * own painting, not while it loads.
 */
export class BackdropAccents {
  readonly group = new THREE.Group();
  private readonly uniforms = {
    uRepeat: { value: new THREE.Vector2(1, 1) },
    uOffset: { value: new THREE.Vector2(0, 0) },
    uImageAspect: { value: 16 / 9 },
    uTime: { value: 0 },
    uCount: { value: 0 },
    uSpot: { value: Array.from({ length: MAX_ACCENTS }, () => new THREE.Vector4()) },
    uLook: { value: Array.from({ length: MAX_ACCENTS }, () => new THREE.Vector4()) },
    uScale: { value: 1000 },
  };
  private readonly pollen: THREE.Points;
  private count = 0;
  private backdrop = false;

  /** `fit`: the backdrop's crop (Environment.backdropFit), shared, so the accents follow it. */
  constructor(fit: { readonly repeat: THREE.Vector2; readonly offset: THREE.Vector2 }) {
    this.uniforms.uRepeat.value = fit.repeat;
    this.uniforms.uOffset.value = fit.offset;
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: GLOW_VERTEX,
        fragmentShader: GLOW_FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    glow.frustumCulled = false;
    glow.renderOrder = -1;

    const n = MAX_ACCENTS * POLLEN;
    const accent = new Float32Array(n);
    const seed = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      accent[i] = Math.floor(i / POLLEN);
      for (let k = 0; k < 3; k++) seed[i * 3 + k] = Math.random();
    }
    const geometry = new THREE.BufferGeometry();
    // Positions are worked out in the shader; three only needs the count.
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geometry.setAttribute('aAccent', new THREE.BufferAttribute(accent, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    this.pollen = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: POLLEN_VERTEX,
        fragmentShader: POLLEN_FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.pollen.frustumCulled = false;
    this.pollen.renderOrder = -1;
    this.group.add(glow, this.pollen);
    this.group.visible = false;
  }

  /** The world's accents (none: nothing drawn). `imageAspect`: its painting's width over height. */
  set(accents: readonly BackdropAccent[], imageAspect: number): void {
    this.count = Math.min(accents.length, MAX_ACCENTS);
    this.uniforms.uCount.value = this.count;
    this.uniforms.uImageAspect.value = imageAspect;
    const color = new THREE.Color();
    accents.slice(0, MAX_ACCENTS).forEach((a, i) => {
      this.uniforms.uSpot.value[i].set(a.x, a.y, a.size, a.breathe ? 1 : 0);
      color.set(a.color);
      this.uniforms.uLook.value[i].set(color.r, color.g, color.b, a.pollen && !reducedMotion() ? 1 : 0);
    });
    this.show();
  }

  /** Whether the world's own painting is showing (the accents mean nothing over the plain or loading backdrop). */
  set overBackdrop(on: boolean) {
    this.backdrop = on;
    this.show();
  }

  /** The drawing buffer's height in pixels (pollen size is a share of it). */
  setViewport(bufferHeight: number): void {
    this.uniforms.uScale.value = bufferHeight;
  }

  /** Each frame (wall-clock: they live on while the game is paused, as the backdrop does). */
  update(realDt: number): void {
    if (!this.group.visible) return;
    // Calmer for players who ask for less motion: the breath slows right down.
    this.uniforms.uTime.value = (this.uniforms.uTime.value + realDt * (reducedMotion() ? 0.25 : 1)) % 10000;
  }

  private show(): void {
    this.group.visible = this.backdrop && this.count > 0;
  }
}
