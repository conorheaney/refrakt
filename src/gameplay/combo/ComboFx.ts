import * as THREE from 'three';
import type { FrameTime } from '../../engine/core/Time';
import { reducedMotion } from '../../engine/reducedMotion';
import type { ParticleSystem } from '../../engine/render/ParticleSystem';
import { COMBO_PAYOUT, COMBO_START } from '../moments';
import type { ImpactFlashPool, ShockwavePool } from '../entities/EntityViews';
import { LightRays } from '../entities/LightRays';

/** Rays at once: the start's wheel or the payout's, with room for one to still be fading as the other comes. */
const RAY_CAPACITY = 128;
/** Radius of the open middle of a wheel of beams. */
const HUB = 0.75;
/** Bricks in a combo for its payout to go off at full size. */
const FULL_PAYOUT = 12;

const INWARD_RAYS = 18;

/**
 * The combo's light show: a small wheel of gold light out of the brick that set it off (the ring closing in on the
 * ball, BallsView, does the rest), and a slightly bigger one and a ring behind its payout as that lands.
 */
export class ComboFx {
  private readonly rays: LightRays;
  private payout: { x: number; y: number; size: number; age: number } | null = null;
  private readonly c = new THREE.Color();
  private readonly gold = new THREE.Color(0xffc93b);
  private readonly pale = new THREE.Color(1, 0.93, 0.72);
  private readonly mint = new THREE.Color(0x56ffcf);

  constructor(
    scene: THREE.Scene,
    private readonly shockwaves: ShockwavePool,
    private readonly flashes: ImpactFlashPool,
    private readonly particles: ParticleSystem,
    private readonly impact: (trauma: number) => void,
  ) {
    this.rays = new LightRays(scene, RAY_CAPACITY, INWARD_RAYS);
  }

  /** The brick at (x, y) set a combo off. */
  start(x: number, y: number): void {
    this.wheel(x, y, 12, 9, 0.75);
    // A horizontal glint as the targeting ring seats on the ball and play resumes.
    if (!reducedMotion()) {
      for (const angle of [0, Math.PI])
        this.rays.add(x, y, angle, 0, 9, 0.32, this.pale, 0.33, COMBO_START.hold - COMBO_START.raysLead);
    }
    this.flashes.spawn(x, y, 5, 0.4, 0.7);
    this.particles.burst(x, y, this.gold, 70, 17, 0.4, 0.95, 1.6);
    this.particles.burst(x, y, this.pale, 24, 9, 0.3, 0.6, 1.4);
    this.impact(0.18);
  }

  /** Gold star cuts grow with the run. Keep each break local, even in a chain explosion. */
  hit(x: number, y: number, bricks: number): void {
    const power = Math.min(1, bricks / FULL_PAYOUT);
    this.flashes.spawn(x, y, 1.4 + power, 0.2, 0.7);
    this.particles.burst(x, y, this.gold, 10, 6 + 3 * power, 0.3, 0.5, 0.9);
    if (reducedMotion()) return;
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2 + (bricks % 2 ? 0.3 : -0.3);
      this.rays.add(x, y, angle, 0, (i % 2 ? 1 : 2) * (1 + power), 0.22, this.pale, 0.24, 0);
    }
  }

  complete(x: number, y: number, bricks: number): void {
    const size = 0.45 + 0.55 * Math.min(1, bricks / FULL_PAYOUT);
    this.payout = { x, y, size, age: 0 };
  }

  /** Rays follow the scene. The payout follows the HUD clock even in slow motion. */
  update(time: Pick<FrameTime, 'fx' | 'present'>): void {
    const pay = this.payout;
    if (pay) pay.age += time.present;
    if (pay && pay.age >= COMBO_PAYOUT.countUp) {
      this.payout = null;
      const { x, y, size } = pay;
      this.wheel(x, y, 16, 11, 0.9);
      this.shockwaves.spawn(x, y, this.mint, 5 + 2 * size, 0.6);
      this.flashes.spawn(x, y, 5 + 3 * size, 0.5, 0.9);
      this.particles.burst(x, y, this.gold, Math.round(90 * size), 18, 0.4, 1.1, 1.6);
      this.particles.burst(x, y, this.mint, Math.round(30 * size), 10, 0.35, 0.8, 1.5);
      this.impact(0.12 + 0.1 * size);
    }
    this.rays.update(time.fx);
    // Wind the streaks into the number while it counts, before the outward burst on the final tick.
    if (!this.payout || reducedMotion()) return;
    const { x, y, age } = this.payout;
    const k = age / COMBO_PAYOUT.countUp;
    for (let i = 0; i < INWARD_RAYS; i++) {
      const a = (i * Math.PI * 2) / INWARD_RAYS + k * 0.45;
      const r = HUB + (1 - k * k) * (i % 2 ? 4 : 7);
      this.rays.draw(x + r * Math.cos(a), y + r * Math.sin(a), a, 2 + 3 * k, 0.23, i % 2 ? this.mint : this.gold, k);
    }
  }

  /** Drops every effect in flight (a new level or a reset). */
  clear(): void {
    this.rays.clear();
    this.payout = null;
  }

  /** A slowly turning wheel of `n` gold beams out of (x, y), long and short by turns. */
  private wheel(x: number, y: number, n: number, length: number, life: number): void {
    if (reducedMotion()) return;
    for (let i = 0; i < n; i++) {
      const long = i % 2 === 0;
      this.c.copy(long ? this.pale : this.gold).multiplyScalar(long ? 0.75 : 1.1);
      const angle = (i / n) * Math.PI * 2 + Math.random() * 0.06;
      // Rooted round a small open middle, so together they never blot out the ball.
      this.rays.add(
        x + Math.cos(angle) * HUB,
        y + Math.sin(angle) * HUB,
        angle,
        long ? 0.3 : -0.2,
        length * (long ? 0.75 + Math.random() * 0.35 : 0.4 + Math.random() * 0.25),
        0.3 + Math.random() * 0.4,
        this.c,
        life * (0.8 + Math.random() * 0.4),
        Math.random() * 0.05,
      );
    }
  }
}
