import { GRID, PADDLE } from '../../config';
import type { EventBus } from '../../../engine/core/EventBus';
import { smoothstep } from '../../../engine/core/math';
import type { Random } from '../../../engine/core/Random';
import type { ArenaBounds } from '../../arena/boundary';
import type { GameEvents } from '../../events';
import { BrickKind, type Ball, type Brick, type Paddle } from '../../types';
import type { CueResponses, HazardArea, HazardDef, HazardResponse, HazardSystem, WormholesDef } from '../hazards';
import {
  WORMHOLE_BODY,
  WORMHOLE_CLOSING,
  WORMHOLE_DEFAULTS,
  WORMHOLE_DESCENT,
  WORMHOLE_LINGER,
  WORMHOLE_OPENING,
  WORMHOLE_SPIT,
  WORMHOLE_TRAVEL,
  type WormholeSettings,
} from './wormholeInfo';

/** hidden: none out (perhaps with a ball inside); open: snapping open, then open; closing: shutting. */
export type WormholePhase = 'hidden' | 'open' | 'closing';

/** Random spots tried for an entrance under the bricks, then for either kind anywhere. */
const TRIES = 40;
/** Points round one checked against the walls. */
const RIM_POINTS = 12;
/** How far either side of the middle an entrance opens: where the ball crosses. */
const REACH = 11;
/** How high above the paddle a falling ball is when an entrance opens over it: time to see it and change aim. */
const FALLING: readonly [number, number] = [4, 12];
/** How far to either side of where that ball will land the entrance opens, and how far above the lowest it may. */
const ASIDE = 4;
const ABOVE = 3;
/** Seconds the next entrance waits for a ball to be falling before it opens anywhere. */
const PATIENCE = 1.5;
/** Spots that would do weighed up for each: the one nearest over the landing is used, so it is truly in the way. */
const CHOICES = 4;
/** The space left between an entrance's reach and the middle of a falling ball's path. */
const LANE = 0.4;

/**
 * Wormholes: while they are active, entrances snap open one at a time and shut again moments later. Each opens as a
 * ball falls towards the paddle, over where it will land but out of its way down: the player has until the ball lands to
 * change their aim and send it back round the entrance. (With no ball falling for a while, one opens anywhere the ball
 * crosses.) A ball that touches one is swallowed:
 * the entrance shuts, and a moment later an exit, unseen until then, opens at random somewhere in the ball area, spits
 * the ball out at the speed and heading it had, and shuts too. Only one is ever out at a time.
 *
 * To keep it fair, an entrance never opens close to a ball, no ball is spat out falling steeply (WORMHOLE_DESCENT),
 * and none opens on a brick, across a wall, near the paddle or in a pocket sealed by steel. A caught ball always comes
 * out, even if their active time ends meanwhile; while inside it is still in play (Ball.away).
 *
 * Owned by World, which steps it after the balls have moved; deterministic for a given seed. It draws nothing from the
 * shared hazard stream in a world without wormholes.
 */
export class WormholeSystem implements HazardSystem {
  readonly cueable = 'wormholes' as const;
  phase: WormholePhase = 'hidden';
  /** The one out (or last out): where it is, and whether it is an exit. */
  x = 0;
  y = 0;
  exit = false;
  /** How far open it is, 0-1. */
  aperture = 0;
  /** Entrances are coming and going. */
  active = false;
  /** The ball inside, if any. */
  carried: Ball | null = null;
  readonly settings: WormholeSettings = { ...WORMHOLE_DEFAULTS };

  private cueMap: CueResponses = {};
  private cued: ReadonlySet<HazardResponse> = new Set();
  private def: WormholesDef | null = null;
  private bounds: ArenaBounds = { left: -14, right: 14, top: 10, bottom: -10 };
  private area: HazardArea | null = null;
  private paddleY: number = PADDLE.y;
  /** Seconds in the current phase, and (hidden) until the next opens. */
  private age = 0;
  private gap = 0;
  /** On their own timer: until the next spell, and what is left of this one. */
  private wait = 0;
  private left = 0;
  /** Grid cells steel does not seal off (see findSealed), by row * cols + col. */
  private readonly reachable = new Uint8Array(GRID.cols * GRID.rows);
  private readonly queue: number[] = [];

