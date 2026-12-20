import * as THREE from 'three';

export interface SurfaceFx {
  /** Constant emissive gain applied to the instance colour ("inner glow"). */
  glow: number;
  /** Fresnel rim gain applied to the instance colour ("bright glass edges"). */
  rim: number;
  /** Face emblem: 0 none, 1 four-point star, 2 explosive burst, 3 rivets. */
  emblem?: number;
  /** Whether per-instance damage / heat data (`aFx`) is read. */
  instanceFx?: boolean;
  /** Brick half extents, used to normalise emblem coordinates. */
  halfW?: number;
  halfH?: number;
  /** Local z above which a fragment counts as the brick's front face. */
  faceZ?: number;
  /** The bevel has its own polish and never receives face damage. */
  finish?: 'glaze' | 'armour' | 'gunmetal';
}

const FX_FUNCTIONS = /* glsl */ `
uniform float uGlow;
uniform float uRim;
varying vec3 vLocalPos;
#if defined(USE_GLAZE) || defined(USE_ARMOUR)
varying float vCrown;
#endif
#ifdef USE_INSTANCE_FX
flat varying vec4 vFx;
#endif

float starMask(vec2 p, float r) {
  // Astroid: a crisp four-point star.
  float s = pow(abs(p.x), 0.62) + pow(abs(p.y), 0.62);
  return 1.0 - smoothstep(pow(r, 0.62) - 0.06, pow(r, 0.62) + 0.02, s);
}

float burstMask(vec2 p) {
  p += vec2(1e-4, 0.0);
  float r = length(p);
  float a = atan(p.y, p.x);
  float core = 1.0 - smoothstep(0.16, 0.2, r);
  float ring = (1.0 - smoothstep(0.012, 0.03, abs(r - 0.3)));
  float rays = smoothstep(0.75, 0.95, cos(a * 8.0)) * smoothstep(0.36, 0.4, r) * (1.0 - smoothstep(0.5, 0.56, r));
  return max(core, max(ring, rays));
}

float rivetMask(vec2 p, vec2 ext) {
  vec2 q = abs(p) - (ext - vec2(0.2, 0.18));
  return 1.0 - smoothstep(0.045, 0.07, length(q));
}

#if defined(USE_GLAZE) || defined(USE_ARMOUR)
float surfaceHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
#endif

#ifdef USE_ARMOUR
// A triangular height field. Return the height and the two slopes of the current facet.
// Explicit slopes keep tiny planes sharp without taking screen derivatives across their seams.
vec3 fractureRelief(vec2 p) {
  vec2 q = vec2(p.x + 0.5 * p.y, p.y);
  vec2 cell = floor(q);
  vec2 f = fract(q);
  bool lower = f.x > f.y;
  float a = surfaceHash(cell);
  float b = surfaceHash(cell + (lower ? vec2(1.0, 0.0) : vec2(0.0, 1.0)));
  float c = surfaceHash(cell + 1.0);
  vec2 slope = lower ? vec2(b - a, c - b) : vec2(c - b, b - a);
  return vec3(a + dot(f, slope), slope.x, slope.y + 0.5 * slope.x);
}

// The two breaks run diagonally across opposite ends. The first stays put on the next hit.
vec3 armourChip(vec3 light, vec2 p, float seed, float damage, float fade, float pixel) {
  if (p.x > 0.0 && damage < 0.5) return light;
  float tilt = (seed < 0.5 ? 1.0 : -1.0) * sign(p.x);
  vec2 q = p + vec2(seed * 19.0, seed * 31.0);
  mat2 rotation = mat2(0.8, -0.6, 0.6, 0.8);
  vec3 rock = fractureRelief(rotation * q * 4.5);
  vec3 flake = fractureRelief(q * 12.0);
  float grit = 0.26 * (rock.x - 0.5) + 0.115 * (flake.x - 0.5);
  float cut = abs(p.x) - 0.245 - max(-0.02, tilt * p.y * 0.94) + grit;
  cut = min(cut, abs(p.x) - 0.14 - 0.055 * flake.x);

  // The cut lip catches the studio key. Beneath it a band of shadow separates the shell
  // from the darker, faceted metal in the recess.
  vec2 slope = rock.yz * rotation + 0.2 * flake.yz;
  vec3 n = normalize(vec3(-1.65 * slope, 1.0));
  float key = max(0.0, dot(n, vec3(-0.38, 0.83, 0.4)));
  float glint = pow(max(0.0, dot(n, vec3(-0.24, 0.58, 0.778))), 16.0);
  vec3 bed = vec3(0.012, 0.023, 0.045) + vec3(0.17, 0.27, 0.43) * key * key;
  bed += glint * vec3(0.28, 0.41, 0.6);
  bed *= mix(0.08, 1.0, smoothstep(0.07, 0.21, cut));
  bed *= mix(0.14, 1.0, smoothstep(0.0, 0.17, vCrown));
  vec3 silver = vec3(0.48, 0.7, 1.0) * (0.24 + key + 0.38 * flake.x);
  vec3 chip = mix(silver, bed, smoothstep(0.014, 0.063, cut));
  return mix(light, chip * fade, smoothstep(-0.7 * pixel, 0.7 * pixel, cut));
}

vec3 armourFace(vec3 light, vec2 p, vec4 fx) {
  float fade = 1.0 - fx.w;
  float pixel = max(0.001, fwidth(p.x));
  // Compress just the brightest reflections so the strip light cannot bloom over the inlays.
  light /= 1.0 + 1.55 * max(0.0, max(light.r, max(light.g, light.b)) - 0.12);
  // Sparse mineral flecks beneath the clear coat.
  vec2 grain = p * 15.0 + fx.z * 41.0;
  float h = surfaceHash(floor(grain));
  vec2 spot = 0.25 + 0.5 * fract(h * vec2(23.7, 61.3));
  float fleck = 1.0 - smoothstep(0.03, 0.26, length(fract(grain) - spot));
  light += vec3(0.01, 0.09, 0.27) * fleck * smoothstep(0.8, 1.0, h) * fade;

  // Recessed sapphire bars. One is lost with each piece of armour.
  float slot = clamp(floor(p.x / 0.37 + 0.5), -1.0, 1.0);
  vec2 d = abs(p - vec2(slot * 0.37, 0.0));
  float mark = max(d.x + 0.62 * d.y - 0.102, d.y - 0.037);
  float aa = 0.5 * pixel;
  if (slot == 0.0 || fx.x == 0.0 || (slot > 0.0 && fx.x < 0.5)) {
    float socket = 1.0 - smoothstep(0.017 - aa, 0.017 + aa, mark);
    light *= 1.0 - 0.92 * socket;
    light += vec3(0.008, 0.085, 0.29) * (1.0 - smoothstep(0.0, 0.1, mark)) * fade;
    vec3 blue = mix(vec3(0.015, 0.36, 1.9), vec3(0.34, 1.14, 2.45), smoothstep(-0.03, 0.03, p.y));
    light += blue * (1.0 - smoothstep(-aa, aa, mark)) * fade;
  }
  if (fx.x > 0.0) light = armourChip(light, p, fx.z, fx.x, fade, pixel);
  return light;
}
#endif

#ifdef USE_GLAZE
// One split across the glazed face. Each brick keeps its own angle and chipped edges.
vec3 ceramicSplit(vec3 light, vec2 p, float seed, float dim) {
  float lean = mix(-1.0, 1.0, step(0.5, seed)) * (0.44 + 0.48 * fract(seed * 7.0));
  float x = p.y * lean + 0.32 * (fract(seed * 3.0) - 0.5);
  float t = p.y * 8.0 + seed * 31.0;
  float a = surfaceHash(vec2(floor(t), seed));
  float b = surfaceHash(vec2(floor(t) + 1.0, seed));
  x += 0.24 * (mix(a, b, fract(t)) - 0.5);
  float d = p.x - x;
  float aa = max(0.001, 0.5 * fwidth(d));
  float chip = abs(fract(t) - 0.5) * 2.0;
  float width = 0.023 + 0.017 * chip;
  float gap = 1.0 - smoothstep(width - aa, width + aa, abs(d));
  float edge = width + 0.022 + 0.023 * chip;
  float rim = 1.0 - smoothstep(edge - aa, edge + aa, abs(d));
  vec3 clay = vec3(1.0, 0.57, 0.28) * (1.0 - 0.95 * dim);
  light = mix(light, clay, rim * (d > 0.0 ? 1.0 : 0.3));
  return mix(light, light * vec3(0.06, 0.025, 0.015), gap);
}
#endif`;

