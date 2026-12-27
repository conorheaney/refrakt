import * as THREE from 'three';
import type { BackdropAccent } from '../content/backdropAccents';
import { DROP } from '../gameplay/config';
import { POWERUPS } from '../gameplay/powerups/powerUps';
import { areaSegments } from '../gameplay/arena/playAreas';
import { damp, lerp } from '../engine/core/math';
import type { LateWork } from '../engine/lateWork';
import type { FrameTime } from '../engine/core/Time';
import { PowerUpKind } from '../gameplay/types';
import type { World } from '../gameplay/World';
import { STAGE_ASPECT } from '../engine/Stage';
import { BrickView } from '../gameplay/bricks/BrickView';
import { CameraRig } from '../gameplay/CameraRig';
import { DebrisSystem } from '../gameplay/bricks/DebrisSystem';
import { BallsView } from '../gameplay/entities/BallsView';
import { PaddleView } from '../gameplay/entities/PaddleView';
import { DropsView } from '../gameplay/entities/DropsView';
import { LasersView } from '../gameplay/entities/LasersView';
import { ShieldView } from '../gameplay/entities/ShieldView';
import { ImpactFlashPool, ShockwavePool } from '../gameplay/fx/impactPools';
import { Environment } from '../themes/scenery/Environment';
import { BackdropAccentsView } from '../themes/scenery/BackdropAccentsView';
import { BackdropLights } from '../engine/render/BackdropLights';
import { LIGHT_BUDGET } from '../gameplay/lighting';
import { LightRig } from '../engine/render/LightRig';
import { ParticleSystem } from '../engine/render/ParticleSystem';
import type { Ambience, AmbienceFrame } from '../gameplay/ambience/Ambience';
import type { AmbienceKind } from '../gameplay/ambience/ambiences';
import { AMBIENCE_TYPES } from '../gameplay/ambience/ambienceTypes';
import type { AmbienceSettings } from '../gameplay/ambience/settings';
import type { AudioEngine } from '../engine/audio/AudioEngine';
import { createGlowTexture } from '../engine/render/textures';
import { ComboFx } from '../gameplay/combo/ComboFx';
import { LossFx } from '../gameplay/balls/LossFx';
import { RefraktFx } from '../gameplay/refrakt/RefraktFx';
import { BrickFx } from '../gameplay/bricks/BrickFx';
import type { FxKit } from '../gameplay/fx/FxKit';
import { HAZARD_VISUALS, type HazardVisual } from '../gameplay/hazards/hazardVisuals';
import { BAND_Y, PADDLE_POWERS } from '../gameplay/entities/PaddlePowers';
import { LightRays } from '../gameplay/entities/LightRays';
import type { BackdropSource } from './backdrops';
import { reducedMotion } from '../engine/reducedMotion';

const CELEBRATE_HUES: readonly number[] = [0.07, 0.6, 0.93];

/**
 * Presentation layer. Mirrors simulation state into the Three.js scene each
 * frame (with interpolation) and turns simulation events into VFX. It never
 * mutates the World.
 */
export class GameView {
  readonly scene = new THREE.Scene();
  readonly rig = new CameraRig();
  /** Scales how strong camera sway on impacts is (attract mode uses a calmer value). */
  intensity = 1;

  /** The paddle and its waiting ball are out of sight, while the power-up console stands in their place. */
  set stowed(stowed: boolean) {
    this.balls.stowed = stowed;
    this.paddle.group.visible = !stowed;
  }

