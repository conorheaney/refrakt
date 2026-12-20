import * as THREE from 'three';
import { clamp, lerp } from '../../engine/core/math';
import type { LightRays } from '../entities/LightRays';
import type { FxKit } from '../fx/FxKit';
import { BrickKind, type Brick } from '../types';
import type { World } from '../World';
import type { BrickView } from './BrickView';

/**
 * Bricks' effects: sparks and a soft glow on a hit (shards off ceramic and armoured ones), a shattering burst of shards in the
 * brick's own colour when one breaks, a puff when one appears, and a short blast for an explosion. Deliberately
 * calm: few particles, low gain, soft glows and no full-screen effects.
 */
export class BrickFx {
  private readonly tmp = new THREE.Color();
  private readonly white = new THREE.Color(1, 1, 1);
  private readonly warmWhite = new THREE.Color(1, 0.82, 0.6);
  private readonly spark = new THREE.Color(1, 0.62, 0.25);
  private readonly exposedMetal = new THREE.Color(0x9bcaff);
  /** The blast's ring and starburst: bright, so they read for the moment they last. */
  private readonly blastRing = new THREE.Color(2.6, 1.05, 0.2);
  private readonly blastRay = new THREE.Color(1.5, 1.05, 0.5);
  /** Its flame, from the hot centre (yellow-white) out to the edge (orange). */
  private readonly flameHot = new THREE.Color(1.9, 1, 0.3);
  private readonly flameEdge = new THREE.Color(1.7, 0.32, 0.04);
  private readonly ember = new THREE.Color(1.7, 1.2, 0.6);
  /** The blasts' starbursts (two explosions' worth, for a chain going off together). */
  private readonly rays: LightRays;

  constructor(
    private readonly world: World,
    bricks: BrickView,
    private readonly fx: FxKit,
  ) {
    this.rays = fx.rays(12);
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

    world.events.on('explosion', ({ x, y }) => this.blast(x, y));
  }

  /** Moves the blasts' starbursts on (the effects' clock). */
  update(dt: number): void {
    this.rays.update(dt);
  }

  /**
   * An explosive brick going off: brief and bright rather than big, all but gone in 0.4 s. A hot core that flashes
   * and is gone, a puff of flame billowing out about a brick and shrinking away, a crisp ring, a six-point
   * starburst, a few embers flung further that fall, and a small kick.
   */
  private blast(x: number, y: number): void {
    const fx = this.fx;
    const tmp = this.tmp;
    fx.flashes.spawn(x, y, 2.6, 0.2, 2.8);
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 5 + Math.random() * 6;
      tmp.copy(this.flameHot).lerp(this.flameEdge, Math.random());
      // Heavy drag, so it billows out and stops; rising a little, like heat.
      fx.particles.emit(
        x,
        y,
        -0.6,
        Math.cos(a) * speed,
        Math.sin(a) * speed * 0.8,
        -Math.random() * 2,
        tmp.r,
        tmp.g,
        tmp.b,
        0.85 + Math.random() * 0.45,
        0.28 + Math.random() * 0.12,
        7,
        -3,
      );
    }
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 9 + Math.random() * 5;
      fx.particles.emit(
        x,
        y,
        -0.6,
        Math.cos(a) * speed,
        Math.sin(a) * speed,
        -Math.random() * 3,
        this.ember.r,
        this.ember.g,
        this.ember.b,
        0.12 + Math.random() * 0.08,
        0.3 + Math.random() * 0.2,
        2.5,
        12,
      );
    }
    fx.shockwaves.spawn(x, y, this.blastRing, 2.6, 0.32);
    const turn = Math.random() * Math.PI;
    for (let i = 0; i < 6; i++) {
      const angle = turn + (i / 6) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
      this.rays.add(x, y, angle, 0, lerp(2.2, 3, Math.random()), 0.35, this.blastRay, 0.22, 0);
    }
    fx.impact(0.12);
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
