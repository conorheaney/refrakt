import * as THREE from 'three';
import { reducedMotion } from '../../engine/reducedMotion';
import type { ParticleSystem } from '../../engine/render/ParticleSystem';
import type { ImpactFlashPool, ShockwavePool } from '../entities/EntityViews';
import { LightRays } from '../entities/LightRays';

/** Rays at once: a loss's eruption and a respawn's wheel, with room to spare. */
const RAY_CAPACITY = 48;
/** The screen's dimming as a life goes: seconds held at full, then seconds to clear. */
const DIM_HOLD = 0.25;
const DIM_CLEAR = 0.9;

/**
 * Losing a life, and the ball that comes back. Where the last ball went out, a red-hot eruption of light up the
 * field, sparks and a ring, as the screen dims and drains of colour (the renderer reads `dim`); a moment later the
 * new ball appears on the paddle in a flash of white light.
 */
export class LossFx {
  /** How far the screen is dimmed and drained of colour (0..1): the renderer reads it every frame. */
  dim = 0;

  private readonly rays: LightRays;
  private readonly c = new THREE.Color();
  private readonly hot = new THREE.Color(1, 0.22, 0.16);
  private readonly white = new THREE.Color(1, 0.93, 0.88);
  private readonly cool = new THREE.Color(0.75, 0.9, 1);
  private dimAge = Infinity;

  constructor(
    scene: THREE.Scene,
    private readonly shockwaves: ShockwavePool,
    private readonly flashes: ImpactFlashPool,
    private readonly particles: ParticleSystem,
    private readonly impact: (trauma: number) => void,
  ) {
    this.rays = new LightRays(scene, RAY_CAPACITY);
  }

  /** The last ball went out at (x, y), on the floor of the field: a life is lost. */
  lost(x: number, y: number): void {
    // A fan of red and white light up out of where it went, tallest straight up.
    const n = 13;
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1);
      const angle = Math.PI * (0.22 + 0.56 * k) + (Math.random() - 0.5) * 0.05;
      const middle = 1 - Math.abs(k - 0.5) * 2;
      const bright = i % 2 === 0;
      this.c.copy(bright ? this.white : this.hot).multiplyScalar(bright ? 0.8 : 1.2);
      this.rays.add(
        x,
        y,
        angle,
        0,
        (4 + 7 * middle) * (0.8 + Math.random() * 0.4),
        bright ? 0.25 : 0.45,
        this.c,
        0.55 + Math.random() * 0.25,
        Math.random() * 0.04,
      );
    }
    this.flashes.spawn(x, y, 7, 0.45, 2.6);
    this.shockwaves.spawn(x, y, this.hot, 4.5, 0.7);
    this.particles.sparks(x, y, 0, 1, this.hot, 46, 16);
    this.particles.sparks(x, y, 0, 1, this.white, 18, 11);
    this.impact(0.42);
    this.dimAge = 0;
  }

  /** The new ball appeared at (x, y), on the paddle. */
  respawned(x: number, y: number): void {
    for (let i = 0; i < 8; i++) {
      this.c.copy(i % 2 === 0 ? this.white : this.cool);
      this.rays.add(x, y, (i / 8) * Math.PI * 2 + Math.PI / 8, 0.4, 1.6, 0.2, this.c, 0.4, 0);
    }
    this.flashes.spawn(x, y, 3, 0.35, 2);
    this.shockwaves.spawn(x, y, this.cool, 2.2, 0.45);
    this.particles.burst(x, y, this.cool, 22, 6, 0.3, 0.5, 1.2);
  }

  /**
   * @param fxDt   time for the effects
   * @param realDt wall-clock time, for the screen's dimming
   */
  update(fxDt: number, realDt: number): void {
    this.rays.update(fxDt);
    this.dimAge += realDt;
    const out = Math.max(0, Math.min(1, (this.dimAge - DIM_HOLD) / DIM_CLEAR));
    this.dim = (reducedMotion() ? 0.5 : 1) * (1 - out * out * (3 - 2 * out));
  }

  /** Drops every effect in flight (a new level or a reset). */
  clear(): void {
    this.rays.clear();
    this.dimAge = Infinity;
    this.dim = 0;
  }
}
