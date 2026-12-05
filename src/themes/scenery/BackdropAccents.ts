import * as THREE from 'three';
import {
  GLOW_RHYTHMS,
  MAX_ACCENTS,
  MOTE_MOTIONS,
  resolveAccent,
  type BackdropAccent,
  type GlowEffect,
  type MotesEffect,
} from '../../content/backdropAccents';
import { reducedMotion } from '../../engine/reducedMotion';

/** Most motes one accent keeps in the air (a preset's count is up to this). */
const MOTES_PER_ACCENT = 24;
/** How long a mote takes to go and fade (s), shortest and longest. */
const MOTE_LIFE: readonly [number, number] = [4.5, 8];
/** A glow's brightness at strength 1, at the top of its rhythm. */
const GLOW = 0.42;
/** Seconds for one breath (each accent breathes on its own rhythm, a little off this). */
const BREATH = 4.2;

const rhythm = (name: string): string => GLOW_RHYTHMS.indexOf(name as never).toFixed(1);
const motion = (name: string): string => (MOTE_MOTIONS.indexOf(name as never) + 1).toFixed(1);

/** Shared by both shaders: the accents, and a point on screen (0-1, y up) as a point on the painting (0-1, y down). */
const ACCENTS_GLSL = /* glsl */ `
uniform vec2 uRepeat;
uniform vec2 uOffset;
uniform float uImageAspect;
uniform float uTime;
uniform int uCount;
/** Each accent: x, y and size on the painting, and its glow's strength (0: no glow). */
uniform vec4 uSpot[${MAX_ACCENTS}];
/** Each accent's glow: colour (linear RGB) and rhythm (index into GLOW_RHYTHMS). */
uniform vec4 uGlow[${MAX_ACCENTS}];
/** Each accent's motes: colour (linear RGB) and motion (index into MOTE_MOTIONS, plus 1; 0: no motes). */
uniform vec4 uMote[${MAX_ACCENTS}];
/** Each accent's motes: how many, how far they go, how big. */
uniform vec4 uMoteLook[${MAX_ACCENTS}];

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
${ACCENTS_GLSL}
varying vec2 vScreen;

/** How bright a glow is now, 0-1, by its rhythm; each accent on its own phase. */
float level(float rhythm, float i) {
  float t = uTime;
  float ph = i * 1.73;
  if (rhythm < ${rhythm('breathe')} - 0.5) return 1.0;
  if (rhythm < ${rhythm('breathe')} + 0.5) {
    float b = 0.5 + 0.5 * sin(t * ${((2 * Math.PI) / BREATH).toFixed(4)} * (0.85 + 0.1 * i) + ph);
    return 1.0 - 0.55 * (1.0 - b * b);
  }
  if (rhythm < ${rhythm('flicker')} + 0.5)
    return 0.78 + 0.1 * sin(t * 9.3 + ph) + 0.07 * sin(t * 15.7 + 1.1 + ph) + 0.05 * sin(t * 3.1 + 2.0 + ph);
  if (rhythm < ${rhythm('blink')} + 0.5) return 0.12 + 0.88 * smoothstep(-0.2, 0.2, sin(t * 2.4 + ph));
  // twinkle: mostly low, with now and then a sharp sparkle.
  return 0.3 + 0.7 * pow(max(0.0, sin(t * 3.7 + ph) * sin(t * 1.3 + ph * 2.0)), 3.0);
}

void main() {
  vec2 art = toArt(vScreen);
  vec3 c = vec3(0.0);
  for (int i = 0; i < ${MAX_ACCENTS}; i++) {
    if (i >= uCount) break;
    vec4 spot = uSpot[i];
    if (spot.w <= 0.0) continue;
    // Distance in heights of the painting, so the glow is round whatever its shape.
    vec2 d = (art - spot.xy) * vec2(uImageAspect, 1.0) / spot.z;
    c += uGlow[i].rgb * exp(-dot(d, d) * 1.6) * spot.w * level(uGlow[i].w, float(i));
  }
  gl_FragColor = vec4(c * ${GLOW.toFixed(2)}, 1.0);
}
`;

