import * as THREE from 'three';
import { reducedMotion } from '../../engine/reducedMotion';
import type { ParticleSystem } from '../../engine/render/ParticleSystem';
import type { DebrisSystem } from '../bricks/DebrisSystem';
import { COMBO_COUNT_UP } from '../config';
import type { ImpactFlashPool, ShockwavePool } from '../entities/EntityViews';
import { LightRays } from '../entities/LightRays';

/** Rays at once: the start's wheel or the payout's, with room for one to still be fading as the other comes. */
const RAY_CAPACITY = 128;
/** Light round the screen edges while a combo runs, and how much more each event adds for a moment. */
const EDGE_STEADY = 0.14;
const EDGE_PULSE = 0.42;
const EDGE_GOLD = new THREE.Color(1, 0.42, 0.05);
/** ...warming to this over the countdown, and turning it when the combo is lost. */
const EDGE_HOT = new THREE.Color(1, 0.2, 0.05);
const EDGE_LOST = new THREE.Color(1, 0.05, 0.08);
/** Radius of the open middle of a wheel of beams. */
const HUB = 0.75;
/** Bricks in a combo for its payout to go off at full size. */
const FULL_PAYOUT = 12;

interface Pending {
  at: number;
  run: () => void;
}

/**
 * The combo's light show. It starts in a wheel of gold light and a chain of rings out of the brick that set it off;
 * gold glows round the screen's edges while it runs, beating with the countdown; paying out, gold is drawn in to the
 * total as it counts up and goes off behind it as it lands.
 */
export class ComboFx {
  /** Light to add round the screen edges (linear RGB) and a momentary colour split: the renderer reads both. */
  readonly edge = new THREE.Color(0, 0, 0);
  chroma = 0;

  private readonly rays: LightRays;
  private readonly pending: Pending[] = [];
  private readonly c = new THREE.Color();
  private readonly gold = new THREE.Color(0xffc93b);
  private readonly pale = new THREE.Color(1, 0.93, 0.72);
  private readonly tint = new THREE.Color().copy(EDGE_GOLD);
  private steady = 0;
  private pulse = 0;
  /** 0..1 through the countdown. */
  private heat = 0;
  private clock = 0;

  constructor(
    scene: THREE.Scene,
    private readonly shockwaves: ShockwavePool,
    private readonly flashes: ImpactFlashPool,
    private readonly particles: ParticleSystem,
    private readonly debris: DebrisSystem,
    private readonly impact: (trauma: number) => void,
  ) {
    this.rays = new LightRays(scene, RAY_CAPACITY);
  }

  /** The brick at (x, y) set a combo off. */
  start(x: number, y: number): void {
    this.heat = 0;
    this.tint.copy(EDGE_GOLD);
    this.wheel(x, y, 26, 13, 0.75);
    this.rings(x, y, 2, 2, 1.2); // few, so the one closing in on the ball stands out
    this.flashes.spawn(x, y, 5, 0.4, 0.7);
    this.particles.burst(x, y, this.gold, 70, 17, 0.4, 0.95, 1.6);
    this.particles.burst(x, y, this.pale, 24, 9, 0.3, 0.6, 1.4);
    this.debris.spawn(x, y, this.gold, 14, 9, 0.8, 0.4, 0, 0.6, 0.7);
    this.pulse = 1;
    this.chroma = 0.011;
    this.impact(0.34);
  }

  /** The running combo's clock has `left` whole seconds left, out of a countdown from `from`. */
  countdown(left: number, from: number): void {
    this.heat = 1 - (left - 1) / Math.max(1, from - 1);
    this.pulse = Math.max(this.pulse, 0.35 + 0.4 * this.heat);
  }

