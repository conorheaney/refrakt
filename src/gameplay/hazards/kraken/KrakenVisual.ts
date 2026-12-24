import * as THREE from 'three';
import { clamp, lerp, smooth01 } from '../../../engine/core/math';
import { LateWork } from '../../../engine/lateWork';
import { reducedMotion } from '../../../engine/reducedMotion';
import { PADDLE } from '../../config';
import { heldRoll } from '../../entities/paddlePose';
import type { FxKit } from '../../fx/FxKit';
import type { World } from '../../World';
import type { HazardVisual } from '../hazardVisuals';
import type { Tentacle } from './kraken';
import { DeepShadow } from './DeepShadow';
import { KrakenBubbles } from './KrakenBubbles';
import { KRAKEN_DEFAULTS } from './krakenInfo';
import { SeaBedRift } from './SeaBedRift';
import { ROOT_Z, TentacleMesh, type Hold } from './TentacleMesh';
import { WrenchHint } from './WrenchHint';
import { createTentacleSkin, paintTentacleSkin, suckerColor } from './tentacleSkin';

/** Silt thrown up from the sea bed (linear RGB). */
const SILT = [0.1, 0.27, 0.31] as const;
/** Seconds the blast's ring takes to spread over the floor. */
const RING = 0.55;

interface Limb {
  readonly mesh: TentacleMesh;
  readonly rift: SeaBedRift;
  /** Since it burst through (seconds), and bubbles owed. */
  since: number;
  owed: number;
}

/**
 * The kraken as seen. While it stirs a vast shape darkens the deep behind the play and its eyes open (DeepShadow);
 * where a tentacle is coming the sea bed lights and boils (SeaBedRift); then the tentacle (TentacleMesh) bursts up in
 * a rush of bubbles and silt, and what it strikes, holds or is touched by answers with more.
 */