  constructor(
    private readonly rng: Random,
    private readonly events: EventBus<GameEvents>,
    private readonly bricks: readonly Brick[] = [],
  ) {}

  /** What they do on the ambience cycle's cues (HazardTriggers): 'open' starts them, 'close' stops them. */
  get cues(): CueResponses {
    return this.cueMap;
  }

  set cues(cues: CueResponses) {
    this.cueMap = cues;
    this.cued = new Set(Object.values(cues));
  }

  get enabled(): boolean {
    return this.def !== null;
  }

  load(defs: readonly HazardDef[] | undefined, _difficulty: number, arena: ArenaBounds, area?: HazardArea): void {
    this.def = (defs?.find((d) => d.kind === 'wormholes') as WormholesDef | undefined) ?? null;
    this.bounds = arena;
    this.area = area ?? null;
    const { kind: _kind, ...own } = this.def ?? { kind: 'wormholes' as const };
    Object.assign(this.settings, WORMHOLE_DEFAULTS, own);
    this.reset();
  }

  /** All gone at once, and a fresh wait (level start, life lost). */
  reset(): void {
    if (this.carried) this.carried.away = false;
    this.carried = null;
    this.phase = 'hidden';
    this.active = false;
    this.aperture = this.age = this.gap = 0;
    this.wait = this.enabled ? this.rng.range(this.settings.everyMin, this.settings.everyMax) : 0;
  }

  respond(response: HazardResponse): void {
    if (!this.enabled) return;
    if (response === 'open') this.start();
    else if (response === 'close') this.stop();
  }

  private start(): void {
    this.active = true;
    this.left = this.settings.life;
    // The first comes at once.
    this.gap = 0;
  }

  /** No more entrances; one that is out shuts. A ball inside still comes out. */
  private stop(): void {
    this.active = false;
    if (this.phase === 'open' && !this.exit) this.vanish();
  }

  // ---------------------------------------------------------------- stepping

  update(dt: number, paddle: Paddle, balls: readonly Ball[], live: boolean): void {
    this.paddleY = paddle.y;
    if (!this.enabled) return;
    if (this.carried && !this.carried.active) this.carried = null;
    if (live) this.keepTime(dt);
    this.age += dt;

    if (this.phase === 'hidden') {
      if (this.carried) {
        if (this.age >= WORMHOLE_TRAVEL) this.openExit();
      } else if (this.active && live) {
        this.gap -= dt;
        if (this.gap <= 0 && !this.openOverPaddle(balls) && this.done(balls) && !this.openEntrance(balls)) this.rest();
      }
      return;
    }
    if (this.phase === 'closing') {
      this.aperture = Math.min(this.aperture, 1 - this.age / WORMHOLE_CLOSING);
      if (this.age < WORMHOLE_CLOSING) return;
      this.aperture = this.age = 0;
      this.phase = 'hidden';
      if (!this.carried) this.rest();
      return;
    }
    this.aperture = smoothstep(0, WORMHOLE_OPENING, this.age);
    if (this.exit) {
      if (this.carried && this.age >= WORMHOLE_OPENING + WORMHOLE_SPIT) this.spit(this.carried);
      if (this.age >= WORMHOLE_OPENING + WORMHOLE_SPIT + WORMHOLE_LINGER) this.vanish();
    } else if (live && this.aperture > 0.5 && this.swallow(balls)) this.vanish();
    else if (this.age >= WORMHOLE_OPENING + this.settings.stay) this.vanish();
  }

  /** Their own timer, for what no cue does: starting and stopping them. */
  private keepTime(dt: number): void {
    if (this.active) {
      if (this.cued.has('close')) return;
      this.left -= dt;
      if (this.left <= 0) this.stop();
    } else if (!this.cued.has('open')) {
      this.wait -= dt;
      if (this.wait > 0) return;
      this.wait = this.rng.range(this.settings.everyMin, this.settings.everyMax);
      this.start();
    }
  }

  /** Takes in the first ball touching the entrance. */
  private swallow(balls: readonly Ball[]): boolean {
    const reach = this.settings.size * WORMHOLE_BODY;
    for (const b of balls) {
      if (!b.active || b.stuck || b.away || Math.hypot(b.x - this.x, b.y - this.y) >= reach) continue;
      b.away = true;
      b.x = b.px = this.x;
      b.y = b.py = this.y;
      this.carried = b;
      this.events.emit('wormholeCatch', { x: this.x, y: this.y, volume: this.settings.volume });
      return true;
    }
    return false;
  }