  /**
   * It paid for `bricks`: gold streams in to (x, y), where its total is counting up, and goes off there as the total
   * lands, and round each ball.
   */
  complete(x: number, y: number, bricks: number, balls: readonly { active: boolean; x: number; y: number }[]): void {
    this.heat = 0;
    this.tint.copy(EDGE_GOLD);
    for (const ball of balls) {
      if (!ball.active) continue;
      this.shockwaves.spawn(ball.x, ball.y, this.gold, 2.6, 0.5);
      this.particles.burst(ball.x, ball.y, this.gold, 16, 8, 0.35, 0.6, 1.2);
    }
    const size = 0.45 + 0.55 * Math.min(1, bricks / FULL_PAYOUT);
    const n = Math.round(150 * size);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 4 + Math.random() * 5;
      // With this drag, the speed that covers r in the count's time.
      const speed = (r * 2) / (1 - Math.exp(-2 * COMBO_COUNT_UP));
      this.particles.emit(
        x + Math.cos(a) * r,
        y + Math.sin(a) * r * 0.7,
        -0.6,
        -Math.cos(a) * speed,
        -Math.sin(a) * speed * 0.7,
        0,
        this.gold.r * 2.2,
        this.gold.g * 2.2,
        this.gold.b * 2.2,
        0.35 + Math.random() * 0.3,
        COMBO_COUNT_UP,
        2,
        0,
      );
    }
    this.pending.push({
      at: COMBO_COUNT_UP,
      run: () => {
        this.wheel(x, y, Math.round(44 * size), 9 + 9 * size, 1.05);
        this.rings(x, y, 3 + Math.round(2 * size), 3, 1.2 * size + 0.4);
        this.flashes.spawn(x, y, 5 + 5 * size, 0.7, 1.2);
        this.particles.burst(x, y, this.gold, Math.round(130 * size), 20, 0.45, 1.3, 1.7);
        this.particles.burst(x, y, this.pale, Math.round(40 * size), 11, 0.35, 0.9, 1.5);
        // Gold pieces thrown up, to rain back down over the play area.
        this.debris.spawn(x, y, this.gold, Math.round(34 * size), 14, 2.4, 0.5, 0, 1, 0.75);
        this.pulse = 1.1 * size;
        this.chroma = 0.013 * size;
        this.impact(0.2 + 0.25 * size);
      },
    });
  }

  /** Lost with the last ball: the gold at the edges turns red and goes out. */
  lose(): void {
    this.heat = 0;
    this.tint.copy(EDGE_LOST);
    this.pulse = 0.9;
  }

  /**
   * @param fxDt   time for the effects
   * @param realDt wall-clock time, for the light round the screen
   * @param active whether a combo is running
   */
  update(fxDt: number, realDt: number, active: boolean): void {
    this.clock += fxDt;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const e = this.pending[i];
      e.at -= fxDt;
      if (e.at > 0) continue;
      this.pending.splice(i, 1);
      e.run();
    }
    this.rays.update(fxDt);

    const calm = reducedMotion();
    this.steady += ((active ? 1 : 0) - this.steady) * Math.min(1, realDt * 4);
    if (this.steady < 0.003) this.steady = 0;
    this.pulse *= Math.exp(-realDt * 3);
    if (this.pulse < 0.003) this.pulse = 0;
    this.chroma = calm || this.chroma < 0.0002 ? 0 : this.chroma * Math.exp(-realDt * 7);
    if (active) this.tint.lerpColors(EDGE_GOLD, EDGE_HOT, this.heat * 0.7);
    const breathe = calm ? 1 : 0.88 + 0.12 * Math.sin(this.clock * 3);
    this.edge
      .copy(this.tint)
      .multiplyScalar(EDGE_STEADY * this.steady * breathe + EDGE_PULSE * (calm ? 0.25 : 1) * this.pulse);
  }

  /** Drops every effect in flight (a new level or a reset). */
  clear(): void {
    this.rays.clear();
    this.pending.length = 0;
    this.steady = this.pulse = this.heat = this.chroma = 0;
    this.edge.setRGB(0, 0, 0);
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

  /** `n` rings chasing each other out of (x, y), each `step` wider than the last. */
  private rings(x: number, y: number, n: number, radius: number, step: number): void {
    for (let i = 0; i < n; i++)
      this.pending.push({
        at: i * 0.055,
        run: () =>
          this.shockwaves.spawn(
            x,
            y,
            this.c.copy(i === 0 ? this.pale : this.gold).multiplyScalar(1.5),
            radius + i * step,
            0.6 + i * 0.05,
          ),
      });
  }
}