  private readonly env: Environment;
  /** Living touches on things painted in the world's backdrop (content/backdropAccents.ts). */
  private readonly accents: BackdropAccentsView;
  private worldAccents: readonly BackdropAccent[] = [];
  private readonly bricks: BrickView;
  private backdropOutline: THREE.Group | null = null;
  private readonly balls: BallsView;
  private readonly paddle: PaddleView;
  private readonly drops: DropsView;
  private readonly lasers: LasersView;
  private readonly shield: ShieldView;
  private readonly shockwaves: ShockwavePool;
  private readonly flashes: ImpactFlashPool;
  private readonly refrakt: RefraktFx;
  private readonly combo: ComboFx;
  private readonly brickFx: BrickFx;
  private readonly loss: LossFx;
  /** Where along the floor the last ball to go out went (its life's loss goes off there). */
  /** Where the last ball went, for the lost life's impact. */
  private lastLostX = 0;
  private lastLostY = 0;
  private readonly particles = new ParticleSystem(5000);
  /** Coloured dust blended over the scene (a crushed scarab's red puff). */
  private readonly dustPuffs = new ParticleSystem(400, 'dust');
  private readonly debris = new DebrisSystem(420);
  /** Every kind of ambience, made up front (each adds its lights to the scene for good), and the level's (null: clear). */
  private readonly ambiences = new Map<AmbienceKind, Ambience>();
  private ambience: Ambience | null = null;
  private readonly ambienceFrame: AmbienceFrame;
  private readonly ballFocus = { x: 0, y: 0 };
  /** Each hazard's presentation (HAZARD_VISUALS): models and effects, built and updated alike. */
  private readonly hazards: { readonly [K in keyof typeof HAZARD_VISUALS]: InstanceType<(typeof HAZARD_VISUALS)[K]> };

  private readonly tmp = new THREE.Color();
  private readonly white = new THREE.Color(1, 1, 1);
  private readonly spark = new THREE.Color(1, 0.62, 0.25);
  private readonly ballLightFire = new THREE.Color(0xff7a2a);
  private clock = 0;
  private celebrateLeft = 0;
  private celebrateTimer = 0;

  constructor(
    private readonly world: World,
    gl: THREE.WebGLRenderer,
    private readonly backdrops: BackdropSource,
    /**
     * `debugArena` (`?debugArena`, see app/launchOptions.ts): draws the walls the ball bounces off (the world's drawn
     * ball area, drain left out) over the scene, so they can be checked against the scenery. `audio` is what the
     * ambience plays through (none in the editor), and `ambienceSound` whether it may be heard right now.
     */
    private readonly options: {
      readonly debugArena?: boolean;
      /** `?debugLights` (app/launchOptions.ts): the light rig switches off its free slots instead of leaving them dark. */
      readonly debugLights?: boolean;
      readonly audio?: AudioEngine;
      readonly ambienceSound?: () => boolean;
    } = {},
  ) {
    const scene = this.scene;
    const glow = createGlowTexture();
    // Every light in the scene, made once (gameplay/lighting.ts): the environment and ambiences claim from it.
    const lights = new LightRig(scene, LIGHT_BUDGET, options.debugLights);
    this.env = new Environment(scene, gl, lights);
    const backdropLights = new BackdropLights(this.env.backdropFit);
    this.accents = new BackdropAccentsView(this.env.backdropFit, backdropLights);
    scene.add(this.accents.group);
    const ambienceSound = options.ambienceSound ?? (() => true);
    const context = {
      scene,
      lights,
      backdropLights,
      camera: this.rig.camera,
      particles: this.particles,
      audio: options.audio,
      soundOn: ambienceSound,
      shake: (level: number) => {
        if (!reducedMotion()) this.rig.holdTrauma(level * this.intensity);
      },
    };
    for (const [kind, type] of Object.entries(AMBIENCE_TYPES) as [
      AmbienceKind,
      (typeof AMBIENCE_TYPES)[AmbienceKind],
    ][])
      this.ambiences.set(kind, new type(context));
    this.ambienceFrame = { realDt: 0, simDt: 0, world, ball: null, paddleX: 0 };
    this.bricks = new BrickView(scene);
    this.balls = new BallsView(scene);
    this.paddle = new PaddleView(scene);
    this.drops = new DropsView(scene, DROP.capacity, glow);
    this.lasers = new LasersView(scene);
    this.shield = new ShieldView(scene);
    // Bricks' and hazards' own effects, on the shared pools. Read when an effect plays, so the hazards' models can
    // be made here, before the pools, keeping the scene's order (ties between overlapping transparent objects
    // are drawn in the order they were made).
    const fx = Object.defineProperties(
      {
        particles: this.particles,
        dustPuffs: this.dustPuffs,
        debris: this.debris,
        impact: (trauma: number) => this.impact(trauma),
        rays: (capacity: number, extra?: number) => new LightRays(scene, capacity, extra),
      },
      { flashes: { get: () => this.flashes }, shockwaves: { get: () => this.shockwaves } },
    ) as FxKit;
    this.hazards = Object.fromEntries(
      Object.entries(HAZARD_VISUALS).map(([kind, Visual]) => [kind, new Visual(scene, world, fx)]),
    ) as typeof this.hazards;
    this.brickFx = new BrickFx(world, this.bricks, fx);
    // Room for Refrakt's ring cascades on top of ordinary hits.
    this.shockwaves = new ShockwavePool(scene, 24);
    // Soft round glow (no hot core or rays) so hit feedback reads as a gentle bloom, not a strobe.
    this.flashes = new ImpactFlashPool(scene, glow, 16);
    // Sparks are additive, so they go last.
    this.particles.points.renderOrder = 8;
    this.dustPuffs.points.renderOrder = 8;
    scene.add(this.particles.points, this.dustPuffs.points, this.debris.mesh);
    this.refrakt = new RefraktFx(scene, glow, fx);
    this.combo = new ComboFx(fx);
    this.loss = new LossFx(fx);
    this.rig.setAspect(STAGE_ASPECT);
    this.bindEvents();
  }

