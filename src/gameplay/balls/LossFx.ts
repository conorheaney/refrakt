import * as THREE from 'three';
import type { FrameTime } from '../../engine/core/Time';
import { reducedMotion } from '../../engine/reducedMotion';
import type { ParticleSystem } from '../../engine/render/ParticleSystem';
import { BALL, lossTime, PADDLE } from '../config';
import { LIFE_LOST } from '../moments';
import type { World } from '../World';
import type { ImpactFlashPool, ShockwavePool } from '../entities/EntityViews';
import { LightRays } from '../entities/LightRays';
import { smooth01 } from '../../engine/core/math';

const { dimIn: DIM_IN, relight: RELIGHT, formBall: FORM_BALL } = LIFE_LOST;

/**
 * How dark a lost life leaves the screen (0..1), `age` seconds after the loss (present time) with `remaining` seconds
 * until the new ball serves: down over DIM_IN, held, and back up over the last RELIGHT before the serve, smoothly at
 * both ends. Reduced motion (`calm`) dims only halfway.
 */
export function lossDim(age: number, remaining: number, calm = false): number {
  return (calm ? 0.52 : 1) * smooth01(Math.min(age / DIM_IN, remaining / RELIGHT));
}

/**
 * The last ball takes the light with it. A silver edge lingers while the wall goes dark,
 * then the light returns as the new ball forms above the paddle.
 */
export class LossFx {
  /** How far the screen is dimmed and drained of colour (0..1): the renderer reads it every frame. */
  dim = 0;

  private readonly rays: LightRays;
  private readonly hot = new THREE.Color(0xff8066);
  private readonly white = new THREE.Color(1, 0.93, 0.88);
  private readonly cool = new THREE.Color(0.75, 0.9, 1);
  private readonly ice = new THREE.Color(0x55ccff);
  private dimAge = Infinity;

  constructor(
    scene: THREE.Scene,
    private readonly shockwaves: ShockwavePool,
    private readonly flashes: ImpactFlashPool,
    private readonly particles: ParticleSystem,
    private readonly impact: (trauma: number) => void,
  ) {
    this.rays = new LightRays(scene, 8, 6);
  }

  /** Multiball continues. Leave a small, cool ripple where the spare went out. */
  spare(x: number, y: number): void {
    this.shockwaves.spawn(x, y, this.ice, 1.35, 0.32);
    this.particles.sparks(x, y, 0, 1, this.cool, 9, 5);
  }

  /** The last ball went out at (x, y), on the floor of the field: a life is lost. */
  lost(x: number, y: number): void {
    // One brief impact in the same coral as a life going dark on the HUD.
    this.flashes.spawn(x, y, 3.8, lossTime(0.16), 1.3);
    this.shockwaves.spawn(x, y, this.hot, 3.2, lossTime(0.42));
    this.particles.sparks(x, y, 0, 1, this.hot, 22, 10);
    this.particles.sparks(x, y, 0, 1, this.white, 8, 7);
    if (!reducedMotion()) this.impact(0.26);
    this.dimAge = 0;
  }

  /** The new ball appeared at (x, y), on the paddle. */
  respawned(x: number, y: number): void {
    if (!reducedMotion()) {
      for (let i = 0; i < 8; i++) {
        const axial = i % 2 === 0;
        this.rays.add(x, y, (i / 8) * Math.PI * 2, 0.4, axial ? 3 : 1.6, 0.2, axial ? this.ice : this.white, 0.4, 0);
      }
    }
    this.flashes.spawn(x, y, 3, 0.35, 2);
    this.shockwaves.spawn(x, y, this.cool, 2.2, 0.45);
    this.particles.burst(x, y, this.cool, 22, 6, 0.3, 0.5, 1.2);
  }

  /** The rays on the effects' clock; the screen's dimming at its own pace, on present time, through slow motion. */
  update(time: FrameTime, world: World): void {
    this.rays.update(time.fx);
    // Follow the moving paddle as a new ball forms. The respawn clock slows with play.
    const { paddle, respawnRemaining } = world;
    if (!world.demo && respawnRemaining > 0 && respawnRemaining < FORM_BALL && !reducedMotion()) {
      const k = 1 - respawnRemaining / FORM_BALL;
      const r = BALL.radius + 3.2 * (1 - k) ** 2;
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 + k * 0.6;
        const x = paddle.x + r * Math.cos(a);
        const y = paddle.y + PADDLE.halfH + BALL.radius + r * Math.sin(a);
        this.rays.draw(x, y, a, 1.5, 0.24, this.ice, k);
      }
    }
    if (this.dimAge === Infinity) return;
    this.dimAge += time.present;
    // Follow the serve clock back to full brightness, even if a hit-stop extended the loss.
    const remaining = world.phase === 'over' ? LIFE_LOST.gameOverRelight - this.dimAge : respawnRemaining;
    this.dim = lossDim(this.dimAge, remaining, reducedMotion());
    if (remaining <= 0) this.dimAge = Infinity;
  }

  /** Drops every effect in flight (a new level or a reset). */
  clear(): void {
    this.rays.clear();
    this.dimAge = Infinity;
    this.dim = 0;
  }
}
