import type * as THREE from 'three';
import type { LateWork } from '../../../engine/lateWork';
import type { FxKit } from '../../fx/FxKit';
import type { HazardVisual } from '../hazardVisuals';
import type { World } from '../../World';
import { ScarabSystem } from './scarabs';
import { SCARAB_Z, ScarabView } from './ScarabView';

/** The scarabs as seen: their models, and the sand and shell dust of their climbing, leaping and crushing. */
export class ScarabVisual implements HazardVisual {
  private readonly view: ScarabView;

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
    private readonly fx: FxKit,
  ) {
    this.view = new ScarabView(scene);
    // Scarabs (gameplay/hazards/scarabs/scarabs.ts): sand kicked up as they climb on, leap, land or get scared off; a puff of red dust
    // thrown up into the air when the ball crushes one.
    const sandPuff = (x: number, y: number, count: number, up: number): void => {
      const c = ScarabView.sand;
      for (let n = 0; n < count; n++) {
        fx.particles.emit(
          x + (Math.random() - 0.5) * 0.5,
          y + Math.random() * 0.1,
          SCARAB_Z,
          (Math.random() - 0.5) * 2.4,
          up * (0.4 + Math.random()),
          0,
          c.r,
          c.g,
          c.b,
          0.07 + Math.random() * 0.08,
          0.4 + Math.random() * 0.4,
          2,
          4,
        );
      }
    };
    world.events.on('scarabCling', ({ x, y }) => {
      sandPuff(x, y, 6, 1.2);
    });
    world.events.on('scarabCrushed', ({ x, y }) => {
      // The shell bursts: a cloud of red and brown shell dust blown out all round, billowing outwards and
      // hanging in the air before it thins away, finer grit flung higher through it, and a few shell chips.
      const red = ScarabView.redDust;
      const brown = ScarabView.brownDust;
      const cloud = (
        count: number,
        size: number,
        speed: number,
        lift: number,
        life: number,
        browner: number,
        gravity: number,
      ): void => {
        for (let n = 0; n < count; n++) {
          // Out in every direction across the play plane, mostly sideways and up (the paddle is under it).
          const a = Math.PI * (0.05 + 0.9 * Math.random());
          const v = speed * (0.35 + 0.65 * Math.random());
          const c = Math.random() < browner ? brown : red;
          const shade = 0.8 + Math.random() * 0.45;
          fx.dustPuffs.emit(
            x + (Math.random() - 0.5) * 0.6,
            y + 0.2 + Math.random() * 0.2,
            SCARAB_Z + (Math.random() - 0.5) * 0.5,
            Math.cos(a) * v,
            Math.sin(a) * v * 0.8 + lift,
            (Math.random() - 0.5) * 1.6,
            c.r * shade,
            c.g * shade,
            c.b * shade,
            size * (0.7 + Math.random() * 0.6),
            life * (0.8 + Math.random() * 0.4),
            4,
            gravity,
          );
        }
      };
      cloud(36, 1.1, 5, 0.6, 1.6, 0.35, 0.3);
      cloud(24, 0.6, 8, 1, 1.2, 0.25, 0.8);
      cloud(40, 0.18, 11, 3.5, 0.8, 0.15, 4);
      fx.debris.spawn(x, y + 0.25, ScarabView.redDust, {
        count: 8,
        speed: 5,
        halfW: 0.35,
        halfH: 0.15,
        pushY: 1,
        size: 0.35,
      });
      fx.flashes.spawn(x, y + 0.3, 1.1, 0.18, 0.35);
      fx.impact(0.05);
    });
    world.events.on('scarabLeap', ({ x, y, fly }) => {
      // Kicked back as it springs off; a flyer's wings blow a fan of grit off the floor.
      sandPuff(x, y, fly ? 10 : 5, fly ? 1.4 : 1);
    });
    world.events.on('scarabSwatted', ({ x, y }) => {
      // Smacked out of the air by the ball.
      fx.flashes.spawn(x, y, 0.8, 0.15, 0.3);
      fx.debris.spawn(x, y, ScarabView.sand, { count: 3, speed: 3, halfW: 0.25, halfH: 0.3, size: 0.3 });
    });
    world.events.on('scarabLand', ({ x, y, fly }) => {
      sandPuff(x, y, fly ? 9 : 7, 1.3);
    });
    world.events.on('scarabScared', ({ x, y }) => {
      fx.debris.spawn(x, y, ScarabView.sand, { count: 5, speed: 3.5, halfW: 0.3, halfH: 0.3, pushY: -0.2, size: 0.3 });
      fx.flashes.spawn(x, y, 1.2, 0.25, 0.6);
      fx.impact(0.04);
      for (const nest of world.scarabs.nests) {
        if (nest.state !== 'scared') continue;
        // A burst of sand where it was coming out.
        const foot = ScarabSystem.foot(nest);
        sandPuff(foot.x, foot.y, 18, 2.2);
      }
    });
  }

  get late(): LateWork {
    return this.view.late;
  }

  update(alpha: number, simDt: number): void {
    this.view.update(this.world, alpha, simDt, this.fx.particles);
  }
}
