import { ICICLE } from './hazards/icicles/icicleInfo';
import { BALL, BITE, COMBO, FIELD, type FieldDef, GRID, HELD, type GridDef, PADDLE, PLAYER } from './config';
import type { Campaign } from '../content/campaign';
import { extraTimeOf } from '../content/levels';
import { speedSteps, type WorldDef } from '../content/worlds';
import { clearBonus, emptyTally, type LevelTally } from './scoring';
import type { HazardSystem } from './hazards/hazards';
import { SnakeSystem } from './hazards/snakes/snakes';
import { IcicleSystem } from './hazards/icicles/icicles';
import { ScarabSystem } from './hazards/scarabs/scarabs';
import { WispSystem } from './hazards/wisps/wisps';
import { WormholeSystem } from './hazards/wormholes/wormholes';
import { KrakenSystem } from './hazards/kraken/kraken';
import { AmbienceClock } from './ambience/AmbienceClock';
import { HazardTriggers } from './hazards/HazardTriggers';
import {
  areaContour,
  clampToSpans,
  findPaddleLane,
  paddleIntervals,
  type BallArea,
  type Interval,
  type Point,
} from './arena/playAreas';
import { EventBus } from '../engine/core/EventBus';
import { clamp } from '../engine/core/math';
import { Pool } from '../engine/core/Pool';
import { Random } from '../engine/core/Random';
import { PolygonBoundary } from './arena/boundary';
import { BallPhysics } from './balls/BallPhysics';
import { BrickField } from './bricks/BrickField';
import { PowerUpSystem } from './powerups/PowerUpSystem';
import type { GameEvents } from './events';
import type { WorldContext } from './WorldContext';
import type { Ball, Brick, Drop, Laser, LossCause, Paddle, PowerUpKind, WorldPhase } from './types';

/** Per-step player intent. Sampled by the game loop, consumed by the simulation. */
export interface StepInput {
  /** Absolute paddle target (pointer / AI), or null when unused. */
  targetX: number | null;
  /** Keyboard axis in [-1, 1]; takes priority over targetX when non-zero. */
  axis: number;
  /** Launch / release, true for a single step. */
  action: boolean;
}

/**
 * The complete, renderer-agnostic game simulation.
 *
 * - Advances only through `step(dt, input)` with a fixed dt, so it is
 *   deterministic for a given seed and input stream.
 * - Owns every entity in preallocated pools, so the game logic creates no objects
 *   per step beyond event payloads (the engine may still box numbers, a few KB a
 *   step, which the collector takes in its stride).
 * - Communicates outward exclusively through `events`.
 *
 * World runs the level (loading, the paddle, scoring, lives and the outcome) and coordinates its systems,
 * each handed the WorldContext it works through: BallPhysics (balls), BrickField (bricks), PowerUpSystem
 * (drops, timed effects, lasers) and the hazard systems.
 */
export class World implements WorldContext {
  readonly events = new EventBus<GameEvents>();
  readonly paddle: Paddle = {
    x: 0,
    px: 0,
    y: PADDLE.y,
    width: PADDLE.width,
    vx: 0,
    shove: 0,
    tilt: 0,
    slide: 0,
    lean: 0,
    held: false,
    heldX: 0,
    heldGive: 0,
    steer: 0,
    hitTime: -10,
  };
  readonly balls = new Pool<Ball>(BALL.capacity, () => ({
    active: false,
    x: 0,
    y: 0,
    px: 0,
    py: 0,
    dx: 0,
    dy: 1,
    stuck: false,
    stuckOffset: 0,
    stuckTime: 0,
    away: false,
    fling: 0,
  }));

  /** The simulation's main random stream (launch angles, drops). */
  readonly rng = new Random(1);
  /** Hazards draw from their own stream, so adding enemies to a world never changes its power-up rolls. */
  private readonly hazardRng = new Random(2);
  /** As does the ambience, so giving a world ambience never changes its hazards or power-ups. */
  private readonly ambienceRng = new Random(3);