  /**
   * Builds every material's shaders up front, so first use never hitches: pooled objects that start hidden
   * (drops, shards, flashes) and each hazard's models (each keeps one hidden from the start for this) included.
   * Hidden things are shown while it runs, as only visible lights count. Resolves once the shaders are ready.
   */
  prewarm(compile: (scene: THREE.Scene, camera: THREE.Camera) => Promise<unknown>): Promise<unknown> {
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    try {
      return compile(this.scene, this.rig.camera);
    } finally {
      for (const o of hidden) o.visible = false;
    }
  }

  /** What hazards and ambiences have yet to prepare, for the page to get on with while idle (engine/lateWork.ts). */
  get lateWork(): LateWork[] {
    return [...Object.values(this.hazards as Record<string, HazardVisual>), ...this.ambiences.values()].flatMap(
      ({ late }) => late ?? [],
    );
  }

  /** Debug (the wisp panel): draws each wisp's field and the paddle's safe zone. */
  set showWispFields(on: boolean) {
    this.hazards.wisps.showFields = on;
  }

  /** How far a lost life dims the screen and drains its colour (0..1), for the renderer's final pass. */
  get lossDim(): number {
    return this.loss.dim;
  }

  /** Refrakt's screen-wide light (edge spectrum, colour split), for the renderer's final pass. */
  get refraktScreen(): { readonly screenGlow: number; readonly chroma: number; readonly hue: number } {
    return this.refrakt;
  }

  /** The WebGL context came back: rebuild what lived only on the GPU (the baked reflections). */
  contextRestored(): void {
    this.env.bakeReflections();
  }

  resize(aspect: number, bufferHeight: number): void {
    this.rig.setAspect(aspect);
    this.env.resizeBackdrop(aspect);
    this.accents.setViewport(bufferHeight);
    this.particles.setViewport(bufferHeight, this.rig.fov);
    this.dustPuffs.setViewport(bufferHeight, this.rig.fov);
    for (const ambience of this.ambiences.values()) ambience.setViewport(bufferHeight, this.rig.fov, aspect);
  }

  /**
   * Where the combo's callouts sit in the playfield: centred, up among the bricks, so they never cover a ball on its
   * way down to the paddle.
   */
  get comboCalloutAt(): { x: number; y: number } {
    const { left, right, top } = this.world.boundary.bounds;
    const floor = this.world.shieldY;
    const x = (left + right) / 2;
    const height = top - floor;
    const y = floor + height * 0.74;
    // If the ball is under the lettering at the freeze, move the callout to the other side of it.
    const ball = this.world.balls.items.find(
      (b) => b.active && !b.away && Math.abs(b.x - x) < 7 && Math.abs(b.y - y) < 2.5,
    );
    if (!ball) return { x, y };
    return { x, y: floor + height * (ball.y > y ? 0.57 : 0.88) };
  }

