import * as THREE from 'three';
import type { FxKit } from '../../fx/FxKit';
import type { HazardVisual } from '../hazardVisuals';
import type { World } from '../../World';
import { SnakesView } from './SnakeView';

/** The wall snakes as seen: their models, and a spray of venom where one bites the paddle. */
export class SnakeVisual implements HazardVisual {
  private readonly view: SnakesView;
  private readonly venomGreen = new THREE.Color(0x6dff3a);

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
    fx: FxKit,
  ) {
    this.view = new SnakesView(scene);
    world.events.on('paddleBitten', ({ x, y }) => {
      fx.particles.burst(x, y, this.venomGreen, 14, 6, 0.35, 0.5, 1);
      fx.flashes.spawn(x, y, 1.6, 0.35, 0.5);
      fx.impact(0.1);
    });
  }

  update(alpha: number): void {
    this.view.update(this.world, alpha);
  }
}
