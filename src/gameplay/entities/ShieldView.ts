import * as THREE from 'three';
import { FIELD, SHIELD } from '../config';
import { clamp } from '../../engine/core/math';
import type { World } from '../World';
import { hdr } from '../../engine/render/hdr';

/** The beam's quad reaches this far below and above its line (room for the halo and emitter nodes). */
const SHIELD_BELOW = 0.35;
const SHIELD_ABOVE = 0.35;
/** How far the force-field netting reaches back across the floor behind the beam (world units, -z). */
const NET_DEPTH = 5;
/** How much each side of the netting draws in per unit it reaches back. */
const NET_TAPER = 0.3;

const SHIELD_VERTEX = /* glsl */ `
  varying vec2 vPos;
  uniform float uLength;
  void main() {
    vPos = vec2(position.x * uLength, (position.y + 0.5) * ${(SHIELD_BELOW + SHIELD_ABOVE).toFixed(3)} - ${SHIELD_BELOW.toFixed(3)});
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * The barrier's beam, drawn additively on one quad laid over its line. It burns thick and cyan for as long as the
 * netting behind it (NET_FRAGMENT) has any reach left; then uLevel, its own strength, runs from 1 to 0 over the last
 * END seconds and it thins, breaks up into sputtering segments and goes out. Emitter nodes burn at both ends, energy
 * flows along it, and a hit flares white and ripples out from where the ball struck.
 */
const SHIELD_FRAGMENT = /* glsl */ `
  varying vec2 vPos;
  uniform float uLength;
  uniform float uTime;
  uniform float uLevel;
  uniform float uFill;
  uniform float uFlicker;
  uniform float uHitX;
  uniform float uHitAge;
  uniform vec3 uColor;

  float hash(float n) { return fract(sin(n) * 43758.5453); }

  void main() {
    float x = vPos.x;
    float y = vPos.y;
    float halfL = uLength * 0.5;
    float level = uLevel;
    // Ignition: the beam spreads out from the middle when the barrier comes up.
    float reach = uFill * (halfL + 0.3);
    float lit = smoothstep(reach, reach - 0.4, abs(x));

    // Hit: white-hot spot where the ball struck, a ripple racing to both ends.
    float d = abs(x - uHitX);
    float rippleFade = exp(-uHitAge * 2.0);
    float ripple = exp(-pow((d - uHitAge * 24.0) / 0.8, 2.0)) * rippleFade;
    float spot = exp(-d * d / 1.5) * exp(-uHitAge * 4.5);
    float flare = clamp(1.0 - uHitAge * 2.2, 0.0, 1.0);

    // Damage: below full strength the beam breaks into segments that drop out and come back.
    float damage = clamp(1.0 - level, 0.0, 1.0);
    // Uneven segments, so the dropouts read as faults rather than a regular stripe.
    float seg = floor(x * 1.3 + sin(x * 0.55) * 1.7);
    float tick = floor(uTime * 11.0 + hash(seg) * 3.0);
    float gap = step(1.0 - damage * 0.4, hash(seg * 7.13 + tick * 1.37));
    float crackle = step(0.985 - damage * 0.03, hash(floor(x * 6.0) * 3.1 + floor(uTime * 30.0) * 0.71));

    // The beam: a core that thins and a halo that narrows as strength drains.
    float w = mix(0.018, 0.05, level);
    float core = exp(-y * y / (w * w));
    float halo = exp(-y * y / (w * w * 9.0)) * 0.45;
    float flow = 0.8 + 0.2 * sin(abs(x) * 2.2 - uTime * 9.0);
    float beam = (core * 1.8 + halo) * flow * (1.0 - gap * 0.7) * (0.35 + 0.65 * level);

    // Emitter nodes at both ends.
    float ex = abs(x) - (halfL - 0.15);
    float node = exp(-(ex * ex + y * y) / mix(0.012, 0.035, level)) * 2.5;

    float glow = (beam + node) * uFlicker + crackle * core * 3.0;
    float hit = (ripple + spot * 2.0) * (core * 2.5 + halo * 2.0) + flare * core * 1.5;
    vec3 col = uColor * glow + mix(uColor, vec3(1.0), 0.65) * hit * 2.4;
    float ends = smoothstep(halfL + 0.1, halfL - 0.05, abs(x));
    gl_FragColor = vec4(col * lit * ends, 1.0);
  }