  readonly ballPhysics = new BallPhysics(this);
  readonly brickField = new BrickField(this, GRID);
  readonly powerUps = new PowerUpSystem(this);
  /** The current world's wall snakes (gameplay/hazards/snakes/snakes.ts); empty in worlds without any. */
  readonly snakes = new SnakeSystem(this.hazardRng, this.events);
  /** The current world's falling icicles (gameplay/hazards/icicles/icicles.ts); empty in worlds without any. */
  readonly icicles = new IcicleSystem(this.hazardRng, this.events);
  /** The current world's scarab nests and swarms (gameplay/hazards/scarabs/scarabs.ts); empty in worlds without any. */
  readonly scarabs = new ScarabSystem(this.hazardRng, this.events);
  /** The current world's will-o'-the-wisps (gameplay/hazards/wisps/wisps.ts); off in worlds without them. */
  readonly wisps = new WispSystem(this.hazardRng, this.events, this.brickField.bricks);
  /** The current world's wormholes (gameplay/hazards/wormholes/wormholes.ts); none in worlds without them. */
  readonly wormholes = new WormholeSystem(this.hazardRng, this.events, this.brickField.bricks);
  /** The current world's kraken (gameplay/hazards/kraken/kraken.ts); never seen in worlds without one. */
  readonly kraken = new KrakenSystem(this.hazardRng, this.events);
  /**
   * Every hazard system, loaded, reset and stepped alike (gameplay/hazards/hazards.ts). The order is part of
   * the simulation: they share hazardRng, so reordering changes every seeded run.
   */
  readonly hazardSystems: readonly HazardSystem[] = [
    this.snakes,
    this.icicles,
    this.scarabs,
    this.wisps,
    this.wormholes,
    this.kraken,
  ];
  /** When the current world's ambience pulses (gameplay/ambience/AmbienceClock.ts). */
  readonly ambience = new AmbienceClock(this.ambienceRng, this.events, (cue) => this.hazardTriggers.cue(cue));
  /** Sets off the hazards the current world cues on game events, such as its pulses (gameplay/hazards/HazardTriggers.ts). */
  readonly hazardTriggers = new HazardTriggers(this.hazardSystems);

  readonly bricks: readonly Brick[] = this.brickField.bricks;
  readonly drops: Pool<Drop> = this.powerUps.drops;
  readonly lasers: Pool<Laser> = this.powerUps.lasers;
  /** Remaining seconds for each timed power-up, indexed by PowerUpKind. */
  readonly effectTime = this.powerUps.effectTime;

  /** Seconds of Refrakt left (started by breaking a Prism brick; not a pickup). */
  refraktTime = 0;
  get refraktActive(): boolean {
    return this.refraktTime > 0;
  }

  shieldCharges = 0;
  /** The barrier runs along the paddle lane, at the paddle's lower edge. */
  get shieldY(): number {
    return this.paddle.y - PADDLE.halfH;
  }
  /** Lane spans describe paddle centres; add its half-width to recover the area edges. */
  get shieldLeft(): number {
    return this.paddleSpan[0] - PADDLE.expandedWidth / 2;
  }
  get shieldRight(): number {
    return this.paddleSpan[1] + PADDLE.expandedWidth / 2;
  }
  /** Below this, falling power-ups have left the arena (under both the drain and the paddle). */
  get lowerLimit(): number {
    return Math.min(this.boundary.bounds.bottom, this.paddle.y - PADDLE.halfH) - 0.9;
  }
  score = 0;
  lives: number = PLAYER.lives;
  /** Bricks broken in a row towards starting the combo (0 while it runs). */
  combo = 0;
  /** The combo is running: its clock is ticking and every brick broken adds to what it will pay. */
  comboActive = false;
  /** Seconds left on the running combo's clock (COMBO.seconds when it starts). */
  comboTime = 0;
  /** Bricks the running combo has broken. */
  comboBricks = 0;
  /** A combo just paid out: no run towards the next one until a ball comes back to the paddle or the last is lost. */
  comboWait = false;
  /** Combos completed on this level: each one after the first pays one times more. */
  combosDone = 0;
  /** Combos completed this game (the results screen shows it). */
  combosCompleted = 0;
  /** The points of the bricks the running combo has broken: it pays comboMultiplier times this. */
  private comboPot = 0;
  /** The payout the last ball's loss just forfeited, for the life lost with it (lifeLost's missedCombo). */
  private forfeited = 0;
  /** Best result since the last paddle return or serve, shared by all balls. */
  private returnResult: 'empty' | 'damaged' | 'broken' = 'empty';
  /** A life was lost on this level: no perfect bonus for it. */
  private lifeLostThisLevel = false;
  /** Where the current level's points came from so far (the rewards screen shows it once it is cleared). */
  readonly tally: LevelTally = emptyTally();
  levelIndex = 0;
  time = 0;
  /** Game seconds spent on the current level with a ball in play: waits for each launch, and stops once it is cleared. */
  levelTime = 0;
  /** Game seconds the current level may take: its time goal, and any time bought since (continueLevel). */
  timeLimit = 0;
  /** What the run had as the current level began, for restartLevel. */
  private levelStart = { score: 0, lives: 0, combosCompleted: 0 };
  phase: WorldPhase = 'serve';
  /** Attract mode: infinite lives, auto-launch, no score bonuses. */
  demo = false;