  private impact(trauma: number): void {
    this.rig.addTrauma(trauma * this.intensity);
  }

  /** Shown while a world's background decodes: plain dark, rather than a flash of the last world's. */
  private readonly loadingBackdrop = Object.assign(new THREE.DataTexture(new Uint8Array([5, 7, 13, 255]), 1, 1), {
    colorSpace: THREE.SRGBColorSpace,
    needsUpdate: true,
  });
  private backdropRequest = 0;

  /**
   * The level's ambience (it changes only behind a level transition); `settings` undefined: clear. Every level
   * starts it in calm, as the simulation starts the level's cycle and hazards afresh.
   */
  private setAmbience(settings: AmbienceSettings | undefined): void {
    const next = settings ? this.ambiences.get(settings.kind)! : null;
    if (next !== this.ambience) this.ambience?.stop();
    this.ambience = next;
    if (next && settings) next.restart(settings);
  }

  private showBackdrop(worldIndex: number): void {
    const request = ++this.backdropRequest;
    const backdrop = this.backdrops.get(worldIndex);
    if (!(backdrop instanceof Promise)) {
      this.setBackdrop(backdrop);
      return;
    }
    this.env.setBackdrop(this.loadingBackdrop);
    this.accents.overBackdrop = false;
    void backdrop.then((texture) => {
      if (request === this.backdropRequest) this.setBackdrop(texture);
    });
  }

  /** Shows the world's painting (null: the plain backdrop), with its accents over it. */
  private setBackdrop(texture: THREE.Texture | null): void {
    this.env.setBackdrop(texture);
    this.accents.set(this.worldAccents, this.env.backdropFit.imageAspect);
    this.accents.overBackdrop = texture !== null;
  }