/**
 * Upgrades a lit material into the studio-glass family used by bricks, debris
 * and pickups: per-instance tinted inner glow, fresnel rims, optional face
 * emblems and damage driven by an `aFx` instance attribute
 * (x = damage 0..1, y = heat 0..1, z = seed).
 */
export function applySurfaceFx(material: THREE.Material, fx: SurfaceFx): void {
  const glow = { value: fx.glow };
  const rim = { value: fx.rim };
  const halfW = (fx.halfW ?? 1).toFixed(4);
  const halfH = (fx.halfH ?? 0.5).toFixed(4);
  const faceZ = (fx.faceZ ?? 0.4).toFixed(4);
  const emblem = fx.emblem ?? 0;
  material.userData.fx = { glow, rim };
  material.customProgramCacheKey = () =>
    `fx-${emblem}-${fx.instanceFx ? 1 : 0}-${halfW}-${halfH}-${faceZ}-${fx.finish ?? ''}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = glow;
    shader.uniforms.uRim = rim;
    if (fx.instanceFx) shader.defines = { ...shader.defines, USE_INSTANCE_FX: '' };
    if (fx.finish === 'armour') shader.defines = { ...shader.defines, USE_ARMOUR: '' };
    if (fx.finish === 'gunmetal') shader.defines = { ...shader.defines, USE_GUNMETAL: '' };
    if (fx.finish === 'glaze') shader.defines = { ...shader.defines, USE_GLAZE: '' };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vLocalPos;
#if defined(USE_GLAZE) || defined(USE_ARMOUR)
varying float vCrown;
#endif
#ifdef USE_INSTANCE_FX
attribute vec4 aFx;
flat varying vec4 vFx;
#endif`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
#if defined(USE_GLAZE) || defined(USE_ARMOUR)
  // Soften the reflection where the four facets meet, keeping the outline and bevel sharp.
  vCrown = 1.0 - step(0.001, length(position.xy));
#endif
#ifdef USE_GLAZE
  objectNormal.xy *= 1.0 - 0.85 * vCrown;
#elif defined(USE_ARMOUR)
  objectNormal.xy *= mix(1.38, 0.08, vCrown);
  objectNormal.xy += position.xy * vec2(0.075, 0.09);
#endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vLocalPos = position;
#ifdef USE_INSTANCE_FX
vFx = aFx;
#endif`,
      );

    let faceCode = '';
    if (emblem === 1) {
      faceCode = `
  float em = starMask(fp * vec2(1.0, 1.0), 0.42) * isFace;
  totalEmissiveRadiance += vec3(1.0, 0.86, 0.5) * em * 5.0;
  totalEmissiveRadiance += vColor.rgb * starMask(fp, 0.62) * isFace * 0.9;`;
    } else if (emblem === 2) {
      faceCode = `
  float em = burstMask(fp) * isFace;
  totalEmissiveRadiance += mix(vec3(1.0, 0.45, 0.12), vec3(1.0, 0.9, 0.6), heat) * em * (2.2 + heat * 6.0);`;
    } else if (emblem === 3) {
      faceCode = `
  float em = rivetMask(vLocalPos.xy, vec2(${halfW}, ${halfH})) * isFace;
  totalEmissiveRadiance += vec3(0.6, 0.75, 1.0) * em * 0.5;`;
    }

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FX_FUNCTIONS}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
#ifdef USE_GLAZE
  // The facets slope down from the centre. Glaze collects at their base and thins over the lip.
  float pool = 1.0 - smoothstep(0.05, 0.7, vCrown);
  float lip = 1.0 - smoothstep(0.0, 0.12, vCrown);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.72, 0.48, 0.4), pool * 0.6);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.31, 0.15), lip * 0.15);
