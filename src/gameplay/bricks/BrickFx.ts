import * as THREE from 'three';
import { clamp } from '../../engine/core/math';
import type { FxKit } from '../fx/FxKit';
import { BrickKind, type Brick } from '../types';
import type { World } from '../World';
import type { BrickView } from './BrickView';

/**
 * Bricks' effects: sparks and a soft glow on a hit (shards off ceramic and armoured ones), a shattering burst of shards in the
 * brick's own colour when one breaks, a puff when one appears, and a ring and kick for an explosion. Deliberately
 * calm: few particles, low gain, soft glows and no full-screen effects.
 */
export class BrickFx {
  private readonly tmp = new THREE.Color();
  private readonly white = new THREE.Color(1, 1, 1);
  private readonly warmWhite = new THREE.Color(1, 0.82, 0.6);
  private readonly spark = new THREE.Color(1, 0.62, 0.25);
  private readonly exposedMetal = new THREE.Color(0x9bcaff);
  private readonly orange = new THREE.Color(0xff7a1a);

  constructor(
    private readonly world: World,
    bricks: BrickView,
    fx: FxKit,
  ) {
    const tmp = this.tmp;
    const hitPoint = new THREE.Vector2();
    world.events.on('brickHit', ({ brick, x, y, nx, ny }) => {
      if (brick.kind === BrickKind.Steel) {
        fx.particles.sparks(x, y, nx, ny, this.white, 4, 8);
        fx.flashes.spawn(x, y, 1.2, 0.3, 0.3);
      } else if (brick.kind === BrickKind.Armoured) {
        // Echo the fresh silver edge with a few bright flakes at the point of contact.
        fx.particles.sparks(x, y, nx, ny, this.exposedMetal, 4, 7);
        fx.flashes.spawn(x, y, 1.4, 0.3, 0.35);
        fx.debris.spawn(x, y, this.exposedMetal, 4, 5, 0.25, 0.15, nx, ny, 0.7);
      } else {
        fx.particles.sparks(x, y, nx, ny, this.spark, 4, 7);
        fx.flashes.spawn(x, y, 1.4, 0.3, 0.35);
        if (brick.kind === BrickKind.Ceramic) {
          fx.debris.spawn(x, y, bricks.colorOf(brick, tmp), 2, 4, 0.3, 0.2, nx, ny, 0.5);
        }
      }
    });

    world.events.on('brickDestroyed', ({ brick, cause }) => {
      bricks.colorOf(brick, tmp);
      const chained = cause === 'explosion';
      const at = cause === 'ball' ? this.impactPoint(brick, hitPoint) : hitPoint.set(brick.x, brick.y);
      let pushX = 0;
      let pushY = 0;
      for (const ball of world.balls.items) {
        if (
          ball.active &&
          Math.abs(ball.x - brick.x) < world.grid.cellW * 1.5 &&
          Math.abs(ball.y - brick.y) < world.grid.cellH * 2
        ) {
          pushX = -ball.dx;
          pushY = -ball.dy;
          break;
        }
      }
      fx.debris.spawn(
        brick.x,
        brick.y,
        tmp,
        chained ? 3 : 6,
        chained ? 5 : 4.5,
        world.grid.halfW * 0.8,
        world.grid.halfH * 0.7,
        pushX,
        pushY,
        1.1,
      );
      fx.particles.burst(brick.x, brick.y, tmp, chained ? 4 : 6, 5, 0.3, 0.45, 0.8);
      if (!chained) {
        fx.flashes.spawn(at.x, at.y, 2, 0.4, 0.4);
        fx.particles.sparks(at.x, at.y, pushX || 0, pushY || 1, this.warmWhite, 6, 9);
      }
    });

    world.events.on('brickSpawned', ({ brick }) => {
      fx.particles.burst(brick.x, brick.y, bricks.colorOf(brick, tmp), 6, 4, 0.3, 0.45, 0.8);
    });

    world.events.on('explosion', ({ x, y }) => {
      fx.shockwaves.spawn(x, y, this.orange, 2.8, 0.6);
      fx.flashes.spawn(x, y, 3.2, 0.5, 0.5);
      fx.particles.burst(x, y, this.orange, 16, 10, 0.45, 0.6, 1);
      fx.impact(0.12);
    });
  }

  /** Where the ball met the brick: the closest point on the brick to the nearest ball (or the centre). */
  private impactPoint(brick: Brick, out: THREE.Vector2): THREE.Vector2 {
    let best = Infinity;
    out.set(brick.x, brick.y);
    for (const ball of this.world.balls.items) {
      if (!ball.active) continue;
      const d = Math.hypot(ball.x - brick.x, ball.y - brick.y);
      if (d < best && d < this.world.grid.cellW * 1.5) {
        best = d;
        out.set(
          clamp(ball.x, brick.x - this.world.grid.halfW, brick.x + this.world.grid.halfW),
          clamp(ball.y, brick.y - this.world.grid.halfH, brick.y + this.world.grid.halfH),
        );
      }
    }
    return out;
  }
}
