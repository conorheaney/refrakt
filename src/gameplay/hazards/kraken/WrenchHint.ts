import * as THREE from 'three';
import { countShown, timesShown } from '../../../engine/timesShown';

/** How many grabs it is shown for, ever, and how far above the paddle's middle it hangs. */
export const HINT_GRABS = 2;
const HINT_NAME = 'krakenWrench';
const ABOVE = 2.5;
const WIDE = 5.2;
const TALL = 1.7;

const VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = (uv - 0.5) * vec2(${WIDE.toFixed(2)}, ${TALL.toFixed(2)});
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uShown;
uniform vec2 uLit; // how lit the left and right arrows are, 0-1
varying vec2 vP;

float segment(vec2 p, vec2 a, vec2 b) {
  vec2 d = b - a;
  return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0));
}

void main() {
  float lit = vP.x < 0.0 ? uLit.x : uLit.y;
  // One arrow, mirrored: it leans outwards as it lights.
  vec2 p = vec2(abs(vP.x) - 1.25 - 0.22 * lit, abs(vP.y));
  float d = min(segment(p, vec2(-0.5, 0.0), vec2(0.4, 0.0)), segment(p, vec2(0.45, 0.0), vec2(0.08, 0.36)));
  float line = 1.0 - smoothstep(0.075, 0.115, d);
  float edge = 1.0 - smoothstep(0.13, 0.24, d);
  float halo = exp(-d * 7.0) * lit * 0.5;
  vec3 light = mix(uColor * 0.55, mix(uColor, vec3(1.0), 0.55) * 1.7, lit);
  // A dark edge keeps it readable over the bright water.
  float alpha = max(line * (0.55 + 0.45 * lit), max(edge * 0.4, halo));
  vec3 color = mix(uColor * halo, light, line);
  gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0) * uShown);
}`;

/**
 * A pair of arrows over the held paddle, lighting left, right, left: the way to wrench free. Shown only the first
 * couple of times a player is caught.
 */
export class WrenchHint {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly lit = new THREE.Vector2();
  private readonly uniforms = {
    uColor: { value: new THREE.Color() },
    uShown: { value: 0 },
    uLit: { value: this.lit },
  };
  private showing = false;
  private time = 0;

  constructor() {
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(WIDE, TALL),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      }),
    );
    this.mesh.renderOrder = 30;
    this.mesh.visible = false;
  }

  tint(color: THREE.Color): void {
    this.uniforms.uColor.value.copy(color);
  }

  /** The paddle has been caught. */
  caught(): void {
    if (timesShown(HINT_NAME) >= HINT_GRABS) return;
    countShown(HINT_NAME);
    this.showing = true;
    this.time = 0;
  }

  update(held: boolean, x: number, y: number, dt: number): void {
    if (!held) this.showing = false;
    const shown = this.uniforms.uShown;
    shown.value += ((this.showing ? 1 : 0) - shown.value) * (1 - Math.exp(-14 * dt));
    this.mesh.visible = this.showing || shown.value > 0.01;
    if (!this.mesh.visible) return;
    if (held) this.mesh.position.set(x, y + ABOVE, 0.5);
    this.time += dt;
    // Left, right, left: about as fast as it should be done, without flashing.
    const sway = Math.sin(this.time * 11);
    this.lit.set(Math.max(0, sway), Math.max(0, -sway));
  }
}