  private spit(b: Ball): void {
    this.carried = null;
    b.away = false;
    // Both positions, so it is never drawn crossing the arena.
    b.x = b.px = this.x;
    b.y = b.py = this.y;
    if (b.dy < -WORMHOLE_DESCENT) {
      const side = Math.abs(b.dx) > 0.02 ? Math.sign(b.dx) : this.x > 0 ? -1 : 1;
      b.dy = -WORMHOLE_DESCENT;
      b.dx = side * Math.sqrt(1 - WORMHOLE_DESCENT * WORMHOLE_DESCENT);
    }
    this.events.emit('wormholeSpit', { x: this.x, y: this.y, dirX: b.dx, dirY: b.dy, volume: this.settings.volume });
  }

  /** None out for a moment. */
  private rest(): void {
    this.gap = this.rng.range(this.settings.gapMin, this.settings.gapMax);
  }

  private appear(x: number, y: number, exit: boolean): void {
    this.x = x;
    this.y = y;
    this.exit = exit;
    this.phase = 'open';
    this.age = this.aperture = 0;
    this.events.emit('wormholeAppear', { x, y, exit, volume: this.settings.volume });
  }

  private vanish(): void {
    this.phase = 'closing';
    this.age = 0;
    this.events.emit('wormholeVanish', { x: this.x, y: this.y, exit: this.exit, volume: this.settings.volume });
  }

  // --------------------------------------------------------------- placement

  /** Whether the wait for a falling ball is over: it has gone on long enough, or none is flying. */
  private done(balls: readonly Ball[]): boolean {
    return this.gap <= -PATIENCE || !balls.some((b) => b.active && !b.stuck && !b.away);
  }

  /** Opens an entrance over where a falling ball will land, clear of its way there. False: none falling, or no room. */
  private openOverPaddle(balls: readonly Ball[]): boolean {
    const { left, right, top } = this.bounds;
    const s = this.settings;
    const body = s.size * WORMHOLE_BODY;
    for (const ball of balls) {
      if (!ball.active || ball.stuck || ball.away || ball.dy >= 0) continue;
      const height = ball.y - this.paddleY;
      if (height < FALLING[0] || height > FALLING[1]) continue;
      // Where it lands, bouncing off a side wall on the way if it must.
      const slope = ball.dx / -ball.dy;
      let land = ball.x + slope * height;
      if (land < left) land = 2 * left - land;
      else if (land > right) land = 2 * right - land;
      this.findSealed();
      let found = 0;
      let bestX = 0;
      let bestY = 0;
      for (let n = 0; n < TRIES && found < CHOICES; n++) {
        const x = land + this.rng.range(-ASIDE, ASIDE);
        const y = this.floor + this.rng.range(0, Math.min(ABOVE, top - body - this.floor));
        if (this.nearBall(balls, x, y) || !this.fits(x, y, body)) continue;
        // Off the falling ball's path (straight, or as it comes off the wall), by its own width and a little more.
        const lean = Math.hypot(1, slope);
        const up = y - this.paddleY;
        const lane = Math.min(Math.abs(x - (ball.x + slope * (height - up))), Math.abs(x - (land - slope * up)));
        if (up < height + body && lane / lean < body + LANE) continue;
        if (!found++ || Math.abs(x - land) < Math.abs(bestX - land)) {
          bestX = x;
          bestY = y;
        }
      }
      if (!found) continue;
      this.appear(bestX, bestY, false);
      return true;
    }
    return false;
  }

  private nearBall(balls: readonly Ball[], x: number, y: number): boolean {
    return balls.some((b) => b.active && !b.away && Math.hypot(b.x - x, b.y - y) < this.settings.clear);
  }