  private bindEvents(): void {
    const ev = this.world.events;
    const world = this.world;
    const p = this.particles;
    const tmp = this.tmp;

    ev.on('levelLoaded', ({ index }) => {
      this.refrakt.clear();
      this.combo.clear();
      this.loss.clear();
      this.bricks.restartEntrance();
      const campaign = world.campaign;
      this.worldAccents = campaign.worldAt(index).accents ?? [];
      this.showBackdrop(campaign.worldIndexOf(index));
      this.setAmbience(campaign.worldAt(index).ambience);
      this.env.setLighting(campaign.worldAt(index).lighting);
      if (this.backdropOutline) {
        this.scene.remove(this.backdropOutline);
        this.backdropOutline.traverse((object) => {
          if (object instanceof THREE.Line) {
            object.geometry.dispose();
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            materials.forEach((material) => material.dispose());
          }
        });
        this.backdropOutline = null;
      }
      const area = campaign.worldAt(index).playAreas.ball;
      // Collision guides are opt-in diagnostics. The editor owns its editable SVG guides separately.
      if (this.options.debugArena) {
        this.backdropOutline = new THREE.Group();
        const points = areaSegments(area, area.drainEdge)
          .filter((segment) => !segment.drain)
          .flatMap(({ a, b }) => [new THREE.Vector3(a.x, a.y, 0), new THREE.Vector3(b.x, b.y, 0)]);
        this.backdropOutline.add(
          new THREE.LineSegments(
            new THREE.BufferGeometry().setFromPoints(points),
            new THREE.LineBasicMaterial({ color: 0xb1e5ed, transparent: true, opacity: 0.55 }),
          ),
        );
        this.scene.add(this.backdropOutline);
      }
      this.celebrateLeft = 0;
    });

    ev.on('ballWall', ({ x, y, nx, ny }) => {
      // The arch frame is the wall; a tiny spark puff is the only feedback (no glowing rail lines).
      p.sparks(x, y, nx, ny, this.white, 2, 5);
    });

    ev.on('ballPaddle', ({ x, y }) => {
      p.sparks(x, y, 0, 1, this.spark, 4, 6);
    });

    // Refrakt (gameplay/refrakt/RefraktFx.ts): the prism's light bursts into a spectrum, every shattered brick
    // throws a fan of it, and the ball lets it go when the time runs out.
    ev.on('refraktStarted', ({ x, y }) => {
      this.refrakt.start(x, y);
      this.impact(0.38);
    });

    ev.on('refraktBurst', ({ x, y, dirX, dirY }) => {
      this.refrakt.shatter(x, y, dirX, dirY);
      this.impact(0.08);
    });

    ev.on('refraktEnded', ({ cut }) => {
      if (!cut) this.refrakt.end(world.balls.items);
    });

    // The combo starting and paying out (gameplay/combo/ComboFx.ts). The payout goes off behind its callout.
    ev.on('comboStarted', ({ x, y }) => this.combo.start(x, y));
    ev.on('comboCompleted', ({ bricks }) => {
      const at = this.comboCalloutAt;
      this.combo.complete(at.x, at.y, bricks);
    });

    ev.on('comboHit', ({ x, y, bricks }) => this.combo.hit(x, y, bricks));

    // Let the gold from the combo fall away at exactly the point the ball went out.
    ev.on('comboEnded', ({ x, bricks }) => {
      if (world.demo || reducedMotion()) return;
      this.debris.spawn(x, world.shieldY + 0.6, tmp.set(0xffc93b), {
        count: 5 + Math.min(bricks, 7),
        speed: 5,
        halfW: 0.45,
        halfH: 0.2,
        pushY: 1,
        size: 0.7,
      });
    });

    ev.on('ballsSplit', ({ x, y }) => {
      this.shockwaves.spawn(x, y, this.white, 1.8, 0.5);
      p.burst(x, y, tmp.setHSL(0.6, 0.6, 0.65), 8, 7, 0.35, 0.5, 0.9);
    });

    ev.on('ballLost', ({ x, remaining }) => {
      this.lastLostX = x;
      this.lastLostY = world.shieldY + 0.2;
      if (remaining > 0) this.loss.spare(x, this.lastLostY);
    });
    // Out of time, the ball goes from where it is.
    ev.on('timeUp', ({ x, y }) => {
      this.lastLostX = x;
      this.lastLostY = y;
    });

    ev.on('lifeLost', () => {
      if (!world.demo) this.loss.lost(this.lastLostX, this.lastLostY);
    });
    ev.on('ballRespawned', ({ x, y }) => {
      if (!world.demo) this.loss.respawned(x, y);
    });

    ev.on('powerUpCollected', ({ kind, x, y }) => {
      tmp.set(POWERUPS[kind].color);
      this.shockwaves.spawn(x, y, tmp, 1.8, 0.55);
      p.burst(x, y, tmp, 10, 6, 0.35, 0.55, 0.9);
    });

    // A paddle power ran out: its glyph bursts on the paddle's front face (PaddlePowers) and throws sparks.
    ev.on('powerUpExpired', ({ kind }) => {
      if (!PADDLE_POWERS.includes(kind)) return;
      const px = world.paddle.x + this.paddle.powers.slotX(kind);
      p.burst(px, world.paddle.y + BAND_Y, tmp.set(POWERUPS[kind].color), 12, 4.5, 0.25, 0.45, 0.6);
    });

    ev.on('shieldHit', ({ x, charges }) => {
      this.shield.pulse(x);
      // Cyan while strands remain; the last one going out throws amber.
      tmp.set(charges > 0 ? 0x7df6ff : 0xffb04a);
      p.sparks(x, world.shieldY + 0.1, 0, 1, tmp, 14, 9);
      this.shockwaves.spawn(x, world.shieldY, tmp, 1.6, 0.4);
      // The spent strand sheds sparks along its length as it drains.
      const left = world.shieldLeft;
      const span = world.shieldRight - left;
      for (let i = 0; i < 8; i++) p.sparks(left + (span * (i + 0.5)) / 8, world.shieldY, 0, 1, tmp, 2, 3);
    });

    ev.on('laserHit', ({ x, y }) => {
      p.sparks(x, y, 0, -1, this.spark, 3, 6);
    });

    // The ambience's cycle comes when the simulation says so (gameplay/ambience/AmbienceClock.ts).
    ev.on('warningPulse', ({ warning }) => this.ambience?.warning(warning));
    ev.on('actionPulse', ({ action }) => this.ambience?.action(action));
    ev.on('exitPulse', () => this.ambience?.exit());
  }