  /** The arena every world shares, for camera framing and effects. The walls are `boundary`. */
  readonly field: FieldDef = FIELD;
  /** Brick cell size and placement (every world shares it). */
  readonly grid: GridDef = GRID;
  /** What the ball bounces off: the current world's drawn ball area (gameplay/arena/boundary.ts). */
  boundary: PolygonBoundary;
  private boundaryArea: BallArea;
  /** The paddle lane's outline, and the stretch of it the paddle centre may travel. */
  private paddleContour: Point[] = [];
  private paddleSpan: Interval = [0, 0];
  /** The lane's spans for a paddle of `spansWidth` (see currentPaddleSpans); rebuilt only when the width changes. */
  private spans: Interval[] = [];
  private spansWidth = Number.NaN;
  /** The worlds and levels this game plays (see setCampaign). */
  private campaignValue: Campaign;
  /** The current level's world: its name and soundtrack. */
  private worldDefValue: WorldDef;
  private respawnTimer = 0;

  /** Seconds until the next serve, or zero outside the respawn sequence. */
  get respawnRemaining(): number {
    return this.phase === 'respawn' ? this.respawnTimer : 0;
  }

  constructor(campaign: Campaign) {
    this.campaignValue = campaign;
    this.worldDefValue = campaign.worldDefAt(0);
    this.boundaryArea = campaign.worlds[0].playAreas.ball;
    this.boundary = new PolygonBoundary(this.boundaryArea);
    // Only the last ball in play counts for the combo: spare balls (multiball) can be lost freely.
    this.events.on('ballLost', ({ remaining, x }) => {
      if (remaining === 0) this.loseCombo(x);
    });
  }

  // ---------------------------------------------------------------- lifecycle

  /** The worlds and levels this game plays. */
  get campaign(): Campaign {
    return this.campaignValue;
  }

  /**
   * Swaps in another campaign (the editor's live preview rebuilds its world on every change). Takes effect on
   * the next loadLevel/newGame.
   */
  setCampaign(campaign: Campaign): void {
    this.campaignValue = campaign;
  }

  /** The current level's world: its name and soundtrack. */
  get worldDef(): WorldDef {
    return this.worldDefValue;
  }

  get levelCount(): number {
    return this.campaignValue.levelCount;
  }

  /** Game seconds left to clear the level in. */
  get timeLeft(): number {
    return Math.max(0, this.timeLimit - this.levelTime);
  }

  /** The seconds that carrying on adds on this level once its time has run out (continueLevel). */
  get extraTime(): number {
    return extraTimeOf(this.campaignValue.stageOf(this.levelIndex));
  }

  /** The seconds the clock shows, and the time bonus pays for: rounded up, so it reads 0 only once the time is up. */
  get secondsLeft(): number {
    return Math.max(0, Math.ceil(this.timeLeft - 1e-6));
  }