  /** Opens an entrance clear of every ball: under the bricks, or anywhere there is room. False: nowhere for now. */
  private openEntrance(balls: readonly Ball[]): boolean {
    const b = this.bounds;
    const body = this.settings.size * WORMHOLE_BODY;
    const floor = this.floor;
    const roof = b.top - body;
    let lowest = Infinity;
    for (const brick of this.bricks) if (brick.alive) lowest = Math.min(lowest, brick.y - GRID.halfH);
    const under = Math.min(roof, Math.max(floor + 0.5, Math.min(lowest - body, floor + (roof - floor) / 2)));
    this.findSealed();
    for (let n = 0; n < TRIES * 2; n++) {
      const anywhere = n >= TRIES;
      const x = anywhere ? this.rng.range(b.left, b.right) : this.rng.range(-REACH, REACH);
      const y = this.rng.range(floor, anywhere ? roof : under);
      if (this.nearBall(balls, x, y) || !this.fits(x, y, body)) continue;
      this.appear(x, y, false);
      return true;
    }
    return false;
  }

  /** Opens the exit at random, anywhere in the ball area there is room (failing that, back where the ball went in). */
  private openExit(): void {
    const b = this.bounds;
    const body = this.settings.size * WORMHOLE_BODY;
    this.findSealed();
    for (let n = 0; n < TRIES * 3; n++) {
      const x = this.rng.range(b.left, b.right);
      const y = this.rng.range(this.floor, b.top - body);
      if (!this.fits(x, y, body)) continue;
      this.appear(x, y, true);
      return;
    }
    this.appear(this.x, this.y, true);
  }

  /** The lowest one may open: just above the paddle's safe zone. */
  private get floor(): number {
    return this.paddleY + PADDLE.halfH + this.settings.safeZone;
  }

  /** Whether a circle at (x, y) is clear of every brick, inside the walls and not sealed in by steel. */
  private fits(x: number, y: number, r: number): boolean {
    if (this.nearestBrick(x, y) < r) return false;
    if (this.area) {
      if (!this.area.contains(x, y)) return false;
      for (let k = 0; k < RIM_POINTS; k++) {
        const a = (k / RIM_POINTS) * Math.PI * 2;
        if (!this.area.contains(x + Math.cos(a) * r, y + Math.sin(a) * r)) return false;
      }
    } else {
      const b = this.bounds;
      if (x - r < b.left || x + r > b.right || y - r < b.bottom || y + r > b.top) return false;
    }
    const col = Math.round(x / GRID.cellW + (GRID.cols - 1) / 2);
    const row = Math.round((GRID.topY - y) / GRID.cellH);
    if (col < 0 || col >= GRID.cols || row < 0 || row >= GRID.rows) return true;
    return this.reachable[row * GRID.cols + col] === 1;
  }

  /** Distance from (x, y) to the nearest standing brick (Infinity: none). */
  private nearestBrick(x: number, y: number): number {
    let best = Infinity;
    for (const brick of this.bricks) {
      if (!brick.alive) continue;
      const dx = Math.max(0, Math.abs(x - brick.x) - GRID.halfW);
      const dy = Math.max(0, Math.abs(y - brick.y) - GRID.halfH);
      best = Math.min(best, Math.hypot(dx, dy));
    }
    return best;
  }

  /**
   * Marks the grid cells that can be reached from outside the grid without passing steel (every other brick can be
   * broken), so a ball is never sent somewhere it could be shut in for good.
   */
  private findSealed(): void {
    const { cols, rows } = GRID;
    const open = this.reachable;
    const STEEL = 2;
    open.fill(0);
    for (const brick of this.bricks)
      if (brick.alive && brick.kind === BrickKind.Steel) open[brick.row * cols + brick.col] = STEEL;
    const queue = this.queue;
    queue.length = 0;
    const visit = (col: number, row: number): void => {
      if (col < 0 || col >= cols || row < 0 || row >= rows) return;
      const i = row * cols + col;
      if (open[i] !== 0) return;
      open[i] = 1;
      queue.push(i);
    };
    for (let col = 0; col < cols; col++) {
      visit(col, 0);
      visit(col, rows - 1);
    }
    for (let row = 0; row < rows; row++) {
      visit(0, row);
      visit(cols - 1, row);
    }
    for (let q = 0; q < queue.length; q++) {
      const col = queue[q] % cols;
      const row = Math.floor(queue[q] / cols);
      visit(col - 1, row);
      visit(col + 1, row);
      visit(col, row - 1);
      visit(col, row + 1);
    }
  }
}