#endif
#ifdef USE_INSTANCE_FX
  diffuseColor.rgb *= 1.0 - 0.8 * vFx.w;
#endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
  {
    vec3 tint = vec3(1.0);
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR )
    tint = vColor.rgb;
#endif
    float heat = 0.0;
#ifdef USE_INSTANCE_FX
    heat = vFx.y;
#endif
    vec3 viewDir = normalize(vViewPosition);
    float fres = pow(1.0 - clamp(abs(dot(normal, viewDir)), 0.0, 1.0), 2.0);
    float edge = max(abs(vLocalPos.x) / ${halfW}, abs(vLocalPos.y) / ${halfH});
    totalEmissiveRadiance += tint * (uGlow * (1.0 + heat * 2.5) + uRim * (fres + 0.3 * smoothstep(0.7, 1.0, edge)));
    vec2 fp = vLocalPos.xy / vec2(${halfH}, ${halfH});
    float isFace = step(${faceZ}, vLocalPos.z);
    vec3 vColor_ = tint;
    ${faceCode.replace(/vColor\.rgb/g, 'vColor_')}
#ifdef USE_INSTANCE_FX
    // Leave the environment reflections on the facets as the inner light goes out.
    vec3 unlit = vec3(0.012, 0.016, 0.024) * (1.0 + 1.8 * smoothstep(0.74, 1.0, edge));
    totalEmissiveRadiance = mix(totalEmissiveRadiance, unlit, vFx.w);
#endif
  }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#if defined(USE_GLAZE) && defined(USE_INSTANCE_FX)
  // Cut through the clearcoat reflection too, so the gap stays dark in bright light.
  if (vFx.x > 0.0) outgoingLight = ceramicSplit(outgoingLight, vLocalPos.xy, vFx.z, vFx.w);
