import type * as THREE from 'three';
import type { FxKit } from '../../fx/FxKit';
import type { HazardVisual } from '../hazardVisuals';
import type { World } from '../../World';
import { WispView } from './WispView';

/** The will-o'-the-wisps as seen (their motes come from the view itself). */
export class WispVisual implements HazardVisual {
  private readonly view: WispView;

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
    private readonly fx: FxKit,
  ) {
    this.view = new WispView(scene);
  }

  /** Debug (the wisp panel): draws each wisp's field and the paddle's safe zone. */
  set showFields(on: boolean) {
    this.view.showFields = on;
  }

  update(alpha: number, simDt: number): void {
    this.view.update(this.world, alpha, simDt, this.fx.particles);
  }
}