const MOTES_VERTEX = /* glsl */ `
${ACCENTS_GLSL}
uniform float uScale;
/** Which accent this mote is one of, and which of its motes. */
attribute vec2 aWho;
attribute vec3 aSeed;
varying float vAlpha;
varying vec3 vColor;
void main() {
  int i = int(aWho.x);
  vec4 spot = uSpot[0];
  vec4 mote = uMote[0];
  vec4 look = uMoteLook[0];
  for (int k = 0; k < ${MAX_ACCENTS}; k++) {
    if (k == i) { spot = uSpot[k]; mote = uMote[k]; look = uMoteLook[k]; }
  }
  if (i >= uCount || mote.w < 0.5 || aWho.y >= look.x) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // off screen
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    return;
  }
  float life = ${MOTE_LIFE[0].toFixed(1)} + aSeed.x * ${(MOTE_LIFE[1] - MOTE_LIFE[0]).toFixed(1)};
  float age = fract(uTime / life + aSeed.y);
  // Width-wise distances on the painting are shorter (it is wider than tall): x is scaled back.
  vec2 wide = vec2(1.0 / uImageAspect, 1.0);
  vec2 art;
  if (mote.w < ${motion('drift')} - 0.5) {
    // rise or fall: leaves the thing, goes up (or down) swaying, and fades.
    vec2 from = spot.xy + (aSeed.yz - 0.5) * spot.z * vec2(0.9, 0.6) * wide;
    float go = age * spot.z * (1.6 + aSeed.z) * look.y;
    float sway = sin(uTime * (0.6 + aSeed.x) + aSeed.z * 6.28) * spot.z * 0.25 * age;
    art = from + vec2(sway, mote.w < ${motion('rise')} + 0.5 ? -go : go) * wide;
    vAlpha = smoothstep(0.0, 0.15, age) * (1.0 - smoothstep(0.55, 1.0, age));
  } else {
    // drift: wanders about the thing, glowing up and dimming (fireflies).
    float s = 0.25 + 0.35 * look.y;
    vec2 wander = vec2(sin(uTime * s * (0.7 + aSeed.x) + aSeed.y * 6.28), cos(uTime * s * (0.5 + aSeed.z) + aSeed.x * 6.28));
    art = spot.xy + (aSeed.yz - 0.5 + wander * 0.45) * spot.z * 1.4 * wide;
    float glow = 0.5 + 0.5 * sin(uTime * (1.1 + aSeed.z) + aSeed.y * 6.28);
    vAlpha = glow * glow;
  }
  gl_Position = vec4(toScreen(art) * 2.0 - 1.0, 0.99999, 1.0);
  gl_PointSize = uScale * (0.0035 + 0.003 * aSeed.z) * look.z;
  vAlpha *= 0.45 + 0.55 * aSeed.x;
  vColor = mote.rgb;
}
`;

const MOTES_FRAGMENT = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float a = vAlpha * (1.0 - smoothstep(0.15, 0.5, length(p)));
  if (a <= 0.003) discard;
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

const material = (uniforms: Record<string, THREE.IUniform>, vertexShader: string, fragmentShader: string) =>
  new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });

/**
 * Draws a world's backdrop accents (content/backdropAccents.ts) over its painting: each accent's preset's effects,
 * a glow with its rhythm and motes with their motion. Two draw calls (one screen-filling glow pass, one set of
 * points) whatever the number of accents, both pinned to the backdrop: they follow its crop as the stage changes
 * shape (`fit`, Environment's), so they stay on the painted things. Shown only over the world's own painting, not
 * while it loads. A preset has at most one effect of each kind (tests/backdropAccents.test.ts).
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
    uGlow: { value: Array.from({ length: MAX_ACCENTS }, () => new THREE.Vector4()) },
    uMote: { value: Array.from({ length: MAX_ACCENTS }, () => new THREE.Vector4()) },
    uMoteLook: { value: Array.from({ length: MAX_ACCENTS }, () => new THREE.Vector4()) },
    uScale: { value: 1000 },
  };
  private count = 0;
  private backdrop = false;

  /** `fit`: the backdrop's crop (Environment.backdropFit), shared, so the accents follow it. */
  constructor(fit: { readonly repeat: THREE.Vector2; readonly offset: THREE.Vector2 }) {
    this.uniforms.uRepeat.value = fit.repeat;
    this.uniforms.uOffset.value = fit.offset;
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material(this.uniforms, GLOW_VERTEX, GLOW_FRAGMENT));
    glow.frustumCulled = false;
    glow.renderOrder = -1;

    const n = MAX_ACCENTS * MOTES_PER_ACCENT;
    const who = new Float32Array(n * 2);
    const seed = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      who[i * 2] = Math.floor(i / MOTES_PER_ACCENT);
      who[i * 2 + 1] = i % MOTES_PER_ACCENT;
      for (let k = 0; k < 3; k++) seed[i * 3 + k] = Math.random();
    }
    const geometry = new THREE.BufferGeometry();
    // Positions are worked out in the shader; three only needs the count.
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geometry.setAttribute('aWho', new THREE.BufferAttribute(who, 2));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    const motes = new THREE.Points(geometry, material(this.uniforms, MOTES_VERTEX, MOTES_FRAGMENT));
    motes.frustumCulled = false;
    motes.renderOrder = -1;
    this.group.add(glow, motes);
    this.group.visible = false;
  }

  /** The world's accents (none: nothing drawn). `imageAspect`: its painting's width over height. */
  set(accents: readonly BackdropAccent[], imageAspect: number): void {
    this.count = Math.min(accents.length, MAX_ACCENTS);
    const u = this.uniforms;
    u.uCount.value = this.count;
    u.uImageAspect.value = imageAspect;
    const color = new THREE.Color();
    accents.slice(0, MAX_ACCENTS).forEach((placed, i) => {
      const accent = resolveAccent(placed);
      const glow = accent.effects.find((e): e is GlowEffect => e.kind === 'glow');
      const motes = reducedMotion() ? undefined : accent.effects.find((e): e is MotesEffect => e.kind === 'motes');
      u.uSpot.value[i].set(accent.x, accent.y, accent.size, glow?.strength ?? 0);
      color.set(accent.color);
      u.uGlow.value[i].set(color.r, color.g, color.b, glow ? GLOW_RHYTHMS.indexOf(glow.rhythm) : 0);
      color.set(motes?.color ?? accent.color);
      u.uMote.value[i].set(color.r, color.g, color.b, motes ? MOTE_MOTIONS.indexOf(motes.motion) + 1 : 0);
      u.uMoteLook.value[i].set(Math.min(motes?.count ?? 0, MOTES_PER_ACCENT), motes?.speed ?? 1, motes?.size ?? 1, 0);
    });
    this.show();
  }

  /** Whether the world's own painting is showing (the accents mean nothing over the plain or loading backdrop). */
  set overBackdrop(on: boolean) {
    this.backdrop = on;
    this.show();
  }

  /** The drawing buffer's height in pixels (mote size is a share of it). */
  setViewport(bufferHeight: number): void {
    this.uniforms.uScale.value = bufferHeight;
  }

  /** Each frame (wall-clock: they live on while the game is paused, as the backdrop does). */
  update(realDt: number): void {
    if (!this.group.visible) return;
    // Calmer for players who ask for less motion: every rhythm slows right down.
    this.uniforms.uTime.value = (this.uniforms.uTime.value + realDt * (reducedMotion() ? 0.25 : 1)) % 10000;
  }

  private show(): void {
    this.group.visible = this.backdrop && this.count > 0;
  }
}