  /** The level-clear confetti: a few puffs, from now (GameFlow says when). */
  celebrate(): void {
    this.celebrateLeft = 1.6;
    this.celebrateTimer = 0;
  }

  /**
   * @param time  this frame on each clock: wall-clock (camera, UI-ish motion), the game's, and the effects' (sparks,
   *              rings, flashes, shards, Refrakt's light), which play on through a hit-stop
   * @param alpha interpolation factor between the last two simulation steps
   */
  update(time: FrameTime, alpha: number): void {
    const world = this.world;
    const { real: realDt, sim: simDt, fx: fxDt } = time;
    this.clock += realDt;

    this.loss.update(time, world);
    // The level shows itself while the player picks power-ups for it, before its clock has run at all.
    if (simDt === 0 && world.phase === 'serve') this.bricks.advanceEntrance(realDt);
    this.bricks.update(world, this.loss.dim);
    this.balls.update(world, alpha, simDt, this.particles, fxDt);
    this.paddle.update(world, alpha, realDt);
    this.drops.update(world, alpha);
    this.lasers.update(world, alpha);
    this.shield.update(world, realDt);
    for (const hazard of Object.values(this.hazards)) hazard.update(alpha, simDt);
    this.shockwaves.update(fxDt);
    this.flashes.update(fxDt);
    this.brickFx.update(fxDt);
    this.refrakt.update(fxDt, realDt, world.refraktActive, this.balls.refraktHue, (i) => this.balls.positionOf(i));
    this.combo.update(time);

    // Level-clear: a few slow, soft confetti puffs (no flashes).
    if (this.celebrateLeft > 0) {
      this.celebrateLeft -= realDt;
      this.celebrateTimer -= realDt;
      if (this.celebrateTimer <= 0) {
        this.celebrateTimer = 0.45;
        // Spread over the middle of the ball area, between the paddle's floor and the area's top.
        const { left, right, top } = world.boundary.bounds;
        const floor = world.shieldY;
        const x = (left + right) / 2 + (Math.random() - 0.5) * (right - left) * 0.7;
        const y = floor + (top - floor) * (0.35 + Math.random() * 0.45);
        this.tmp.setHSL(CELEBRATE_HUES[Math.floor(Math.random() * CELEBRATE_HUES.length)], 0.7, 0.6);
        this.particles.burst(x, y, this.tmp, 14, 6, 0.4, 1, 0.9);
      }
    }

    this.particles.update(fxDt);
    this.dustPuffs.update(fxDt);
    this.debris.update(fxDt, world.shieldY);

    // Fire-ball glow: fades in and out and glides between balls (it used to snap on/off and teleport to
    // whichever ball was lowest, which flickered during multiball).
    const light = this.env.ballLight;
    const refraktOn = this.balls.hasFocus && world.refraktActive;
    const fireOn = this.balls.hasFocus && (refraktOn || world.hasEffect(PowerUpKind.Fire));
    if (this.balls.hasFocus) {
      const k = light.intensity > 0.01 ? 1 - Math.exp(-12 * realDt) : 1;
      light.position.x += (this.balls.focusX - light.position.x) * k;
      light.position.y += (this.balls.focusY - light.position.y) * k;
      light.position.z = 1.2;
    }
    light.intensity = damp(light.intensity, refraktOn ? 24 : fireOn ? 14 : 0, 6, realDt);
    if (light.intensity < 0.01) light.intensity = 0;
    if (refraktOn) light.color.setHSL(this.balls.refraktHue, 0.9, 0.6);
    else light.color.copy(this.ballLightFire);

    this.env.update(realDt);
    this.accents.update(realDt);
    if (this.ambience) {
      const frame = this.ambienceFrame;
      frame.realDt = realDt;
      frame.simDt = simDt;
      frame.ball = this.balls.hasFocus
        ? Object.assign(this.ballFocus, { x: this.balls.focusX, y: this.balls.focusY })
        : null;
      frame.paddleX = lerp(world.paddle.px, world.paddle.x, alpha);
      this.ambience.update(frame);
    }
    this.rig.update(realDt);
  }
}
