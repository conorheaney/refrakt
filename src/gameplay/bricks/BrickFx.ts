import * as THREE from 'three';
import { clamp, lerp } from '../../engine/core/math';
import type { LightRays } from '../entities/LightRays';
import type { FxKit } from '../fx/FxKit';
import { BrickKind, type Brick } from '../types';
import type { World } from '../World';
import type { BrickView } from './BrickView';

/**
 * Bricks' effects: sparks and a soft glow on a hit (shards off ceramic and armoured ones), a shattering burst of shards in the
 * brick's own colour when one breaks, a puff when one appears, and a fiery blast for an explosion. Otherwise
 * calm: few particles, low gain, soft glows and no full-screen effects.
 */
export class BrickFx {
  private readonly tmp = new THREE.Color();
  private readonly white = new THREE.Color(1, 1, 1);
  private readonly warmWhite = new THREE.Color(1, 0.82, 0.6);
  private readonly spark = new THREE.Color(1, 0.62, 0.25);
  private readonly exposedMetal = new THREE.Color(0x9bcaff);
  /** The blast's rings and starburst: bright, so they read for the moment they last. */
  private readonly blastRing = new THREE.Color(2.8, 0.95, 0.12);
  private readonly blastRingWide = new THREE.Color(1.8, 0.5, 0.08);
  private readonly blastRay = new THREE.Color(1.7, 1.15, 0.5);
  /** Its fireball: a white-gold heart, and flame from yellow (inside) to deep orange (the edge). */
  private readonly flameCore = new THREE.Color(2.4, 1.5, 0.55);
  private readonly flameHot = new THREE.Color(2.2, 0.8, 0.1);
  private readonly flameEdge = new THREE.Color(1.7, 0.16, 0.0);
  /** The fireball behind the flame, drawn over the scene rather than added to it: orange darkening to red. */
  private readonly fireBright = new THREE.Color(1, 0.5, 0.08);
  private readonly fireDeep = new THREE.Color(0.72, 0.13, 0.02);
  private readonly ember = new THREE.Color(1.9, 1.15, 0.45);
  /** What it leaves: charred chunks and dark smoke. */
  private readonly scorch = new THREE.Color(0.22, 0.12, 0.07);
  private readonly smoke = new THREE.Color(0.12, 0.1, 0.09);
  /** The blasts' starbursts (three explosions' worth, for a chain going off together). */
  private readonly rays: LightRays;
  /** Blasts whose smoke is still to come. */
  private readonly smokes: { x: number; y: number; wait: number }[] = [];

  constructor(
    private readonly world: World,
    bricks: BrickView,
    private readonly fx: FxKit,
  ) {
    this.rays = fx.rays(24);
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

  /** Moves the blasts' starbursts on, and lets out their smoke when it's due (the effects' clock). */
  update(dt: number): void {
    this.rays.update(dt);
    const smokes = this.smokes;
    for (let i = smokes.length - 1; i >= 0; i--) {
      const s = smokes[i];
      s.wait -= dt;
      if (s.wait > 0) continue;
      this.smokeCloud(s.x, s.y);
      smokes.splice(i, 1);
    }
  }

  /**
   * An explosive brick going off, lingering about a second and a half: a blinding flash and a fireball that
   * billows out a couple of bricks, swelling and burning down from white-gold through orange to red; two rings, a fast bright one and a slower
   * wide one; an eight-point starburst; embers and scorched chunks thrown well clear that fall; dark smoke left
   * behind, drifting up and thinning; and a solid kick.
   */
  private blast(x: number, y: number): void {
    const fx = this.fx;
    const tmp = this.tmp;
    const z = -0.6;
    fx.flashes.spawn(x, y, 4.6, 0.32, 3.4);
    fx.flashes.spawn(x, y, 3.2, 1, 1.4);
    // The fireball's heart: big, slow, white-gold, the first thing to burn out.
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 1.5 + Math.random() * 3;
      fx.particles.emit(
        x,
        y,
        z,
        Math.cos(a) * speed,
        Math.sin(a) * speed,
        0,
        this.flameCore.r,
        this.flameCore.g,
        this.flameCore.b,
        1.9 + Math.random() * 0.9,
        0.22 + Math.random() * 0.1,
        4,
        -2,
      );
    }
    // Its flame, thrown out hard and caught by heavy drag so it billows, rising a little like heat.
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 4 + Math.random() * 11;
      tmp.copy(this.flameHot).lerp(this.flameEdge, Math.random());
      fx.particles.emit(
        x,
        y,
        z,
        Math.cos(a) * speed,
        Math.sin(a) * speed * 0.85,
        -Math.random() * 2,
        tmp.r,
        tmp.g,
        tmp.b,
        1.5 + Math.random() * 1.3,
        0.7 + Math.random() * 0.45,
        5,
        -4,
      );
    }
    // Behind it, a fireball that holds thick and swells (dust billows to twice its size) as it darkens to red.
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 2.5 + Math.random() * 6;
      tmp.copy(this.fireBright).lerp(this.fireDeep, Math.random());
      fx.dustPuffs.emit(
        x + Math.cos(a) * 0.3,
        y + Math.sin(a) * 0.3,
        z - 0.3,
        Math.cos(a) * speed,
        Math.sin(a) * speed * 0.8 + 0.6,
        0,
        tmp.r,
        tmp.g,
        tmp.b,
        1.3 + Math.random() * 0.9,
        0.5 + Math.random() * 0.35,
        4.5,
        -2,
      );
    }
    // Embers flung well clear, arcing down.
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 10 + Math.random() * 10;
      fx.particles.emit(
        x,
        y,
        z,
        Math.cos(a) * speed,
        Math.sin(a) * speed + 3,
        -Math.random() * 3,
        this.ember.r,
        this.ember.g,
        this.ember.b,
        0.14 + Math.random() * 0.12,
        0.6 + Math.random() * 0.5,
        1.8,
        16,
      );
    }
    // Scorched chunks of the brick.
    fx.debris.spawn(x, y, this.scorch, 8, 9, this.world.grid.halfW * 0.6, this.world.grid.halfH * 0.6, 0, 0.4, 1.2);
    // Smoke, once the fire has had its moment (it's drawn over the flame and would dull it).
    this.smokes.push({ x, y, wait: 0.28 });
    fx.shockwaves.spawn(x, y, this.blastRing, 4.8, 0.42);
    fx.shockwaves.spawn(x, y, this.blastRingWide, 6.2, 0.75);
    const turn = Math.random() * Math.PI;
    for (let i = 0; i < 8; i++) {
      const angle = turn + (i / 8) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
      this.rays.add(x, y, angle, 0, lerp(3.8, 5.2, Math.random()), 0.55, this.blastRay, 0.36, 0);
    }
    fx.impact(0.32);
  }

  /** A blast's smoke, drifting up and thinning as the fire dies (dust is blended over the scene, so it can darken it). */
  private smokeCloud(x: number, y: number): void {
    const z = -0.3;
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 2 + Math.random() * 4;
      const shade = 0.7 + Math.random() * 0.5;
      this.fx.dustPuffs.emit(
        x + Math.cos(a) * 0.9,
        y + Math.sin(a) * 0.7,
        z,
        Math.cos(a) * speed,
        Math.sin(a) * speed * 0.7 + 1.5,
        (Math.random() - 0.5) * 1.2,
        this.smoke.r * shade,
        this.smoke.g * shade,
        this.smoke.b * shade,
        1.6 + Math.random() * 1.2,
        1.1 + Math.random() * 0.6,
        3,
        -2.5,
      );
    }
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
