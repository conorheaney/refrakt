import * as THREE from 'three';
import { reducedMotion } from '../../../engine/reducedMotion';
import type { FxKit } from '../../fx/FxKit';
import type { World } from '../../World';
import type { HazardVisual } from '../hazardVisuals';
import { WormholeView } from './WormholeView';

/** Motes a second drawn in to an open entrance. */
const MOTES = 60;

/**
 * The wormholes as seen: the one that is out (WormholeView), a ring and a flash as it snaps open or shut, stardust
 * spiralling in to an entrance, light drawn in with a ball it swallows, and light bursting out with one it spits out.
 */
export class WormholeVisual implements HazardVisual {
  private readonly view: WormholeView;
  private readonly color = new THREE.Color();
  private readonly rim = new THREE.Color();
  private motes = 0;

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
    private readonly fx: FxKit,
  ) {
    this.view = new WormholeView(scene);
    const size = () => world.wormholes.settings.size;
    world.events.on('wormholeAppear', ({ x, y }) => {
      this.readColours();
      fx.shockwaves.spawn(x, y, this.color, size() * 2.1, 0.4);
      fx.flashes.spawn(x, y, size() * 1.7, 0.3, 1);
      fx.particles.burst(x, y, this.rim, 16, 6, 0.16, 0.5, 0.9);
    });
    world.events.on('wormholeVanish', ({ x, y }) => {
      this.readColours();
      fx.flashes.spawn(x, y, size() * 1.2, 0.3, 0.7);
      this.drawIn(x, y, 18, 0.22);
    });
    world.events.on('wormholeCatch', ({ x, y }) => {
      this.view.flash();
      this.readColours();
      fx.flashes.spawn(x, y, size() * 1.6, 0.3, 1.4);
      this.drawIn(x, y, 24, 0.28);
      fx.impact(0.06);
    });
    world.events.on('wormholeSpit', ({ x, y, dirX, dirY }) => {
      this.view.flash();
      this.readColours();
      const s = size();
      fx.flashes.spawn(x, y, s * 1.8, 0.36, 1.6);
      fx.shockwaves.spawn(x, y, this.rim, s * 2.2, 0.45);
      // It bursts out the way it is heading.
      fx.particles.sparks(x, y, dirX, dirY, this.rim, 18, 11);
      fx.particles.burst(x, y, this.color, 14, 5, 0.2, 0.5, 1.2);
      fx.impact(0.06);
    });
  }

  update(_alpha: number, simDt: number): void {
    this.view.update(this.world, simDt);
    const w = this.world.wormholes;
    if (simDt <= 0 || w.phase !== 'open' || w.exit) return;
    this.motes += simDt * MOTES * (reducedMotion() ? 0.4 : 1);
    const count = Math.floor(this.motes);
    this.motes -= count;
    if (!count) return;
    this.readColours();
    this.drawIn(w.x, w.y, count, 0.6);
  }

  private readColours(): void {
    const s = this.world.wormholes.settings;
    this.color.set(s.color);
    this.rim.set(s.rimColor);
  }

  /** `count` motes spiralling in to (x, y), the way the arms wind, reaching it in about `time` seconds. */
  private drawIn(x: number, y: number, count: number, time: number): void {
    const size = this.world.wormholes.settings.size;
    for (let n = 0; n < count; n++) {
      const a = Math.random() * Math.PI * 2;
      const life = time * (0.8 + Math.random() * 0.5);
      const from = size * (1.4 + Math.random() * 1.2);
      const c = Math.cos(a);
      const s = Math.sin(a);
      const inward = (from / life) * 0.8;
      const round = inward * 0.55;
      const tint = Math.random() < 0.5 ? this.color : this.rim;
      this.fx.particles.emit(
        x + c * from,
        y + s * from,
        -0.55,
        -c * inward + s * round,
        -s * inward - c * round,
        0,
        tint.r * 0.9,
        tint.g * 0.9,
        tint.b * 0.9,
        0.06 + Math.random() * 0.07,
        life,
        0,
        0,
      );
    }
  }
}