  get bricksRemaining(): number {
    return this.brickField.remaining;
  }

  get bricksTotal(): number {
    return this.brickField.total;
  }

  get ballSpeed(): number {
    return this.ballPhysics.speed;
  }

  hasEffect(kind: PowerUpKind): boolean {
    return this.powerUps.has(kind);
  }

  /** The power-up kinds allowed to drop, or null when every kind is allowed (the default). */
  get loadout(): readonly PowerUpKind[] | null {
    return this.powerUps.loadout;
  }

  /**
   * Restricts which power-up kinds can drop (every drop source goes through maybeDrop). Drop chance and
   * caps are unchanged; only the pool of kinds is filtered. Pass null to allow every kind. The loadout
   * persists across levels until changed; the game sets it before each level starts.
   */
  setLoadout(kinds: readonly PowerUpKind[] | null): void {
    this.powerUps.setLoadout(kinds);
  }

  newGame(seed: number, startLevel = 0): void {
    this.rng.seed(seed);
    this.hazardRng.seed(seed ^ 0x5a17e);
    this.ambienceRng.seed(seed ^ 0x3e7a1);
    this.score = 0;
    this.lives = PLAYER.lives;
    this.time = 0;
    this.combosCompleted = 0;
    this.paddle.x = 0;
    this.paddle.px = 0;
    this.paddle.width = PADDLE.width;
    this.loadLevel(startLevel);
  }

  loadLevel(index: number): void {
    const campaign = this.campaignValue;
    const count = campaign.levelCount;
    const levelIndex = ((index % count) + count) % count;
    const def = campaign.level(levelIndex);
    const entry = campaign.worldAt(levelIndex);
    this.levelIndex = levelIndex;
    this.levelTime = 0;
    this.timeLimit = campaign.timeLimit(levelIndex);
    this.levelStart = { score: this.score, lives: this.lives, combosCompleted: this.combosCompleted };
    this.lifeLostThisLevel = false;
    Object.assign(this.tally, emptyTally());
    this.combosDone = 0;
    this.worldDefValue = entry.def;
    const areas = entry.playAreas;
    if (areas.ball !== this.boundaryArea) {
      this.boundaryArea = areas.ball;
      this.boundary = new PolygonBoundary(areas.ball);
    }
    this.paddleContour = areaContour(areas.paddle);
    const lane = findPaddleLane(areas.paddle, PADDLE.expandedWidth, PADDLE.halfH);
    this.paddle.y = lane.y;
    // Keep movement in one connected lane, never teleport across holes in a concave polygon.
    this.paddleSpan = lane.spans.reduce((best, span) => (span[1] - span[0] > best[1] - best[0] ? span : best));
    this.spansWidth = Number.NaN;
    this.paddle.x = this.paddle.px = clampToSpans(this.paddle.x, this.currentPaddleSpans());
    // The hazards reset as they load: resetting the last level's first would draw on the hazard stream for
    // hazards about to be replaced, so a seed would play differently depending on where the World had been.
    this.clearTransient(false);
    const stage = campaign.stageOf(levelIndex);
    const difficulty = stage / (entry.levels.length - 1);
    this.ambience.load(entry.ambience, difficulty);
    // Without ambience there are no pulses, so hazards cued by them keep their own timer.
    this.hazardTriggers.load(entry.ambience ? entry.hazardCues : undefined);
    for (const system of this.hazardSystems)
      system.load(entry.hazards, difficulty, this.boundary.bounds, this.boundary);
    this.brickField.load(campaign.levelCells(levelIndex), this.time);
    this.powerUps.startLevel(def.powerUpDrops);
    this.ballPhysics.startLevel(speedSteps(stage, entry.def.tier));
    this.phase = 'serve';
    this.ballPhysics.serve();
    this.events.emit('levelLoaded', { index: levelIndex, name: def.name });
  }

