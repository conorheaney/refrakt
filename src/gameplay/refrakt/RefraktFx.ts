import * as THREE from 'three';
import { BALL } from '../config';
import type { ParticleSystem } from '../../engine/render/ParticleSystem';
import type { DebrisSystem } from '../bricks/DebrisSystem';
import type { ImpactFlashPool, ShockwavePool } from '../entities/EntityViews';
import { LightRays } from '../entities/LightRays';

/** Rays of dispersed light at once (activation fan + shatter fans), on top of the ball flares. */
const RAY_CAPACITY = 256;
/** Spinning light spokes round each Refrakt ball. */
const FLARES_PER_BALL = 6;

interface Pending {
  at: number;
  x: number;
  y: number;
  hue: number;
  radius: number;
  duration: number;
}

/**
 * Refrakt's light show: dispersed spectra fanning out of a broken prism and every brick the ball shatters,
 * a spinning star of coloured spokes and a halo round each Refrakt ball, rainbow ring cascades, and the
 * screen-edge spectrum and colour-split the renderer draws (read from `screenGlow` / `chroma` / `hue`).
 */
export class RefraktFx {
  /** Strength of the rainbow round the screen edges (0..1); the renderer reads it every frame. */
  screenGlow = 0;
  /** Momentary colour split of the whole frame, in screen-UV units. */
  chroma = 0;
  /** Current hue of the Refrakt light (0..1), shared with the ball, its trail and light. */
  hue = 0;

  private readonly rays: LightRays;
  private readonly halos: THREE.Sprite[] = [];
  private readonly pending: Pending[] = [];
  private readonly c = new THREE.Color();
  private clock = 0;
  /** 0..1: how far the ball aura has come up (eases in on activation and out after). */
  private aura = 0;
  /** Extra screen glow from recent events, decaying back to the steady level. */
  private pulse = 0;

