import * as THREE from 'three';
import { damp, lerp, smoothstep } from '../../engine/core/math';
import { POWERUPS } from '../powerups/powerUps';
import { PowerUpKind } from '../types';
import type { World } from '../World';
import { hdr } from '../../engine/render/hdr';

/** The ring: half its width and half its depth. */
const RING = new THREE.Vector2(2.8, 1.55);
/**
 * The ring wraps round the paddle: tilted up at the back (radians) and its middle this far below the paddle's, its front
 * lies just off the floor and its back is hidden behind the paddle. Lying flat, it would seem to sit below the paddle.
 */
const TILT = 0.25;
const DROP = 0.12;
/** How much of the ring shows, from the front round to where it goes behind the paddle: it empties from there on. */
const SHOWS = 0.75;
/** Half the thickness of the ring, and how far the quad reaches past it: further than any of its glow. */
const THICK = 0.1;
const MARGIN = 1.6;
/** Pulses a second. */
const PULSE_RATE = 1;
/** How bright the ring is as the magnet starts, and as it ends: a little dimmer, but still easy to see. */
const BRIGHT = 1.15;
const DIM = 0.9;

const VERTEX = /* glsl */ `
  varying vec2 vPos;
  void main() {
    vPos = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * One glowing tube of light round the paddle: nearly white along its middle, with its colour spilling onto the
 * floor about it. It empties from the back round to the front (uFill, 0-1) and swells with each pulse (uBeat).
 */
const FRAGMENT = /* glsl */ `
  varying vec2 vPos;
  uniform float uFill;
  uniform float uBeat;
  uniform float uLevel;
  uniform float uCatch;
  uniform vec3 uColor;
  void main() {
    const vec2 RING = vec2(${RING.x.toFixed(3)}, ${RING.y.toFixed(3)});
    // Both sides are alike. Along the ring, 0 is the front and PI the back; the light runs from the front to its end.
    vec2 p = vec2(abs(vPos.x), vPos.y);
    float end = uFill * ${(SHOWS * Math.PI).toFixed(3)};
    float f = length(p / RING);
    float d = abs(f * (f - 1.0) / max(length(p / (RING * RING)), 1e-3));
    if (atan(p.x / RING.x, -p.y / RING.y) > end) d = length(p - vec2(sin(end), -cos(end)) * RING);

    float soft = fwidth(f) * RING.y + 1e-4;
    float swell = max(uBeat, uCatch * 1.25);
    float thick = ${THICK.toFixed(3)} * (0.7 + 0.6 * uBeat);
    float tube = 1.0 - smoothstep(thick - soft, thick + soft, d);
    float core = exp(-d * d / (0.4 * thick * thick));
    // Inside the ring the glow falls away sooner, to keep it off the front of the paddle.
    float far = f < 1.0 ? d * 2.5 : d;
    float spill = exp(-far / (0.12 + 0.24 * uBeat)) * (0.12 + 0.68 * swell) + exp(-far / 0.55) * (0.03 + 0.25 * swell);
    spill *= 1.0 - smoothstep(${(MARGIN * 0.6).toFixed(2)}, ${(MARGIN * 0.95).toFixed(2)}, d);

    float body = tube * (0.62 + 0.63 * swell);
    vec3 light = uColor * (body + spill) + vec3(0.9, 0.75, 1.0) * core * (0.25 + 0.85 * swell);
    // The tube covers the floor; its spill mostly adds light to it.
    gl_FragColor = vec4(light, min(tube + spill * 0.5, 1.0)) * uLevel;
    gl_FragColor.a = min(gl_FragColor.a, 1.0);
  }
`;

/**
 * The Magnet power-up's light: a glowing ring round the paddle, which is also its countdown. It empties
 * from the back round to the front, and dims a little, as the time runs out. It pulses, and flares as a ball is caught.
 */
export class MagnetView {
  private readonly mesh: THREE.Mesh;
  private phase = 0;
  /** 0-1: how far the ring has faded in, and how much of the magnet's time is left. */
  private shown = 0;
  private time = 0;
  private readonly uniforms = {
    uFill: { value: 0 },
    uBeat: { value: 0 },
    uLevel: { value: 0 },
    uCatch: { value: 0 },
    uColor: { value: hdr(POWERUPS[PowerUpKind.Magnet].color, 1.6) },
  };

  /** `paddle`: the paddle's model (PaddleView.group), which carries the ring, so it rocks and lifts with it. */
  constructor(paddle: THREE.Object3D) {
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry((RING.x + MARGIN) * 2, (RING.y + MARGIN) * 2),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        // Covers what is behind it rather than adding to it, so it stays its own colour over a bright floor.
        premultipliedAlpha: true,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.mesh.rotation.x = -Math.PI / 2 + TILT;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    this.mesh.position.y = -DROP;
    paddle.add(this.mesh);
  }

  /** The paddle caught a ball. */
  pulse(): void {
    this.uniforms.uCatch.value = 1;
  }

  update(world: World, dt: number): void {
    const u = this.uniforms;
    const left = world.effectTime[PowerUpKind.Magnet];
    if (left > 0) this.time = damp(this.time, left / POWERUPS[PowerUpKind.Magnet].duration, 7, dt);
    this.shown = damp(this.shown, left > 0 ? 1 : 0, 7, dt);
    u.uCatch.value = damp(u.uCatch.value, 0, 5, dt);
    this.mesh.visible = this.shown > 0.01;
    if (!this.mesh.visible) {
      this.phase = 0;
      this.time = 0; // the next one fills up from the front
      return;
    }
    this.phase = (this.phase + dt * PULSE_RATE) % 1;
    u.uFill.value = this.time;
    // A quick swell each pulse, and a slower fall.
    u.uBeat.value = Math.max(smoothstep(0.75, 1, this.phase), Math.exp(-3.5 * this.phase));
    u.uLevel.value = this.shown * lerp(DIM, BRIGHT, this.time);
  }
}
