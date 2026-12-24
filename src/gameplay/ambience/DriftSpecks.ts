import * as THREE from 'three';
import { BACKDROP_LIGHT_GLSL } from '../../engine/render/BackdropLights';
import { particleDepth, PATH_GLSL } from './Ambience';

/**
 * GLSL for specks that hang in the air or water, carried sideways (uDrift) within their path's band, thinned out by
 * uDensity, brushed aside by the ball and lit by the backdrop. For geometry with DriftSpecks.addVariation.
 */
export const DRIFT_SPECKS_GLSL = /* glsl */ `
${PATH_GLSL}
${BACKDROP_LIGHT_GLSL}
uniform float uTime;
uniform float uDrift;
uniform float uScale;
uniform float uDensity;
uniform vec2 uBall;
uniform vec3 uColor;
/** Where each speck's band starts and how wide it is (on the paths' plane). */
attribute vec2 aBand;
/** Each speck: its own variation, phase, place up its band (0-1), and its place in the density (0-1). */
attribute vec4 aRand;
varying float vAlpha;
varying vec3 vColor;

/** Whether this speck is thinned out (and if so, puts it off screen). */
bool thinnedOut() {
  if (aRand.w <= uDensity) return false;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = 0.0;
  vAlpha = 0.0;
  return true;
}
/** The band's left end and width at depth scale k. */
vec2 bandAt(float k) { return vec2(uCam.x + (aBand.x - uCam.x) * k, aBand.y * k); }
/** Fades out at the band's ends, so wrapping round never pops. */
float bandEdge(float u, float width) { return smoothstep(0.0, 1.5, u) * smoothstep(width, width - 1.5, u); }
/** The ball brushes specks near the play aside. */
vec2 brushedAside(vec2 p, float z) {
  vec2 d = p - uBall;
  float dl = length(d);
  return p + d / max(dl, 0.001) * (1.0 - smoothstep(0.0, 1.8, dl)) * (1.0 - smoothstep(0.0, 4.0, abs(z))) * 0.9;
}
`;

/**
 * The geometry of specks scattered along an ambience's paths (Ambience.scatter), each with the band it wanders in: up
 * to `max` of them in one draw call. The shader moves them.
 */
export class DriftSpecks {
  readonly geometry = new THREE.BufferGeometry();
  private readonly starts: THREE.BufferAttribute;
  private readonly bands: THREE.BufferAttribute;

  /** Their depths are between `zMin` and `zMax`, clear of the bricks (particleDepth). */
  constructor(
    readonly max: number,
    zMin: number,
    zMax: number,
  ) {
    this.starts = new THREE.BufferAttribute(new Float32Array(max * 3), 3);
    this.bands = new THREE.BufferAttribute(new Float32Array(max * 2), 2);
    for (let i = 0; i < max; i++) this.starts.setZ(i, particleDepth(zMin, zMax));
    this.geometry.setAttribute('position', this.starts);
    this.geometry.setAttribute('aBand', this.bands);
  }

  /** Gives each speck its own random variation (aRand in DRIFT_SPECKS_GLSL). */
  addVariation(): this {
    const rand = new Float32Array(this.max * 4);
    for (let i = 0; i < this.max; i++)
      rand.set([Math.random(), Math.random() * Math.PI * 2, Math.random(), Math.random()], i * 4);
    this.geometry.setAttribute('aRand', new THREE.BufferAttribute(rand, 4));
    return this;
  }

  /** How they are drawn. */
  points(material: THREE.Material): THREE.Points {
    const points = new THREE.Points(this.geometry, material);
    // Specks are placed in the vertex shader, so the geometry's bounds say nothing about what is on screen.
    points.frustumCulled = false;
    points.renderOrder = 10;
    return points;
  }

  /** Speck `i` starts at (x, y), in the band from `left`, `width` wide. */
  set(i: number, x: number, y: number, left: number, width: number): void {
    this.starts.setXY(i, x, y);
    this.bands.setXY(i, left, width);
  }

  /** The first `count` are drawn, where they were last set. */
  commit(count: number): void {
    this.geometry.setDrawRange(0, count);
    this.starts.needsUpdate = true;
    this.bands.needsUpdate = true;
  }

  get count(): number {
    return this.geometry.drawRange.count;
  }

  /** Where speck `i` starts on its path, and the band (left, width) it wanders in. */
  at(i: number): { x: number; y: number; left: number; width: number } {
    const { starts, bands } = this;
    return { x: starts.getX(i), y: starts.getY(i), left: bands.getX(i), width: bands.getY(i) };
  }
}
