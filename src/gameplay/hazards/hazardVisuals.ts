import type * as THREE from 'three';
import type { LateWork } from '../../engine/lateWork';
import type { FxKit } from '../fx/FxKit';
import type { World } from '../World';
import { IcicleVisual } from './icicles/IcicleVisual';
import { KrakenVisual } from './kraken/KrakenVisual';
import { ScarabVisual } from './scarabs/ScarabVisual';
import { SnakeVisual } from './snakes/SnakeVisual';
import { WispVisual } from './wisps/WispVisual';
import { WormholeVisual } from './wormholes/WormholeVisual';

/**
 * What GameView needs from each kind of hazard's presentation: made once, it builds its models in the scene and
 * binds its own effects to the world's events (through the shared FxKit); each frame it mirrors the simulation.
 * A new kind of hazard is one more entry in HAZARD_VISUALS; GameView names none of them in play (only the wisps,
 * for the wisp debug panel's field overlay).
 */
export interface HazardVisual {
  /**
   * @param alpha interpolation between the last two simulation steps
   * @param simDt simulation time this frame (0 while paused), for effects that freeze with the game
   */
  update(alpha: number, simDt: number): void;
  /** Its slow preparation (painting its skins), if any. It finishes this itself once a world with the hazard loads. */
  readonly late?: LateWork;
}

/** Each kind of hazard's presentation, by the World field it shows. */
export const HAZARD_VISUALS = {
  snakes: SnakeVisual,
  icicles: IcicleVisual,
  scarabs: ScarabVisual,
  wisps: WispVisual,
  wormholes: WormholeVisual,
  kraken: KrakenVisual,
} as const satisfies Record<string, new (scene: THREE.Scene, world: World, fx: FxKit) => HazardVisual>;