`;

const NET_VERTEX = /* glsl */ `
  varying vec2 vPos;
  uniform float uLength;
  void main() {
    // The quad lies flat on the floor: x along the beam, y how far back from it.
    vPos = vec2(position.x * uLength, -position.z * ${NET_DEPTH.toFixed(3)});
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * The force field's netting: hexagonal cells laid across the floor behind the beam, running back into the scene, with
 * energy drifting away from the line. It is the barrier's clock: uNet is how much of its full depth it still reaches,
 * and its lit front edge draws in to the beam as time runs down. A hit flares it and rings out across it.
 */
const NET_FRAGMENT = /* glsl */ `
  varying vec2 vPos;
  uniform float uLength;
  uniform float uTime;
  uniform float uNet;
  uniform float uFill;
  uniform float uFlicker;
  uniform float uHitX;
  uniform float uHitAge;
  uniform vec3 uColor;
  const float NET_TAPER = ${NET_TAPER.toFixed(3)};

  // Distance to the nearest edge of a hexagonal cell (0 on the edge).
  float hexEdge(vec2 p) {
    p.x *= 1.1547;
    p.y += mod(floor(p.x), 2.0) * 0.5;
    p = abs(fract(p) - 0.5);
    return abs(max(p.x * 1.5 + p.y, p.y * 2.0) - 1.0);
  }

  void main() {
    float x = vPos.x;
    float back = vPos.y;
    float halfL = uLength * 0.5;
    float flare = clamp(1.0 - uHitAge * 1.6, 0.0, 1.0);
    // How far back it reaches now; a hit makes it surge out for a moment.
    float reach = ${NET_DEPTH.toFixed(3)} * uNet + flare * 1.5 * smoothstep(0.0, 0.1, uNet);
    float front = smoothstep(reach, reach - min(0.35, reach * 0.5 + 0.001), back);
    float strength = 1.0 + flare * 0.7;
    float fade = exp(-back / (${NET_DEPTH.toFixed(3)} * 0.4)) * smoothstep(0.0, 0.12, back) * front;
    // The front edge glows once it has begun to draw in, so its place is easy to read.
    float rim = exp(-pow((back - reach + 0.2) / 0.13, 2.0)) * smoothstep(1.0, 0.92, uNet) * smoothstep(0.0, 0.08, uNet);
    float cells = 1.0 - smoothstep(0.0, 0.1, hexEdge(vec2(x * 1.5, back * 1.5 - uTime * 0.4)));
    // Bands of energy rolling away from the beam.
    float wave = 0.55 + 0.45 * sin(back * 5.0 - uTime * 5.0 + sin(x * 0.5) * 1.5);
    // A hit rings out across the netting from where the ball struck.
    float r = length(vec2(x - uHitX, back));
    float ring = exp(-pow((r - uHitAge * 12.0) / 0.5, 2.0)) * exp(-uHitAge * 1.8);
    float lit = smoothstep(uFill * (halfL + 0.3), uFill * (halfL + 0.3) - 0.4, abs(x));
    // The sides draw in a little as the netting runs back.
    float edge = halfL - back * NET_TAPER;
    float sides = smoothstep(edge, edge - 0.8, abs(x));
    float net = fade * (cells * (0.45 * wave + ring * 3.0) + 0.06) * strength * uFlicker + rim * (0.12 + 0.3 * cells) * uFlicker;
    vec3 col = uColor * net + vec3(1.0) * cells * ring * fade * 0.8;
    gl_FragColor = vec4(col * lit * sides, 1.0);
  }
`;

/** Seconds after a save before its cost starts to show (so the pulse reads first), and how long that takes to drain. */
const SHIELD_DRAIN_DELAY = 0.2;
const SHIELD_DRAIN = 0.8;
/** One save's cost, as a share of full strength. */
const SAVE = SHIELD.saveCost / SHIELD.seconds;
/** Shown strength this far over the real one is a save's cost still draining, not just time passing. */
const DROP_GAP = 0.02;
/** The share of its time (its last 2 seconds) in which the netting is gone and the beam flickers out. */
const END = 2 / SHIELD.seconds;

/**
 * The barrier along the floor. The netting behind the beam draws in as its time runs down; once that
 * is gone the beam flickers out. A save makes both flare and ripple, then the netting drops back by what it cost.
 */
export class ShieldView {
  private readonly mesh: THREE.Mesh;
  private readonly net: THREE.Mesh;
  private readonly uniforms = {
    uLength: { value: FIELD.halfWidth * 2 },
    uTime: { value: 0 },
    uLevel: { value: 0 },
    uNet: { value: 0 },
    uFill: { value: 0 },
    uFlicker: { value: 1 },
    uHitX: { value: 0 },
    uHitAge: { value: 99 },
    uColor: { value: hdr(0x6ff0ff, 1.8) },
  };
  /** Shown strength 0-1; trails the real one so what a save costs drains away visibly. */
  private level = 0;
  private fill = 0;
  private hold = 0;
  private hitX = 0;
  private hitAge = 99;
  private time = 0;

  constructor(scene: THREE.Scene) {
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: SHIELD_VERTEX,
      fragmentShader: SHIELD_FRAGMENT,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);

    // The netting shares the beam's uniforms; its quad lies flat, reaching back from the beam's line.
    const netGeo = new THREE.PlaneGeometry(1, 1);
    netGeo.rotateX(-Math.PI / 2);
    netGeo.translate(0, 0, -0.5);
    this.net = new THREE.Mesh(
      netGeo,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: NET_VERTEX,
        fragmentShader: NET_FRAGMENT,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.net.visible = false;
    this.net.renderOrder = 1;
    scene.add(this.net);
  }

  /** The ball struck the barrier at x. */
  pulse(x: number): void {
    this.hitX = x;
    this.hitAge = 0;
    this.hold = SHIELD_DRAIN_DELAY;
  }

  update(world: World, dt: number): void {
    this.time += dt;
    this.hitAge += dt;
    const target = world.shieldTime / SHIELD.seconds;
    const draining = this.level - target > DROP_GAP;
    if (target > this.level) {
      // Picked up (or topped up): strength surges in and, from nothing, the beam ignites outward.
      if (this.level <= 0.001) this.fill = 0;
      this.level = Math.min(target, this.level + dt * 2.5);
      this.hold = 0;
    } else if (draining) {
      if (this.hold > 0) this.hold -= dt;
      // One save's worth of strength drains over SHIELD_DRAIN.
      else this.level = Math.max(target, this.level - (dt * SAVE) / SHIELD_DRAIN);
    } else this.level = target;
    this.fill = target > 0 || this.level > 0 ? Math.min(1, this.fill + dt * 2.2) : this.fill;

    const visible = this.level > 0.002 || this.hitAge < 1;
    this.mesh.visible = this.net.visible = visible;
    if (!visible) return;

    // The netting spends all but the last of the time; the beam holds until then.
    const net = clamp((this.level - END) / (1 - END), 0, 1);
    const beam = clamp(this.level / END, 0, 1);
    let flicker = 1;
    if (draining && this.hold <= 0) {
      // Losing energy: hard stutters as it drops.
      flicker = Math.random() < 0.4 ? 0.25 : 1;
    } else if (beam < 1) {
      // Going out: a nervous shimmer, with dropouts that come thicker towards the end.
      flicker = 0.8 + 0.2 * Math.sin(this.time * 23) * Math.sin(this.time * 7.1);
      if (Math.random() < 0.05 + 0.3 * (1 - beam)) flicker = 0.25;
      flicker *= Math.min(1, beam * 5);
    }

    const length = world.shieldRight - world.shieldLeft;
    const cx = (world.shieldLeft + world.shieldRight) / 2;
    const u = this.uniforms;
    u.uLength.value = length;
    u.uTime.value = this.time;
    u.uLevel.value = beam;
    u.uNet.value = net;
    u.uFill.value = this.fill;
    u.uFlicker.value = flicker;
    u.uHitX.value = this.hitX - cx;
    u.uHitAge.value = this.hitAge;
    this.mesh.scale.set(length, SHIELD_BELOW + SHIELD_ABOVE, 1);
    this.mesh.position.set(cx, world.shieldY + (SHIELD_ABOVE - SHIELD_BELOW) / 2, 0.2);
    this.net.scale.set(length, 1, NET_DEPTH);
    this.net.position.set(cx, world.shieldY + 0.02, 0.2);
  }
}