  /**
   * Starts the current level again, with the score it began with. Lives lost on it stay lost and any won on it go, so
   * running the clock out never pays.
   */
  restartLevel(): void {
    const { score, lives, combosCompleted } = this.levelStart;
    this.score = score;
    this.lives = Math.min(this.lives, lives);
    this.combosCompleted = combosCompleted;
    this.loadLevel(this.levelIndex);
  }

  /** Points scored on this level so far: what restartLevel takes back. */
  get levelPoints(): number {
    return this.score - this.levelStart.score;
  }

  /** The time ran out, and there is another life to spend on carrying on (continueLevel): any but the last. */
  get canContinue(): boolean {
    return this.phase === 'respawn' && this.timeLeft === 0 && this.lives > 1;
  }

  /**
   * After the time ran out: spends another life to carry on with the level as it stands, with extraTime more seconds.
   * False if it can't. (The way on without it is restartLevel.)
   */
  continueLevel(): boolean {
    if (!this.canContinue) return false;
    this.lives--;
    this.timeLimit = this.levelTime + this.extraTime;
    return true;
  }

  // --------------------------------------------------------------------- step

  step(dt: number, input: StepInput): void {
    if (this.phase === 'over') return;
    this.time += dt;
    if (this.phase === 'live') this.levelTime += dt;
    this.updateRefrakt(dt);
    this.updateCombo(dt);
    this.powerUps.updateEffects(dt);
    this.updatePaddle(dt, input);

    if (this.phase === 'respawn') {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.phase = 'serve';
        this.ballPhysics.serve();
        const ball = this.balls.items.find((b) => b.active);
        if (ball) this.events.emit('ballRespawned', { x: ball.x, y: ball.y });
      }
    }
    if (input.action) this.ballPhysics.launchStuck();