export class KrakenVisual implements HazardVisual {
  readonly bubbles = new KrakenBubbles();
  readonly shadow = new DeepShadow();
  readonly hint = new WrenchHint();
  private readonly limbs: Limb[];
  private readonly skin = createTentacleSkin();
  readonly late = new LateWork(() =>
    paintTentacleSkin(this.skin, KRAKEN_DEFAULTS.skinColor, KRAKEN_DEFAULTS.bellyColor),
  );
  /** The colours the skin is (or is being) painted in, and those all of it is coloured with. */
  private skinOf = KRAKEN_DEFAULTS.skinColor + KRAKEN_DEFAULTS.bellyColor;
  private coloured = '';
  private readonly suckerMaterial = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.38,
    clearcoat: 0.6,
    clearcoatRoughness: 0.3,
    envMapIntensity: 0.8,
  });
  private readonly glow = new THREE.Color();
  private readonly at = new THREE.Vector3();
  private time = 0;
  private readonly hold: Hold = { shift: 0, roll: 0, loose: 0 };

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
    private readonly fx: FxKit,
  ) {
    this.limbs = world.kraken.tentacles.map(() => ({
      mesh: new TentacleMesh(this.skin, this.suckerMaterial),
      rift: new SeaBedRift(),
      since: 0,
      owed: 0,
    }));
    this.colour();
    for (const { mesh, rift } of this.limbs) scene.add(rift.group, mesh.group);
    scene.add(this.bubbles.points, this.shadow.mesh, this.hint.mesh);
    this.bind();
  }

  private get floor(): number {
    return this.world.paddle.y - PADDLE.halfH;
  }

  /** Finishes its skin, painted afresh when a world has its own colours. */
  private paint(): void {
    const { skinColor, bellyColor } = this.world.kraken.settings;
    if (skinColor + bellyColor !== this.skinOf) {
      this.skinOf = skinColor + bellyColor;
      this.late.restart(() => paintTentacleSkin(this.skin, skinColor, bellyColor));
    }
    this.late.finish();
  }

  /** The world's colours for everything but the skin. */
  private colour(): void {
    const { bellyColor, glowColor } = this.world.kraken.settings;
    const key = bellyColor + glowColor;
    if (key === this.coloured) return;
    this.coloured = key;
    this.glow.set(glowColor);
    this.suckerMaterial.color.copy(suckerColor(bellyColor));
    this.shadow.tint(this.glow);
    this.hint.tint(this.glow);
    for (const { mesh, rift } of this.limbs) {
      mesh.tint(this.glow);
      rift.tint(this.glow);
    }
  }

  private bind(): void {
    const { events } = this.world;
    const { fx, bubbles } = this;
    const lane = () => this.world.paddle.y;
    events.on('krakenBurst', ({ x }) => {
      bubbles.burst(x, this.floor + 0.2, ROOT_Z, 54, 15, 0.75, 0.6);
      this.silt(x, ROOT_Z, 14, 5);
      fx.impact(0.2);
    });
    events.on('krakenSlam', ({ x, caught }) => {
      bubbles.burst(x, this.floor + 0.3, 0.6, caught ? 18 : 38, 10, 1.45, 0.42);
      if (!caught) this.silt(x, 0.4, 16, 7);
      fx.shockwaves.spawn(x, this.floor + 0.3, this.glow, caught ? 2.4 : 3.4, 0.45);
      fx.impact(caught ? 0.45 : 0.32);
    });
    events.on('krakenGrab', ({ x }) => {
      if (!this.world.demo) this.hint.caught();
      fx.flashes.spawn(x, lane(), 3.2, 0.4, 1);
      fx.particles.burst(x, lane() + 0.4, this.glow, 18, 7, 0.22, 0.5, 1);
    });
    events.on('krakenWrench', ({ x, way, loose }) => {
      this.holding()?.mesh.wrenched(way);
      // Water churned up at the end that heaves, harder the nearer it is to coming free.
      const end = this.world.paddle.x + way * (this.world.paddle.width / 2);
      fx.particles.burst(
        x + way * 0.5,
        lane() + 0.7,
        this.glow,
        8 + Math.round(10 * loose),
        6 + 4 * loose,
        0.2,
        0.4,
        1,
      );
      this.silt(end, 0.4, 4, 3);
      for (let i = 0; i < 16; i++)
        bubbles.emit(
          end - way * Math.random() * 1.2,
          lane() + 0.3 + Math.random() * 0.5,
          0.9 * (Math.random() * 2 - 1),
          way * (2 + Math.random() * 5),
          1.5 + Math.random() * 3,
          0,
          0.08 + Math.random() * 0.18,
          0.4 + Math.random() * 0.5,
        );
      fx.impact(0.12 + 0.12 * loose);
    });
    events.on('krakenRelease', ({ x, forced }) => {
      if (forced) {
        fx.shockwaves.spawn(x, lane() + 0.3, this.glow, 3.2, 0.4);
        fx.flashes.spawn(x, lane() + 0.4, 3, 0.35, 1.1);
        fx.particles.burst(x, lane() + 0.6, this.glow, 30, 11, 0.26, 0.55, 1.2);
        this.holding()?.mesh.flungOff();
        fx.impact(0.3);
      }
      bubbles.burst(x, lane() + 0.3, 0, 34, 9, 1.4, 0.4);
    });
    events.on('krakenBrushed', ({ x }) => {
      const limb = this.limbs.find((_, i) => this.tentacle(i).active && this.tentacle(i).x === x);
      limb?.mesh.brushed();
      const ball = this.world.balls.items.reduce(
        (near, b) => (b.active && Math.abs(b.x - x) < Math.abs(near.x - x) ? b : near),
        { x: Infinity, y: lane() + 2 } as { x: number; y: number },
      );
      bubbles.burst(x, ball.y, -0.6, 12, 5, Math.PI, 0.28);
      fx.particles.burst(x, ball.y, this.glow, 8, 5, 0.18, 0.35, 0.8);
    });
  }

  private tentacle(i: number): Tentacle {
    return this.world.kraken.tentacles[i];
  }

  private holding(): Limb | undefined {
    return this.limbs.find((_, i) => this.tentacle(i).active && this.tentacle(i).state === 'grip');
  }

  private silt(x: number, z: number, count: number, speed: number): void {
    const [r, g, b] = SILT;
    for (let i = 0; i < count; i++) {
      const way = Math.random() * 2 - 1;
      const vx = way * speed;
      const vy = 0.8 + Math.random() * 1.8;
      this.fx.dustPuffs.emit(
        x + way * 0.6,
        this.floor + 0.25,
        z + (Math.random() - 0.5),
        vx,
        vy,
        0,
        r,
        g,
        b,
        1.9 + Math.random() * 2,
        0.7 + Math.random() * 0.8,
        3,
        0.4,
      );
    }
  }

  update(alpha: number, simDt: number): void {
    const { kraken, paddle } = this.world;
    this.shadow.update(kraken.enabled ? kraken.phase : 'calm', simDt, paddle.x, this.world.boundary);
    this.bubbles.update(simDt);
    this.hint.update(kraken.enabled && paddle.held, paddle.heldX, paddle.y, simDt);
    if (!kraken.enabled) {
      for (const { mesh, rift } of this.limbs) mesh.group.visible = rift.group.visible = false;
      return;
    }
    this.paint();
    this.colour();
    this.time += simDt;
    const calm = reducedMotion() ? 0.5 : 1;
    const { size, glow } = kraken.settings;
    const strain = paddle.held ? lerp(paddle.px, paddle.x, alpha) - paddle.heldX : 0;
    this.limbs.forEach((limb, i) => {
      const t = this.tentacle(i);
      if (!t.active) {
        limb.mesh.group.visible = limb.rift.group.visible = false;
        limb.since = limb.owed = 0;
        return;
      }
      const p = clamp(1 - t.left / t.length, 0, 1);
      const boiling = t.state === 'boil';
      const going = t.state === 'retreat' || t.state === 'recoil';
      if (!boiling) limb.since += simDt;
      this.hold.shift = strain / size;
      this.hold.roll = heldRoll(strain);
      this.hold.loose = p;
      limb.mesh.update(t, this.floor, this.hold, this.time * calm, simDt, size, glow);
      const heat = boiling ? 0.5 + 0.5 * smooth01(p) : going ? 0.45 * (1 - p) : Math.max(0.35, 1 - limb.since * 1.6);
      const open = boiling ? 0 : going ? 1 - smooth01(p * 1.2 - 0.2) : smooth01(limb.since / 0.08);
      const ring = boiling || limb.since > RING ? 0 : 0.15 + 0.85 * (limb.since / RING);
      // Where it was first, not where the paddle it holds has drawn it.
      limb.rift.show(t.x, this.floor, { heat, open, ring }, simDt);
      this.seethe(limb, t, boiling ? 60 + 170 * p : going ? 30 : 14, simDt);
    });
  }

  /** Bubbles streaming off it: up from the floor where it is coming, and from along it once it is there. */
  private seethe(limb: Limb, t: Tentacle, rate: number, dt: number): void {
    limb.owed += rate * dt;
    while (limb.owed >= 1) {
      limb.owed--;
      const small = Math.random() ** 2;
      const off = (Math.random() + Math.random() - 1) * 1.1;
      const free = t.state !== 'boil' && Math.random() < 0.6;
      if (free) limb.mesh.point(Math.random(), this.at);
      else this.at.set(t.x + off, this.floor + 0.05, ROOT_Z + (Math.random() - 0.5) * 1.2);
      const rush = t.state === 'boil' ? 4 + 6 * (1 - t.left / t.length) : 1;
      this.bubbles.emit(
        this.at.x,
        this.at.y,
        this.at.z,
        off * 0.8,
        rush * (0.5 + Math.random()),
        0,
        0.08 + small * 0.4,
        0.35 + Math.random() * 0.8,
      );
    }
  }

  /** Whether anything is out, for tests. */
  get showing(): number {
    return this.limbs.filter((l) => l.mesh.group.visible).length;
  }

  /** How hard the sea bed boils for tentacle `i`. */
  heat(i: number): number {
    return this.limbs[i].rift.heat;
  }
}