#elif defined(USE_ARMOUR) && defined(USE_INSTANCE_FX)
  outgoingLight = armourFace(outgoingLight, vLocalPos.xy, vFx);
#elif defined(USE_GUNMETAL) && defined(USE_INSTANCE_FX)
  // A cool reflection along the rolled metal edge, fading into the dark sides.
  float roll = smoothstep(${faceZ} - 0.135, ${faceZ} + 0.005, vLocalPos.z);
  outgoingLight *= vec3(0.47, 0.68, 0.9) * (0.62 + 0.56 * roll);
  outgoingLight += vec3(0.12, 0.21, 0.36) * (1.0 - vFx.w) * smoothstep(0.84, 1.0, roll);
#endif
  #include <opaque_fragment>`,
      );
  };
}

export const PARTICLE_VERTEX = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;
uniform float uScale;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / max(0.001, -mv.z);
}`;

export const PARTICLE_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  a *= a;
#ifdef DUST
  // Premultiplied, blended over the scene: coloured dust that shows against bright backgrounds.
  gl_FragColor = vec4(vColor * (a * vAlpha), a * vAlpha);
#else
  gl_FragColor = vec4(vColor * (a * vAlpha), 1.0);
#endif
}`;

/** Ribbon trail: soft-edged strip that fades from head (t = 0) to tail (t = 1). */
export const TRAIL_VERTEX = /* glsl */ `
attribute vec2 aTrail; // x: 0 head .. 1 tail, y: -1 .. 1 across
varying vec2 vTrail;
void main() {
  vTrail = aTrail;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const TRAIL_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vTrail;
void main() {
  float y2 = vTrail.y * vTrail.y;
  float across = 1.0 - y2 * y2;
  float along = clamp(1.0 - vTrail.x, 0.0, 1.0);
  along *= along * (3.0 - 2.0 * along);
  float a = across * along * uOpacity;
  gl_FragColor = vec4(uColor * a, a);
}`;

/** Default vignette strength of the screen pass. */
const SCREEN_VIGNETTE = 0.32;

/**
 * Final screen pass, straight to the canvas: the frame and its bloom added, then a gentle vignette, the colour
 * split (only for Refrakt's big moments), a lost life's dimming and Refrakt's spectrum (a rainbow of light round the
 * screen edges, its hues wheeling slowly round the frame), then ACES tone mapping and sRGB output (three's own chunks,
 * from the renderer's settings, as its OutputPass would apply them).
 */
export const SCREEN_FX_SHADER = {
  name: 'RefraktScreenFx',
  uniforms: {
    tScene: { value: null as THREE.Texture | null },
    tBloom: { value: null as THREE.Texture | null },
    uChroma: { value: 0 },
    uVignette: { value: SCREEN_VIGNETTE },
    uSpectrum: { value: 0 },
    uHue: { value: 0 },
    uDim: { value: 0 },
  },
  vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uChroma;
uniform float uVignette;
uniform float uSpectrum;
uniform float uHue;
uniform float uDim;
varying vec2 vUv;
vec3 hue2rgb(float h) {
  return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
}
// The frame with its bloom added (linear HDR).
vec3 frame(vec2 uv) {
  return texture2D(tScene, uv).rgb + texture2D(tBloom, uv).rgb;
}
void main() {
  vec2 c = vUv - 0.5;
  float d = dot(c, c);
  vec3 col;
  if (uChroma > 0.00005) {
    vec2 off = c * uChroma * (0.5 + d * 3.0);
    col = vec3(frame(vUv + off).r, frame(vUv).g, frame(vUv - off).b);
  } else {
    col = frame(vUv);
  }
  col *= 1.0 - uVignette * smoothstep(0.18, 0.75, d);
  if (uSpectrum > 0.001) {
    // Hue runs round the frame (one full spectrum per turn), rippling gently inwards.
    float turn = atan(c.y, c.x) / 6.2831853;
    float edge = smoothstep(0.06, 0.5, d);
    float ripple = 0.75 + 0.25 * sin(d * 40.0 - uHue * 25.0);
    col += hue2rgb(fract(turn + uHue)) * edge * ripple * uSpectrum * 0.6;
  }
  if (uDim > 0.001) {
    // The light left behind at the edges is silver. A narrow rim diffuses into a wider halo.
    float grey = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(col, vec3(grey), 0.6 * uDim) * (1.0 - 0.24 * uDim);
    vec2 inset = (0.5 - abs(c)) * vec2(1.6, 1.0);
    vec2 halo = exp(-inset * 16.0);
    vec2 rim = exp(-inset * 65.0);
    col += vec3(0.88, 0.93, 1.0) * dot(halo * 0.135 + rim * 0.15, vec2(1.0)) * uDim;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
};
