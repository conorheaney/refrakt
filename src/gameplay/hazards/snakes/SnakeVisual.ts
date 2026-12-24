import * as THREE from 'three';
import type { LateWork } from '../../../engine/lateWork';
import type { FxKit } from '../../fx/FxKit';
import type { HazardVisual } from '../hazardVisuals';
import type { World } from '../../World';
import { SnakesView } from './SnakeView';

/** The wall snakes as seen: their models, and a spray of venom where one bites the paddle. */
export class SnakeVisual implements HazardVisual {
  private readonly view: SnakesView;
  private readonly venom = new THREE.Color();

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
    fx: FxKit,
  ) {
    this.view = new SnakesView(scene);
    world.events.on('paddleBitten', ({ x, y }) => {
      this.venom.set(world.snakes.settings.venomColor);
      fx.particles.burst(x, y, this.venom, 14, 6, 0.35, 0.5, 1);
      fx.flashes.spawn(x, y, 1.6, 0.35, 0.5);
      fx.impact(0.1);
    });
  }

  get late(): LateWork {
    return this.view.late;
  }

  update(alpha: number): void {
    this.view.update(this.world, alpha);
  }
}
