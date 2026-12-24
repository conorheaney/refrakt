import * as THREE from 'three';
import {
  MAX_ACCENTS,
  MOTE_MOTIONS,
  resolveAccent,
  type BackdropAccent,
  type GlowEffect,
  type MotesEffect,
} from '../../content/backdropAccents';
import { BACKDROP_LIGHT_GLSL, type BackdropLights } from '../../engine/render/BackdropLights';
import { reducedMotion } from '../../engine/reducedMotion';
import { smoothstep } from '../../engine/core/math';

/** Most motes one accent keeps in the air (a preset's count is up to this). */
const MOTES_PER_ACCENT = 24;
/** How long a mote takes to go and fade (s), shortest and longest. */
const MOTE_LIFE: readonly [number, number] = [4.5, 8];
/** How bright a glow is drawn over the painting at brightness 1 (the top of its rhythm, at strength 1). */
const GLOW = 0.42;
/** Seconds for one breath at speed 1 (each accent breathes on its own rhythm, a little off this). */
const BREATH = 4.2;
/** A glow's light reaches this far as a share of its accent's size (its glow falls to a fifth at its size). */
const REACH = 0.79;

/** How bright a glow with `rhythm` is at time `t` (s), 0-1; `i`: which accent, for its own phase and pace. */
export function glowLevel(rhythm: GlowEffect['rhythm'], t: number, i: number): number {
  const ph = i * 1.73;
  switch (rhythm) {
    case 'steady':
      return 1;
    case 'breathe': {
      const b = 0.5 + 0.5 * Math.sin(t * ((2 * Math.PI) / BREATH) * (0.85 + 0.1 * i) + ph);
      return 1 - 0.55 * (1 - b * b);
    }
    case 'flicker':
      return (
        0.78 + 0.1 * Math.sin(t * 9.3 + ph) + 0.07 * Math.sin(t * 15.7 + 1.1 + ph) + 0.05 * Math.sin(t * 3.1 + 2 + ph)
      );
    case 'blink': {
      const s = Math.sin(t * 2.4 + ph);
      return 0.12 + 0.88 * smoothstep(-0.2, 0.2, s);
    }
    case 'twinkle':
      // Mostly low, with now and then a sharp sparkle.
      return 0.3 + 0.7 * Math.max(0, Math.sin(t * 3.7 + ph) * Math.sin(t * 1.3 + ph * 2)) ** 3;
  }
}

const motion = (name: string): string => (MOTE_MOTIONS.indexOf(name as never) + 1).toFixed(1);

/** For the motes: the accents, and a point on the painting (0-1, y down) as a point on screen (0-1, y up). */
const ACCENTS_GLSL = /* glsl */ `
uniform vec2 uRepeat;
uniform vec2 uOffset;
uniform float uImageAspect;
uniform float uTime;
uniform int uCount;
/** Each accent: x, y and size on the painting. */
uniform vec4 uSpot[${MAX_ACCENTS}];
/** Each accent's motes: colour (linear RGB) and motion (index into MOTE_MOTIONS, plus 1; 0: no motes). */
uniform vec4 uMote[${MAX_ACCENTS}];
/** Each accent's motes: how many, how far they go, how big. */
uniform vec4 uMoteLook[${MAX_ACCENTS}];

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
${BACKDROP_LIGHT_GLSL}
varying vec2 vScreen;
void main() {
  gl_FragColor = vec4(backdropLight(vScreen, 1.0) * ${GLOW.toFixed(2)}, 1.0);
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
 * a glow with its rhythm and motes with their motion. The glows are the backdrop's light (BackdropLights): set here
 * each frame and drawn from there, so whatever reads that light (an ambience's particles) sees just what is shown. Two draw calls (one screen-filling glow pass, one set of
 * points) whatever the number of accents, both pinned to the backdrop: they follow its crop as the stage changes
 * shape (`fit`, Environment's), so they stay on the painted things. Shown only over the world's own painting, not
 * while it loads. A preset has at most one effect of each kind (tests/backdropAccents.test.ts).
 */
export class BackdropAccentsView {
  readonly group = new THREE.Group();
  private readonly uniforms = {
    uRepeat: { value: new THREE.Vector2(1, 1) },
    uOffset: { value: new THREE.Vector2(0, 0) },
    uImageAspect: { value: 16 / 9 },
    uTime: { value: 0 },
    uCount: { value: 0 },
    uSpot: { value: Array.from({ length: MAX_ACCENTS }, () => new THREE.Vector4()) },
    uMote: { value: Array.from({ length: MAX_ACCENTS }, () => new THREE.Vector4()) },
    uMoteLook: { value: Array.from({ length: MAX_ACCENTS }, () => new THREE.Vector4()) },
    uScale: { value: 1000 },
  };
  private count = 0;
  private backdrop = false;
  /** Each accent's glow (null: none), and its light as last set. */
  private glows: { glow: GlowEffect; index: number }[] = [];
  private readonly lit = Array.from({ length: MAX_ACCENTS }, () => ({
    x: 0,
    y: 0,
    reach: 0,
    brightness: 0,
    color: new THREE.Color(),
  }));

  /**
   * `fit`: the backdrop's crop (Environment.backdropFit), shared, so the accents follow it. `light`: the backdrop's
   * light, which the glows are (made with the same fit).
   */
  constructor(
    fit: { readonly repeat: THREE.Vector2; readonly offset: THREE.Vector2 },
    private readonly light: BackdropLights,
  ) {
    this.uniforms.uRepeat.value = fit.repeat;
    this.uniforms.uOffset.value = fit.offset;
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material(light.uniforms, GLOW_VERTEX, GLOW_FRAGMENT));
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
    this.light.imageAspect = imageAspect;
    const color = new THREE.Color();
    this.glows = [];
    accents.slice(0, MAX_ACCENTS).forEach((placed, i) => {
      const accent = resolveAccent(placed);
      const glow = accent.effects.find((e): e is GlowEffect => e.kind === 'glow');
      const motes = reducedMotion() ? undefined : accent.effects.find((e): e is MotesEffect => e.kind === 'motes');
      u.uSpot.value[i].set(accent.x, accent.y, accent.size, 0);
      if (glow) {
        const lit = this.lit[this.glows.length];
        lit.x = accent.x;
        lit.y = accent.y;
        lit.reach = accent.size * REACH;
        lit.color.set(accent.color);
        this.glows.push({ glow, index: i });
      }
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
    const t = (this.uniforms.uTime.value + realDt * (reducedMotion() ? 0.25 : 1)) % 10000;
    this.uniforms.uTime.value = t;
    // The glows, as the backdrop's light.
    this.glows.forEach((g, k) => {
      this.lit[k].brightness = g.glow.strength * glowLevel(g.glow.rhythm, t * (g.glow.speed ?? 1), g.index);
    });
    this.light.set(this.lit, this.glows.length);
  }

  private show(): void {
    this.group.visible = this.backdrop && this.count > 0;
    // No light from a painting that is not showing.
    if (!this.group.visible) this.light.clear();
  }
}