  constructor(
    scene: THREE.Scene,
    glow: THREE.Texture,
    private readonly shockwaves: ShockwavePool,
    private readonly flashes: ImpactFlashPool,
    private readonly particles: ParticleSystem,
    private readonly debris: DebrisSystem,
  ) {
    this.rays = new LightRays(scene, RAY_CAPACITY, BALL.capacity * FLARES_PER_BALL);

    for (let i = 0; i < BALL.capacity; i++) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glow,
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      sprite.visible = false;
      sprite.renderOrder = 9;
      this.halos.push(sprite);
      scene.add(sprite);
    }
  }

  /** A prism broke: the light explodes into a full spectrum. Everything here is over within REFRAKT.freeze. */
  start(x: number, y: number): void {
    // A wheel of dispersed light, the hues running once round it.
    const n = 44;
    for (let i = 0; i < n; i++) {
      const long = i % 2 === 0;
      this.rays.add(
        x,
        y,
        (i / n) * Math.PI * 2 + Math.random() * 0.04,
        0.35,
        (long ? 9 : 5) + Math.random() * 5,
        0.35 + Math.random() * 0.35,
        this.c.setHSL(i / n, 1, 0.6).multiplyScalar(2.4),
        1 + Math.random() * 0.3,
        Math.random() * 0.06,
      );
    }
    // A cascade of rings, red outermost to violet, chasing each other out.
    for (let i = 0; i < 7; i++) this.later(i * 0.05, x, y, i / 7, 3 + i * 1.3, 0.7 + i * 0.04);
    this.flashes.spawn(x, y, 7, 0.7, 1.1);
    for (let i = 0; i < 12; i++) {
      this.particles.burst(x, y, this.c.setHSL(i / 12, 1, 0.6), 9, 16, 0.4, 0.9, 1.6);
      this.debris.spawn(x, y, this.c.setHSL(i / 12, 0.9, 0.62), 2, 9, 0.6, 0.35, 0, 0.2, 0.7);
    }
    this.pulse = 1;
    this.chroma = 0.014;
  }

  /** A Refrakt ball shattered a brick: a small prism fan of light out of it, rings and rainbow glass. */
  shatter(x: number, y: number, dirX: number, dirY: number): void {
    const base = dirX === 0 && dirY === 0 ? Math.random() * Math.PI * 2 : Math.atan2(dirY, dirX);
    const fan = 7;
    for (let i = 0; i < fan; i++) {
      const k = i / (fan - 1);
      const a = base + (k - 0.5) * 1.1 + (Math.random() - 0.5) * 0.08;
      this.rays.add(
        x,
        y,
        a,
        0,
        2.8 + Math.random() * 2.2,
        0.28 + Math.random() * 0.12,
        this.c.setHSL(k * 0.82, 1, 0.6).multiplyScalar(2),
        0.42 + Math.random() * 0.15,
        0,
      );
    }
    // The fan points along the ball's travel; a faint back-spray keeps it from reading as a cone.
    for (let i = 0; i < 4; i++) {
      this.rays.add(
        x,
        y,
        base + Math.PI + (Math.random() - 0.5) * 2,
        0,
        1.2 + Math.random(),
        0.2,
        this.c.setHSL(Math.random(), 1, 0.6).multiplyScalar(1.4),
        0.3,
        0,
      );
    }
    this.later(0, x, y, this.hue, 2.2, 0.38);
    this.later(0.05, x, y, (this.hue + 0.5) % 1, 3, 0.45);
    this.flashes.spawn(x, y, 2.6, 0.3, 0.6);
    for (let i = 0; i < 6; i++) {
      this.particles.burst(x, y, this.c.setHSL(i / 6, 1, 0.6), 3, 10, 0.3, 0.5, 1.4);
      this.debris.spawn(x, y, this.c.setHSL(i / 6, 0.9, 0.62), 1, 6, 0.5, 0.3, dirX, dirY, 0.6);
    }
    this.pulse = Math.min(1, this.pulse + 0.22);
    this.chroma = Math.max(this.chroma, 0.004);
  }

  /** Refrakt ran out: each ball lets its light go in a last soft spectrum. */
  end(balls: readonly { active: boolean; x: number; y: number }[]): void {
    for (const ball of balls) {
      if (!ball.active) continue;
      for (let i = 0; i < 12; i++) {
        this.rays.add(
          ball.x,
          ball.y,
          (i / 12) * Math.PI * 2,
          -0.6,
          2.5 + Math.random() * 1.5,
          0.2,
          this.c.setHSL(i / 12, 1, 0.6).multiplyScalar(1.5),
          0.7,
          0,
        );
      }
      this.later(0, ball.x, ball.y, this.hue, 2.4, 0.6);
    }
  }

  /**
   * @param active whether Refrakt is on
   * @param ballPos interpolated position of ball i, or null when that ball is not in play
   */
  update(
    simDt: number,
    realDt: number,
    active: boolean,
    hue: number,
    ballPos: (i: number) => THREE.Vector3 | null,
  ): void {
    this.clock += simDt;
    this.hue = hue;
    this.aura += ((active ? 1 : 0) - this.aura) * Math.min(1, realDt * (active ? 5 : 3));
    if (this.aura < 0.003) this.aura = 0;
    this.pulse *= Math.exp(-realDt * 2.2);
    this.chroma *= Math.exp(-realDt * 6);
    if (this.chroma < 0.0002) this.chroma = 0;
    this.screenGlow = Math.min(1, this.aura * 0.32 + this.pulse * 0.9);

    for (let i = this.pending.length - 1; i >= 0; i--) {
      const e = this.pending[i];
      e.at -= simDt;
      if (e.at > 0) continue;
      this.shockwaves.spawn(e.x, e.y, this.c.setHSL(e.hue, 1, 0.6).multiplyScalar(1.6), e.radius, e.duration);
      this.pending.splice(i, 1);
    }

    this.rays.update(simDt);

    // Each Refrakt ball: a halo in its current colour and a slowly spinning star of spectral spokes.
    for (let b = 0; b < this.halos.length; b++) {
      const pos = this.aura > 0 ? ballPos(b) : null;
      const halo = this.halos[b];
      halo.visible = pos !== null;
      if (!pos) continue;
      const beat = 0.5 + 0.5 * Math.sin(this.clock * 9 + b);
      halo.position.set(pos.x, pos.y, pos.z - 0.05);
      halo.scale.setScalar((1.6 + 0.5 * beat) * this.aura);
      halo.material.color.setHSL(hue, 1, 0.6).multiplyScalar(1.3 * this.aura);
      for (let f = 0; f < FLARES_PER_BALL; f++) {
        const a = this.clock * 2.4 + (f / FLARES_PER_BALL) * Math.PI * 2 + b * 0.7;
        const len = (1.3 + 0.7 * Math.sin(this.clock * 6 + f * 1.7)) * this.aura;
        this.c.setHSL((hue + f / FLARES_PER_BALL) % 1, 1, 0.6).multiplyScalar(1.7);
        this.rays.draw(pos.x, pos.y, a, len, 0.2, this.c, this.aura, pos.z + 0.02);
      }
    }
  }

  /** Drops every effect in flight (a new level or a reset). */
  clear(): void {
    this.rays.clear();
    this.pending.length = 0;
    this.pulse = 0;
    this.chroma = 0;
    this.aura = 0;
    this.screenGlow = 0;
    for (const halo of this.halos) halo.visible = false;
  }

  private later(delay: number, x: number, y: number, hue: number, radius: number, duration: number): void {
    this.pending.push({ at: delay, x, y, hue, radius, duration });
  }
}
