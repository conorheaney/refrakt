import * as THREE from 'three';
import type { ParticleSystem } from '../../engine/render/ParticleSystem';
import { COMBO_COUNT_UP } from '../config';
import type { ImpactFlashPool, ShockwavePool } from '../entities/EntityViews';
import { LightRays } from '../entities/LightRays';

/** Rays at once: the start's wheel or the payout's, with room for one to still be fading as the other comes. */
const RAY_CAPACITY = 128;
/** Radius of the open middle of a wheel of beams. */
const HUB = 0.75;
/** Bricks in a combo for its payout to go off at full size. */
const FULL_PAYOUT = 12;

interface Pending {
  at: number;
  run: () => void;
}

/**
 * The combo's light show: a small wheel of gold light out of the brick that set it off (the ring closing in on the
 * ball, BallsView, does the rest), and a slightly bigger one and a ring behind its payout as that lands.
 */
export class ComboFx {
  private readonly rays: LightRays;
  private readonly pending: Pending[] = [];
  private readonly c = new THREE.Color();
  private readonly gold = new THREE.Color(0xffc93b);
  private readonly pale = new THREE.Color(1, 0.93, 0.72);

  constructor(
    scene: THREE.Scene,
    private readonly shockwaves: ShockwavePool,
    private readonly flashes: ImpactFlashPool,
    private readonly particles: ParticleSystem,
    private readonly impact: (trauma: number) => void,
  ) {
    this.rays = new LightRays(scene, RAY_CAPACITY);
  }

  /** The brick at (x, y) set a combo off. */
  start(x: number, y: number): void {
    this.wheel(x, y, 12, 9, 0.75);
    this.flashes.spawn(x, y, 5, 0.4, 0.7);
    this.particles.burst(x, y, this.gold, 70, 17, 0.4, 0.95, 1.6);
    this.particles.burst(x, y, this.pale, 24, 9, 0.3, 0.6, 1.4);
    this.impact(0.18);
  }

  /** It paid for `bricks`: as its total lands at (x, y) (COMBO_COUNT_UP), gold goes off behind it in a ring. */
  complete(x: number, y: number, bricks: number): void {
    const size = 0.45 + 0.55 * Math.min(1, bricks / FULL_PAYOUT);
    this.pending.push({
      at: COMBO_COUNT_UP,
      run: () => {
        this.wheel(x, y, 16, 11, 0.9);
        this.shockwaves.spawn(x, y, this.c.copy(this.gold).multiplyScalar(1.4), 5 + 2 * size, 0.6);
        this.flashes.spawn(x, y, 5 + 3 * size, 0.5, 0.9);
        this.particles.burst(x, y, this.gold, Math.round(90 * size), 18, 0.4, 1.1, 1.6);
        this.particles.burst(x, y, this.pale, Math.round(30 * size), 10, 0.35, 0.8, 1.5);
        this.impact(0.12 + 0.1 * size);
      },
    });
  }

  /** Runs the effects on by `fxDt`, their own time. */
  update(fxDt: number): void {
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const e = this.pending[i];
      e.at -= fxDt;
      if (e.at > 0) continue;
      this.pending.splice(i, 1);
      e.run();
    }
    this.rays.update(fxDt);
  }

  /** Drops every effect in flight (a new level or a reset). */
  clear(): void {
    this.rays.clear();
    this.pending.length = 0;
  }

  /** A slowly turning wheel of `n` gold beams out of (x, y), long and short by turns. */
  private wheel(x: number, y: number, n: number, length: number, life: number): void {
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
