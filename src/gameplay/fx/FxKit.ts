import type { ParticleSystem } from '../../engine/render/ParticleSystem';
import type { DebrisSystem } from '../bricks/DebrisSystem';
import type { ImpactFlashPool, ShockwavePool } from '../entities/EntityViews';
import type { LightRays } from '../entities/LightRays';

/**
 * The shared effect pools every element's effects draw from (GameView owns them): sparks and bursts, coloured
 * dust blended over the scene, flying shards, soft impact glows, expanding rings, and a camera kick scaled by the
 * view's intensity; and beams of light, a pool of them made for an effect that shoots them.
 */
export interface FxKit {
  readonly particles: ParticleSystem;
  readonly dustPuffs: ParticleSystem;
  readonly debris: DebrisSystem;
  readonly flashes: ImpactFlashPool;
  readonly shockwaves: ShockwavePool;
  /** A small camera kick for a significant moment (0-1). */
  impact(trauma: number): void;
  /** A pool of light rays in the scene: `capacity` in flight, and `extra` beams drawn on top each frame. */
  rays(capacity: number, extra?: number): LightRays;
}