    this.brickField.update(dt);
    this.ballPhysics.update(dt);
    this.powerUps.updateLasers(dt);
    this.powerUps.updateDrops(dt);
    const live = this.phase === 'live';
    this.ambience.update(dt, live);
    for (const system of this.hazardSystems) {
      system.update(dt, this.paddle, this.balls.items, live);
    }
    this.checkCleared();
    this.checkTime();
  }

  private updateRefrakt(dt: number): void {
    if (this.refraktTime > 0) {
      this.refraktTime = Math.max(0, this.refraktTime - dt);
      if (this.refraktTime === 0) this.events.emit('refraktEnded', { cut: false });
    }
  }

  // ------------------------------------------------------------------- paddle

  private updatePaddle(dt: number, input: StepInput): void {
    const p = this.paddle;
    p.px = p.x;
    const targetWidth = this.powerUps.grants('widePaddle') ? PADDLE.expandedWidth : PADDLE.width;
    p.width += (targetWidth - p.width) * Math.min(1, dt * 10);
    // The easing never arrives on its own: snap the last sliver, so the lane spans stop being rebuilt.
    if (Math.abs(targetWidth - p.width) < 1e-3) p.width = targetWidth;

    if (p.tilt !== 0)
      p.tilt = p.tilt > 0 ? Math.max(0, p.tilt - dt / ICICLE.tiltTime) : Math.min(0, p.tilt + dt / ICICLE.tiltTime);
    // An icicle's shove, once the wobble has had a moment to start: quick at first, easing off. While it plays
    // out the pointer doesn't pull the paddle back (Game shifts its pointer target by the push instead); the
    // keyboard can still steer against it.
    const pushing = p.slide !== 0 && Math.abs(p.tilt) <= 1 - ICICLE.pushDelay / ICICLE.tiltTime;
    if (pushing) {
      const move = Math.abs(p.slide) < 0.02 ? p.slide : p.slide * Math.min(1, dt * ICICLE.pushRate);
      p.x += move;
      p.slide -= move;
    }
    const from = p.held ? p.heldX : p.x;
    p.steer = input.axis !== 0 ? from + clamp(input.axis, -1, 1) * HELD.key : (input.targetX ?? from);
    if (p.held) {
      // Held fast: it strains the way the player steers, and springs back.
      const strain = p.heldGive * Math.tanh((p.steer - p.heldX) / HELD.pull);
      p.x += (p.heldX + strain - p.x) * Math.min(1, dt * HELD.rate);
    } else if (p.shove !== 0) {
      // A snake bite's push overrides input until it has played out.
      const move = Math.abs(p.shove) < 0.02 ? p.shove : p.shove * Math.min(1, dt * BITE.rate);
      p.x += move;
      p.shove -= move;
    } else if (input.axis !== 0) {
      p.x += clamp(input.axis, -1, 1) * PADDLE.keySpeed * dt;
    } else if (input.targetX !== null && !pushing) {
      const maxMove = PADDLE.pointerSpeed * dt;
      p.x += clamp(input.targetX - p.x, -maxMove, maxMove);
    }
    p.x = clampToSpans(p.x, this.currentPaddleSpans());
    p.vx = (p.x - p.px) / dt;
  }

  /**
   * Where the paddle centre may be along its lane: the stretches of the lane a paddle of its current width fits
   * in, keeping only the connected one the paddle started in. The lane's height and shape are fixed for the
   * level, so this is rebuilt only when the width changes (while Expand animates).
   */
  private currentPaddleSpans(): Interval[] {
    if (this.paddle.width !== this.spansWidth) {
      this.spansWidth = this.paddle.width;
      const centre = (this.paddleSpan[0] + this.paddleSpan[1]) / 2;
      this.spans = paddleIntervals(this.paddleContour, this.paddle.y, this.paddle.width, PADDLE.halfH).filter(
        ([a, b]) => a <= centre && b >= centre,
      );
    }
    return this.spans;
  }

  // ------------------------------------------------------------ lives, score

  /** (A ball lost in the very step the time runs out counts as the time: only one life goes.) */
  loseLife(cause: LossCause = this.timeLeft > 0 ? 'ball' : 'time'): void {
    // What the combo was worth: forfeited a moment ago with the last ball, or still running if the life went another way.
    const missedCombo = this.comboActive ? this.comboValue : this.forfeited;
    this.forfeited = 0;
    this.resetCombo();
    this.lifeLostThisLevel = true;
    this.clearTransient();
    this.ambience.reset();
    if (!this.demo) this.lives--;
    this.events.emit('lifeLost', { cause, lives: this.lives, missedCombo: this.demo ? 0 : missedCombo });
    if (this.lives <= 0) {
      this.phase = 'over';
      this.events.emit('gameOver', { score: this.score });
    } else {
      this.phase = 'respawn';
      this.respawnTimer = PLAYER.respawnDelay;
    }
  }

  /** Clears everything that does not survive a life loss or a level change. */
  private clearTransient(resetHazards = true): void {
    this.balls.releaseAll();
    this.powerUps.clear();
    if (this.refraktTime > 0) {
      this.refraktTime = 0;
      this.events.emit('refraktEnded', { cut: true });
    }
    this.shieldCharges = 0;
    this.ballPhysics.clearBonus();
    // Its history is keyed by pooled ball objects and timed by `time`, which a new game sets back to 0.
    this.ballPhysics.trapGuard.reset();
    this.paddle.shove = 0;
    this.paddle.tilt = 0;
    this.paddle.slide = 0;
    this.paddle.lean = 0;
    this.paddle.held = false;
    this.paddle.hitTime = -10;
    if (resetHazards) for (const system of this.hazardSystems) system.reset();
    this.resetCombo();
    this.forfeited = 0;
  }

  /** What the next (or running) combo pays its bricks' points times: COMBO.payout, one more per combo done here. */
  get comboMultiplier(): number {
    return COMBO.payout + this.combosDone;
  }

  /** Clears the combo without a word: its run of breaks, and the combo itself if one was running. */
  private resetCombo(): void {
    this.returnResult = 'empty';
    this.combo = 0;
    this.comboWait = false;
    this.comboActive = false;
    this.comboTime = 0;
    this.comboBricks = 0;
    this.comboPot = 0;
  }

  /** The full amount at stake, including the base bonus even before the first combo hit. */
  private get comboValue(): number {
    return COMBO.bonus + this.comboMultiplier * this.comboPot;
  }

  /** Losing the last ball, or running out of time, forfeits the whole pending payout. Ordinary brick points were already scored. */
  private loseCombo(x: number): void {
    const bricks = this.comboBricks;
    const lost = this.comboValue;
    const active = this.comboActive;
    this.resetCombo();
    if (!active) return;
    this.forfeited = lost;
    this.events.emit('comboEnded', { lost, bricks, x });
  }

  /** Pay the current multiplier before advancing it for the next combo on this level. */
  private completeCombo(): void {
    const multiplier = this.comboMultiplier;
    const bricks = this.comboBricks;
    const bonus = this.comboValue;
    this.score += bonus;
    this.tally.comboPoints += bonus;
    this.combosDone++;
    this.combosCompleted++;
    this.resetCombo();
    this.comboWait = true;
    this.events.emit('comboCompleted', { bonus, multiplier, bricks });
  }

  /** Runs the combo's clock (only in play: it waits through a respawn) and pays the combo when it runs out. */
  private updateCombo(dt: number): void {
    if (!this.comboActive || this.phase !== 'live') return;
    const before = Math.ceil(this.comboTime);
    this.comboTime = Math.max(0, this.comboTime - dt);
    const left = Math.ceil(this.comboTime);
    if (left < before && left > 0 && left <= COMBO.countdown) this.events.emit('comboCountdown', { left });
    if (this.comboTime === 0) this.completeCombo();
  }

  /**
   * A brick worth `base` points broke at (x, y), by anything: it scores, and adds to the running combo or counts
   * towards starting one.
   */
  brickBroken(base: number, x: number, y: number): number {
    this.score += base;
    this.tally.bricks++;
    this.tally.brickPoints += base;
    this.returnResult = 'broken';
    if (this.comboActive) {
      this.comboBricks++;
      this.comboPot += base;
      this.events.emit('comboHit', { bricks: this.comboBricks, points: this.comboMultiplier * base, x, y });
    } else if (!this.comboWait && ++this.combo >= COMBO.start) {
      this.combo = 0;
      this.comboActive = true;
      this.comboTime = COMBO.seconds;
      this.comboBricks = 0;
      this.comboPot = 0;
      this.events.emit('comboStarted', { multiplier: this.comboMultiplier, x, y });
    }
    return base;
  }

  addPickupPoints(points: number): void {
    this.score += points;
    this.tally.pickups += points;
  }

  brickDamaged(): void {
    if (this.returnResult === 'empty') this.returnResult = 'damaged';
  }

  /** A crack saves the current pips for this return only. A break already earned its pip. */
  paddleReturn(): void {
    if (!this.comboActive && this.combo > 0) {
      if (this.returnResult === 'empty') this.combo = 0;
      else if (this.returnResult === 'damaged') this.events.emit('comboHeld', { x: this.paddle.x });
    }
    this.comboWait = false;
    this.returnResult = 'empty';
  }

  // ------------------------------------------------------------------ outcome

  /** Running out of time costs a life (the last brick going in the same step counts; the demo has no limit). */
  private checkTime(): void {
    if (this.demo || (this.phase !== 'serve' && this.phase !== 'live') || this.timeLeft > 0) return;
    const { x, y } = this.balls.items.find((ball) => ball.active) ?? this.paddle;
    this.events.emit('timeUp', { x, y });
    this.loseCombo(x);
    this.loseLife('time');
  }

  private checkCleared(): void {
    if (this.phase === 'cleared' || this.phase === 'over') return;
    if (this.bricksRemaining > 0) return;
    // Clearing the level is the running combo's end too: it pays before the clear bonus.
    if (this.comboActive) this.completeCombo();
    this.phase = 'cleared';
    const parts = clearBonus(this.brickField.total, this.secondsLeft, this.lifeLostThisLevel);
    const bonus = this.demo ? 0 : parts.total;
    this.score += bonus;
    this.events.emit('levelCleared', {
      index: this.levelIndex,
      bonus,
      parts,
      time: this.levelTime,
      tally: { ...this.tally },
    });
  }
}
