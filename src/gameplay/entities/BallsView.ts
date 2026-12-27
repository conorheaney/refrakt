import * as THREE from 'three';
import { BALL, COMBO } from '../config';
import { COMBO_START } from '../moments';
import { clamp, lerp } from '../../engine/core/math';
import { reducedMotion } from '../../engine/reducedMotion';
import { PowerUpKind } from '../types';
import type { World } from '../World';
import type { ParticleSystem } from '../../engine/render/ParticleSystem';
import { TRAIL_FRAGMENT, TRAIL_VERTEX } from '../../engine/render/shaders';
import { Trail } from './Trail';

/**
 * Refrakt's surface: spectral bands spiralling round the sphere (hue runs along longitude and climbs with
 * latitude), with soft bright seams between them, so spinning the ball sweeps the colours through.
 */
function createSpectrumTexture(): THREE.DataTexture {
  const w = 256;
  const h = 128;
  const data = new Uint8Array(w * h * 4);
  const c = new THREE.Color();
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const phase = (u * 2 + v * 1.5) % 1; // two full spectra round the equator, so it tiles seamlessly
      const seam = Math.pow(Math.abs(Math.sin(phase * Math.PI * 6)), 18); // fine light filaments
      c.setHSL(phase, 1, 0.45 + 0.35 * seam);
      const k = (y * w + x) * 4;
      data[k] = Math.round(c.r * 255);
      data[k + 1] = Math.round(c.g * 255);
      data[k + 2] = Math.round(c.b * 255);
      data[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * The combo's clock as a faint ring round each ball (BallsView): an arc from the top, clockwise, as long as the time
 * left (`uFill`, 0-1), with a bright moving tip and a faint afterglow on the spent arc.
 */
const COMBO_RING_VERTEX = /* glsl */ `
varying vec2 vPos;
void main() {
  vPos = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const COMBO_RING_FRAGMENT = /* glsl */ `
uniform float uFill;
uniform float uOpacity;
uniform vec3 uColor;
uniform float uRadius;
uniform float uHalf;
varying vec2 vPos;
void main() {
  float a = atan(vPos.x, vPos.y) / 6.2831853;
  a = a < 0.0 ? a + 1.0 : a;
  float arc = 1.0 - smoothstep(uFill - 0.015, uFill, a);
  float band = 1.0 - smoothstep(uHalf * 0.35, uHalf, abs(length(vPos) - uRadius));
  float tip = smoothstep(uFill - 0.06, uFill, a) * arc;
  float alpha = (0.12 + 0.88 * arc + 1.4 * tip) * band * uOpacity;
  gl_FragColor = vec4(uColor * alpha, alpha);
}
`;
/** The ring's radius and half its width, world units (the ball's radius is BALL.radius). */
const COMBO_RING_RADIUS = BALL.radius * 1.62;
const COMBO_RING_HALF = BALL.radius * 0.13;
/** Seconds left at which the ring starts to warm and pulse. */
const COMBO_RING_WARN = 3;
/** As a combo starts its ring closes in on the ball from this many times its size, over this many seconds. */
const COMBO_RING_FROM: number = COMBO_START.ring.from;
const COMBO_RING_CLOSE: number = COMBO_START.ring.close;

export class BallsView {
  /** Nothing drawn: the power-up console stands where the ball waits. */
  stowed = false;
  /** Interpolated position of the lowest ball, used for lighting and camera focus. */
  focusX = 0;
  focusY = 0;
  hasFocus = false;

  private readonly meshes: THREE.Mesh[] = [];
  private readonly rings: THREE.Mesh[] = [];
  private readonly ringMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uFill: { value: 1 },
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color(0xffc93b) },
      uRadius: { value: COMBO_RING_RADIUS },
      uHalf: { value: COMBO_RING_HALF },
    },
    vertexShader: COMBO_RING_VERTEX,
    fragmentShader: COMBO_RING_FRAGMENT,
    transparent: true,
    premultipliedAlpha: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private readonly ringGold = new THREE.Color(0xffc93b);
  private readonly ringHot = new THREE.Color(0xff6a3a);
  /** The ring's fade in and out (0-1), and the time left it last showed (held while it fades out). */
  private ringShow = 0;
  /** Seconds since the combo started, while its ring closes in. */
  private ringAge = COMBO_RING_CLOSE;
  private ringScale = 1;
  private ringFill = 1;
  private lastComboBricks = 0;
  private hitPulse = 0;
  private readonly trails: Trail[] = [];
  private readonly wasActive: boolean[] = [];
  // Satin pearl rather than a mirror: soft, broad highlights that don't crawl or trip the bloom, plus a
  // small steady self-glow so the ball stays easy to pick out against bricks and shards.
  private readonly matChrome = new THREE.MeshStandardMaterial({
    color: 0xf3f5f8,
    roughness: 0.32,
    metalness: 0.45,
    envMapIntensity: 0.85,
    emissive: 0x7d8796,
    emissiveIntensity: 0.3,
  });
  private readonly matFire = new THREE.MeshStandardMaterial({
    color: 0xffc27a,
    emissive: 0xff5a10,
    emissiveIntensity: 1.4,
    roughness: 0.4,
    metalness: 0.2,
  });
  private readonly spectrum = createSpectrumTexture();
  // Refrakt: the ball becomes spinning light. Lit from within by the spectrum (the texture's hue scrolls too),
  // with a little gloss left on so it still reads as a solid ball.
  private readonly matRefrakt = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: this.spectrum,
    emissive: 0xffffff,
    emissiveMap: this.spectrum,
    emissiveIntensity: 0.6,
    roughness: 0.22,
    metalness: 0.1,
    envMapIntensity: 0.6,
  });
  private readonly trailMaterial: THREE.ShaderMaterial;
  private readonly trailWhite = new THREE.Color(0.8, 0.83, 0.9);
  private readonly trailFire = new THREE.Color(1, 0.45, 0.12);
  private readonly trailCombo = new THREE.Color(1, 0.72, 0.2);
  private readonly trailRefrakt = new THREE.Color();
  private readonly glint = new THREE.Color();
  private emberAcc = 0;
  private glintAcc = 0;
  /** Seconds of Refrakt seen so far, driving the spin and the colour cycle. */
  private refraktClock = 0;
  /** Current hue of the Refrakt light (0..1), for the trail and the ball light. */
  refraktHue = 0;

  constructor(scene: THREE.Scene) {
    this.trailMaterial = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(1, 1, 1) }, uOpacity: { value: 0.3 } },
      vertexShader: TRAIL_VERTEX,
      fragmentShader: TRAIL_FRAGMENT,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const geo = new THREE.SphereGeometry(BALL.radius, 48, 32);
    const ringGeo = new THREE.RingGeometry(
      COMBO_RING_RADIUS - COMBO_RING_HALF,
      COMBO_RING_RADIUS + COMBO_RING_HALF,
      96,
    );
    for (let i = 0; i < BALL.capacity; i++) {
      const mesh = new THREE.Mesh(geo, this.matChrome);
      mesh.visible = false;
      this.meshes.push(mesh);
      const ring = new THREE.Mesh(ringGeo, this.ringMaterial);
      ring.visible = false;
      ring.renderOrder = 2;
      this.rings.push(ring);
      scene.add(ring);
      const trail = new Trail(this.trailMaterial);
      this.trails.push(trail);
      this.wasActive.push(false);
      scene.add(mesh, trail.mesh);
    }
    // A ball changes material in play (fire, Refrakt), and only materials in the scene get their shaders built
    // up front (GameView.prewarm): a hidden ball in each of the others, so none is built mid-game.
    for (const material of [this.matFire, this.matRefrakt]) {
      const keeper = new THREE.Mesh(geo, material);
      keeper.visible = false;
      scene.add(keeper);
    }
  }

  /**
   * The combo clock's ring: fades in as a combo starts and out as it ends (holding the time it last showed), faint
   * gold draining clockwise; in its last seconds it warms towards red and pulses.
   * Starting, it closes in on the ball, bright, to lead the eye there while play holds still.
   */
  private updateRing(world: World, dt: number): void {
    const on = world.comboActive;
    if (on && this.ringShow === 0) this.ringAge = 0;
    this.ringAge = Math.min(COMBO_RING_CLOSE, this.ringAge + dt);
    const calm = reducedMotion();
    const open = calm ? 0 : Math.pow(1 - this.ringAge / COMBO_RING_CLOSE, 2);
    // A volley of breaks within one frame gives a single kick.
    this.hitPulse = on && world.comboBricks > this.lastComboBricks && !calm ? 1 : Math.max(0, this.hitPulse - dt * 5);
    this.lastComboBricks = world.comboBricks;
    this.ringScale = 1 + (COMBO_RING_FROM - 1) * open + 0.22 * this.hitPulse ** 2;
    this.ringShow = clamp(this.ringShow + (on ? dt * 6 : -dt * 4), 0, 1);
    if (on) this.ringFill = world.comboTime / COMBO.seconds;
    const left = world.comboTime;
    const warn = on ? clamp(1 - left / COMBO_RING_WARN, 0, 1) : 0;
    const u = this.ringMaterial.uniforms;
    u.uFill.value = this.ringFill;
    (u.uColor.value as THREE.Color).copy(this.ringGold).lerp(this.ringHot, warn);
    // Keep the pulse on the same downbeat as the countdown, including through slow motion.
    const beat = on && !calm && left <= COMBO.countdown ? Math.max(0, 1 - (Math.ceil(left) - left) * 4) : 0;
    const accent = Math.max(this.hitPulse, beat, Math.min(1, open * 3));
    u.uOpacity.value = (0.6 + 0.65 * accent) * this.ringShow;
  }

  /** Where ball i is drawn this frame, or null when it is not in play. */
  positionOf(i: number): THREE.Vector3 | null {
    const mesh = this.meshes[i];
    return mesh && mesh.visible ? mesh.position : null;
  }

  /** @param fxDt time for the combo's ring, which moves on while a hit-stop holds play still */
  update(world: World, alpha: number, simDt: number, particles: ParticleSystem, fxDt = simDt): void {
    const fire = world.hasEffect(PowerUpKind.Fire);
    const refrakt = world.refraktActive;
    // Refrakt wins the look when both are on: it is the rarer, louder effect.
    const material = refrakt ? this.matRefrakt : fire ? this.matFire : this.matChrome;
    if (refrakt) {
      this.refraktClock += simDt;
      this.refraktHue = (this.refraktClock * 0.45) % 1;
      this.spectrum.offset.y = 0;
      this.spectrum.offset.x = -this.refraktClock * 0.35; // the bands drift through the colours as it spins
      this.trailRefrakt.setHSL(this.refraktHue, 0.85, 0.62);
    }
    (this.trailMaterial.uniforms.uColor.value as THREE.Color).copy(
      refrakt ? this.trailRefrakt : fire ? this.trailFire : world.comboActive ? this.trailCombo : this.trailWhite,
    );
    this.emberAcc += simDt * 10;
    const embers = fire && !refrakt ? Math.floor(this.emberAcc) : 0;
    this.emberAcc -= Math.floor(this.emberAcc);
    this.glintAcc += simDt * 14;
    const goldGlints = world.comboActive && !refrakt && !fire;
    const glints = refrakt || goldGlints ? Math.floor(this.glintAcc) : 0;
    this.glintAcc -= Math.floor(this.glintAcc);

    this.updateRing(world, fxDt);
    const ringOn = this.ringShow > 0.001;

    this.hasFocus = false;
    let lowest = Infinity;
    const balls = world.balls.items;
    for (let i = 0; i < balls.length; i++) {
      const ball = balls[i];
      const mesh = this.meshes[i];
      const trail = this.trails[i];
      const ring = this.rings[i];
      const shown = ball.active && !ball.away && !this.stowed;
      mesh.visible = shown;
      ring.visible = shown && ringOn;
      if (!shown) {
        trail.mesh.visible = false;
        this.wasActive[i] = false;
        continue;
      }
      if (!this.wasActive[i]) trail.reset();
      this.wasActive[i] = true;
      const x = lerp(ball.px, ball.x, alpha);
      const y = lerp(ball.py, ball.y, alpha);
      mesh.position.set(x, y, 0);
      ring.position.set(x, y, 0);
      ring.scale.setScalar(this.ringScale);
      mesh.material = material;
      // The plain ball never spins (rotating the tessellated sphere made its highlights crawl); Refrakt's
      // spin is the point, and its glow swamps any crawl. Tumbles on a tilted axis, each ball out of step.
      if (refrakt) {
        mesh.rotation.set(0.5 + i * 0.7, this.refraktClock * 9 + i * 1.3, 0.35);
      } else if (mesh.rotation.y !== 0) {
        mesh.rotation.set(0, 0, 0);
      }
      if (y < lowest) {
        lowest = y;
        this.focusX = x;
        this.focusY = y;
        this.hasFocus = true;
      }
      if (ball.stuck) {
        trail.reset();
        trail.mesh.visible = false;
        continue;
      }
      if (simDt > 0) trail.push(x, y);
      trail.build(x, y, BALL.radius * 0.7);
      // Tiny sparks shed behind the ball: of every colour under Refrakt, gold in a combo.
      for (let n = 0; n < glints; n++) {
        if (goldGlints) this.glint.copy(this.trailCombo);
        else this.glint.setHSL((this.refraktHue + Math.random() * 0.5) % 1, 0.95, 0.6);
        particles.emit(
          x + (Math.random() - 0.5) * 0.25,
          y + (Math.random() - 0.5) * 0.25,
          -0.7,
          (Math.random() - 0.5) * 3,
          (Math.random() - 0.5) * 3,
          -0.4,
          this.glint.r * 1.6,
          this.glint.g * 1.6,
          this.glint.b * 1.6,
          0.07 + Math.random() * 0.05,
          0.3 + Math.random() * 0.2,
          2,
          0,
        );
      }
      // Fire-ball embers: few, dim and emitted behind the ball (they used to spawn inside it at z = 0 and
      // pop in and out at its silhouette).
      for (let n = 0; n < embers; n++) {
        particles.emit(
          x + (Math.random() - 0.5) * 0.2,
          y + (Math.random() - 0.5) * 0.2,
          -0.7,
          (Math.random() - 0.5) * 2,
          (Math.random() - 0.5) * 2,
          -0.5,
          1.2,
          0.4 + Math.random() * 0.2,
          0.08,
          0.35,
          0.35,
          1,
          -4,
        );
      }
    }
  }
}
