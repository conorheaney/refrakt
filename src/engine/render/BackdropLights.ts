import * as THREE from 'three';

/** Most lights a backdrop gives off at once (every shader that reads them is built for this many). */
export const MAX_BACKDROP_LIGHTS = 8;

/**
 * The light a world's backdrop gives off: glows on things painted in it (its accents, themes/scenery/
 * BackdropAccentsView.ts, write them here every frame). Each is a point on the painting (0-1 across, 0-1 down), how far
 * its light reaches (a share of the painting's height), its colour and how bright it is right now.
 *
 * Anything drawn over the backdrop can read it, without knowing what gave the light off: an ambience's particles
 * glow where it reaches them (BACKDROP_LIGHT_GLSL, with `uniforms` spread into the shader's). With no lights (a
 * world whose painting has none, or no painting showing) it gives no light, and they look as they would anyway.
 */
export class BackdropLights {
  readonly uniforms = {
    /** The painting's crop to cover the stage (shared with the backdrop: Environment.backdropFit). */
    uBackRepeat: { value: new THREE.Vector2(1, 1) },
    uBackOffset: { value: new THREE.Vector2(0, 0) },
    /** The painting's width over its height. */
    uBackAspect: { value: 16 / 9 },
    uBackCount: { value: 0 },
    /** Each light: x, y and reach on the painting, and its brightness now. */
    uBackSpot: { value: Array.from({ length: MAX_BACKDROP_LIGHTS }, () => new THREE.Vector4()) },
    /** Each light's colour (linear RGB). */
    uBackColor: { value: Array.from({ length: MAX_BACKDROP_LIGHTS }, () => new THREE.Color()) },
  };

  /** `fit`: the backdrop's crop, shared (its vectors are used as they are, so they follow it). */
  constructor(fit?: { readonly repeat: THREE.Vector2; readonly offset: THREE.Vector2 }) {
    if (fit) {
      this.uniforms.uBackRepeat.value = fit.repeat;
      this.uniforms.uBackOffset.value = fit.offset;
    }
  }

  /** How many lights there are now. */
  get count(): number {
    return this.uniforms.uBackCount.value;
  }

  /** Light `i` now. */
  light(i: number): { x: number; y: number; reach: number; brightness: number; color: THREE.Color } {
    const s = this.uniforms.uBackSpot.value[i];
    return { x: s.x, y: s.y, reach: s.z, brightness: s.w, color: this.uniforms.uBackColor.value[i] };
  }

  /** The painting's shape (width over height). */
  set imageAspect(aspect: number) {
    this.uniforms.uBackAspect.value = aspect;
  }

  /** Sets the lights to the first `count` of `lights` (any past MAX_BACKDROP_LIGHTS are dropped). `color`: linear RGB. */
  set(
    lights: readonly { x: number; y: number; reach: number; brightness: number; color: THREE.Color }[],
    count = lights.length,
  ): void {
    const n = Math.min(count, lights.length, MAX_BACKDROP_LIGHTS);
    for (let i = 0; i < n; i++) {
      const l = lights[i];
      this.uniforms.uBackSpot.value[i].set(l.x, l.y, l.reach, l.brightness);
      this.uniforms.uBackColor.value[i].copy(l.color);
    }
    this.uniforms.uBackCount.value = n;
  }

  /** No lights (no painting showing, or one with none). */
  clear(): void {
    this.uniforms.uBackCount.value = 0;
  }
}

/**
 * GLSL for reading the backdrop's light (BackdropLights.uniforms). `backdropLight(screen, reach)`: the light at a
 * point on screen (0-1, y up), each light's colour times its brightness, falling off smoothly over `reach` times
 * its own reach (1: as far as its glow on the painting; more for things in the air nearer the light).
 */
export const BACKDROP_LIGHT_GLSL = /* glsl */ `
uniform vec2 uBackRepeat;
uniform vec2 uBackOffset;
uniform float uBackAspect;
uniform int uBackCount;
uniform vec4 uBackSpot[${MAX_BACKDROP_LIGHTS}];
uniform vec3 uBackColor[${MAX_BACKDROP_LIGHTS}];

vec3 backdropLight(vec2 screen, float reach) {
  vec2 uv = uBackOffset + screen * uBackRepeat;
  vec2 art = vec2(uv.x, 1.0 - uv.y);
  vec3 c = vec3(0.0);
  for (int i = 0; i < ${MAX_BACKDROP_LIGHTS}; i++) {
    if (i >= uBackCount) break;
    vec4 spot = uBackSpot[i];
    // Distance in heights of the painting, so the light is round whatever its shape.
    vec2 d = (art - spot.xy) * vec2(uBackAspect, 1.0) / (spot.z * reach);
    c += uBackColor[i] * spot.w * exp(-dot(d, d));
  }
  return c;
}
`;
