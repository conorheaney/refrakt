import * as THREE from 'three';
import type { FxKit } from '../../fx/FxKit';
import type { HazardVisual } from '../hazardVisuals';
import type { World } from '../../World';
import { IcicleView } from './IcicleView';

/**
 * The icicles as seen: their models, a spray of ice when one breaks or smashes on the paddle, a burst of frost
 * when the ball knocks one off the ceiling, and, every frame, snow sifting above a cracking icicle and frost
 * trailing a falling one.
 */
export class IcicleVisual implements HazardVisual {
  private readonly view: IcicleView;
  private readonly iceBlue = new THREE.Color(0.75, 0.9, 1);

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
    private readonly fx: FxKit,
  ) {
    this.view = new IcicleView(scene);
    // Icicles: a spray of ice shards when one breaks, and a bigger one when one smashes on the paddle.
    world.events.on('icicleShatter', ({ x, y, byBall }) => {
      fx.particles.burst(x, y, this.iceBlue, byBall ? 18 : 14, byBall ? 7 : 5, 0.32, 0.55, 1);
      if (byBall) fx.flashes.spawn(x, y, 1.2, 0.25, 0.4);
    });
    // Knocked off the ceiling: a cold flash where it snaps from the stone, chunks of ice and glinting
    // splinters thrown out sideways, and a cloud of frost and snow shaken loose from the lintel.
    world.events.on('icicleKnocked', ({ x, y }) => {
      const root = y - 0.12;
      fx.flashes.spawn(x, root, 1.7, 0.3, 1.6);
      fx.debris.spawn(x, root, this.iceBlue, {
        count: 6,
        speed: 4.5,
        halfW: 0.25,
        halfH: 0.08,
        pushY: -0.4,
        size: 0.35,
      });
      fx.particles.sparks(x, root, -1, -0.15, this.iceBlue, 5, 6);
      fx.particles.sparks(x, root, 1, -0.15, this.iceBlue, 5, 6);
      for (let n = 0; n < 14; n++) {
        // Bright glints that hang in the air a moment.
        fx.particles.emit(
          x + (Math.random() - 0.5) * 0.5,
          root + (Math.random() - 0.5) * 0.2,
          0.7,
          (Math.random() - 0.5) * 3,
          Math.random() * 1.5 - 0.5,
          0,
          0.9,
          1,
          1.1,
          0.06 + Math.random() * 0.06,
          0.4 + Math.random() * 0.4,
          2.5,
          3,
        );
      }
      for (let n = 0; n < 30; n++) {
        // Powder snow spilling from the lintel and drifting down.
        const spread = (Math.random() - 0.5) * 1.4;
        fx.particles.emit(
          x + spread,
          y + Math.random() * 0.1,
          0.55,
          spread * 1.2,
          -0.2 - Math.random() * 1.4,
          0,
          0.55,
          0.6,
          0.66,
          0.1 + Math.random() * 0.14,
          0.7 + Math.random() * 0.6,
          1.2,
          1.5,
        );
      }
      fx.impact(0.04);
    });
    world.events.on('paddleStruck', ({ x, y }) => {
      fx.particles.burst(x, y, this.iceBlue, 22, 7, 0.34, 0.55, 1.1);
      fx.flashes.spawn(x, y, 1.4, 0.25, 0.4);
      fx.impact(0.1);
    });
  }

  update(alpha: number, simDt: number): void {
    this.view.update(this.world, alpha);
    this.dust(simDt);
  }

  /**
   * Icicle effects that run every frame (simulation time, so they freeze with everything else): powdery snow
   * sifting from the ceiling above a cracking icicle (its warning), and a faint trail of frost glinting off
   * one as it falls.
   */
  private dust(dt: number): void {
    if (dt <= 0) return;
    const world = this.world;
    const p = this.fx.particles;
    for (const c of world.icicles.items) {
      if (c.state === 'falling') {
        const count = Math.floor(22 * dt + Math.random());
        const mid = c.def.y - c.drop - c.def.length * 0.5;
        for (let n = 0; n < count; n++) {
          p.emit(
            c.def.x + (Math.random() - 0.5) * 0.35,
            mid + (Math.random() - 0.5) * c.def.length,
            0.6,
            (Math.random() - 0.5) * 0.3,
            0.4 + Math.random() * 0.4,
            0,
            0.6,
            0.72,
            0.82,
            0.05 + Math.random() * 0.05,
            0.3 + Math.random() * 0.25,
            2,
            0,
          );
        }
        continue;
      }
      if (c.state !== 'warn') continue;
      const count = Math.floor(28 * dt + Math.random());
      for (let n = 0; n < count; n++) {
        p.emit(
          c.def.x + (Math.random() - 0.5) * 0.5,
          c.def.y - 0.1,
          0.6,
          (Math.random() - 0.5) * 0.4,
          -0.5 - Math.random(),
          0,
          0.5,
          0.56,
          0.62,
          0.1 + Math.random() * 0.08,
          0.6 + Math.random() * 0.4,
          0.5,
          2,
        );
      }
    }
  }
}
