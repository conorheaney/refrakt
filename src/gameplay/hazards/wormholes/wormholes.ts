import { inPlay } from '../../balls/inPlay';
import { BALL, GRID, PADDLE } from '../../config';
import type { EventBus } from '../../../engine/core/EventBus';
import { clamp, smoothstep } from '../../../engine/core/math';
import type { Random } from '../../../engine/core/Random';
import type { ArenaBounds } from '../../arena/boundary';
import type { GameEvents } from '../../events';
import { BrickKind, type Ball, type Brick, type Paddle } from '../../types';
import { CueSet, type HazardResponse } from '../hazardCues';
import type { HazardArea, HazardDef, HazardSystem, WormholesDef } from '../hazards';
import { WORMHOLE, WORMHOLE_CHALLENGE, WORMHOLE_DEFAULTS, type WormholeSettings } from './wormholeInfo';

/** hidden: none out (perhaps with a ball inside); open: snapping open, then open; closing: shutting. */
export type WormholePhase = 'hidden' | 'open' | 'closing';

/** An exit opens within this much of the lowest it may. */
const EXIT_BAND = 2.5;
/** With no room there (bricks low down), it may open this much lower. */
const EXIT_LOWER = 2.5;
/** Random spots tried for an exit. */
const TRIES = 120;
/** Points round one checked against the walls. */
const RIM_POINTS = 12;
/** How finely the way ahead of a ball is checked for bricks and walls (world units). */
const PATH_STEP = 0.4;

/**
 * Wormholes: while they are active, entrances snap open one at a time, without warning, straight ahead of a ball on
 * its way down (its shot has been played: they never cost the player a brick), and shut again moments later. The ball
 * is swallowed: the entrance shuts, and after a time nobody can guess an exit, unseen until then, opens below the
 * bricks, flings the ball out on its way down, faster than it went in, and shuts too. Only one is ever out at a time.
 *
 * An exit opens somewhere the player must hurry to but can reach in time (openExit); how far off grows by a
 * world's last level (WORMHOLE_CHALLENGE). A ball let out is not
 * taken again until it has been played back up. No ball is
 * spat out falling steeply (WORMHOLE.descent), and none opens on a brick, across a wall, near the paddle or in a pocket
 * sealed by steel. A caught ball always comes out, even if their active time ends meanwhile; while inside it is still
 * in play (Ball.away).
 *
 * Owned by World, which steps it after the balls have moved; deterministic for a given seed. It draws nothing from the
 * shared hazard stream in a world without wormholes.
 */
export class WormholeSystem implements HazardSystem {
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

  /** What they do on the ambience cycle's cues (HazardTriggers). */
  readonly cues = new CueSet('wormholes');
  private def: WormholesDef | null = null;
  private bounds: ArenaBounds = { left: -14, right: 14, top: 10, bottom: -10 };
  private area: HazardArea | null = null;
  private paddleY: number = PADDLE.y;
  private paddleX = 0;
  private difficulty = 0;
  /** Catches left in this spell. */
  private catches = 0;
  /** Balls let out and not yet back on their way up: none is taken twice in one fall. */
  private readonly falling = new Set<Ball>();
  /** How much faster than usual the ball inside will come out. */
  private flung = 0;
  /** How fast the ball inside was going. */
  private speed = 0;
  /** Seconds in the current phase, and (hidden) until the next opens. */
  private age = 0;
  /** Seconds the ball inside is gone before its exit opens. */
  private gone = 0;
  private gap = 0;
  /** On their own timer: until the next spell, and what is left of this one. */
  private wait = 0;
  private left = 0;
  /** Grid cells steel does not seal off (see findSealed), by row * cols + col. */
  private readonly reachable = new Uint8Array(GRID.cols * GRID.rows);
  /** Grid cells with a standing brick in them (see findStanding). */
  private readonly standing = new Uint8Array(GRID.cols * GRID.rows);
  private readonly queue: number[] = [];

  constructor(
    private readonly rng: Random,
    private readonly events: EventBus<GameEvents>,
    private readonly bricks: readonly Brick[] = [],
  ) {}

  get enabled(): boolean {
    return this.def !== null;
  }

  load(defs: readonly HazardDef[] | undefined, difficulty: number, arena: ArenaBounds, area?: HazardArea): void {
    this.def = (defs?.find((d) => d.kind === 'wormholes') as WormholesDef | undefined) ?? null;
    this.difficulty = clamp(difficulty, 0, 1);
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
    this.falling.clear();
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
    const { after, catchesMin, catchesMax, gapMin } = this.settings;
    this.catches = Math.floor(this.rng.range(catchesMin, catchesMax + 1)) + Math.round(this.challenge('more'));
    // The first comes soon after that, but nobody knows quite when.
    this.gap = after + this.rng.range(0, gapMin);
  }

  /** No more entrances. One that is out stays its time (it may have a ball in its line), and a ball inside still comes out. */
  private stop(): void {
    this.active = false;
  }

  // ---------------------------------------------------------------- stepping

  update(dt: number, paddle: Paddle, balls: readonly Ball[], live: boolean): void {
    this.paddleY = paddle.y;
    this.paddleX = paddle.x;
    if (!this.enabled) return;
    if (this.carried && !this.carried.active) this.carried = null;
    for (const b of this.falling) if (!b.active || b.dy > 0) this.falling.delete(b);
    if (live) this.keepTime(dt);
    this.age += dt;

    if (this.phase === 'hidden') {
      if (this.carried) {
        if (this.age >= this.gone) this.openExit();
      } else if (this.active && live) {
        this.gap -= dt;
        if (this.gap <= 0) this.openEntrance(dt, balls);
      }
      return;
    }
    if (this.phase === 'closing') {
      this.aperture = Math.min(this.aperture, 1 - this.age / WORMHOLE.closing);
      if (this.age < WORMHOLE.closing) return;
      this.aperture = this.age = 0;
      this.phase = 'hidden';
      if (!this.carried) this.rest();
      return;
    }
    this.aperture = smoothstep(0, WORMHOLE.opening, this.age);
    if (this.exit) {
      if (this.carried && this.age >= WORMHOLE.opening + WORMHOLE.spit) this.spit(this.carried);
      if (this.age >= WORMHOLE.opening + WORMHOLE.spit + WORMHOLE.linger) this.vanish();
    } else {
      if (live && this.aperture > 0.5 && this.swallow(dt, balls)) this.vanish();
      else if (this.age >= WORMHOLE.opening + this.settings.stay) this.vanish();
    }
  }

  /** Their own timer, for what no cue does: starting and stopping them. */
  private keepTime(dt: number): void {
    if (this.active) {
      if (this.cues.awaits('close')) return;
      this.left -= dt;
      if (this.left <= 0) this.stop();
    } else if (!this.cues.awaits('open')) {
      this.wait -= dt;
      if (this.wait > 0) return;
      this.wait = this.rng.range(this.settings.everyMin, this.settings.everyMax);
      this.start();
    }
  }

  /** Takes in the first ball touching the entrance on its way down. */
  private swallow(dt: number, balls: readonly Ball[]): boolean {
    const reach = this.settings.size * WORMHOLE.body;
    for (const b of balls) {
      if (!inPlay(b) || b.dy > 0 || this.falling.has(b) || Math.hypot(b.x - this.x, b.y - this.y) >= reach) continue;
      this.speed = Math.hypot(b.x - b.px, b.y - b.py) / dt / (1 + (b.fling ?? 0));
      b.away = true;
      b.x = b.px = this.x;
      b.y = b.py = this.y;
      this.carried = b;
      if (--this.catches <= 0) this.stop();
      this.gone = this.rng.range(this.settings.goneMin, this.settings.goneMax);
      const inside = WORMHOLE.closing + this.gone + WORMHOLE.opening + WORMHOLE.spit;
      this.events.emit('wormholeCatch', { x: this.x, y: this.y, inside, volume: this.settings.volume });
      return true;
    }
    return false;
  }

  private spit(b: Ball): void {
    this.carried = null;
    b.away = false;
    b.fling = this.flung;
    this.falling.add(b);
    // Both positions, so it is never drawn crossing the arena.
    b.x = b.px = this.x;
    b.y = b.py = this.y;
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

  /**
   * Opens an entrance straight ahead of a ball on its way down, `lead` seconds away (less if the paddle is nearer),
   * with nothing between them to turn it aside. When no ball has a clear way ahead just now it waits for one.
   */
  private openEntrance(dt: number, balls: readonly Ball[]): void {
    const body = this.settings.size * WORMHOLE.body;
    let found = false;
    let sealed = false;
    // With more than one in play, any of them may be next.
    const first = balls.length ? Math.floor(this.rng.range(0, balls.length)) : 0;
    for (let n = 0; n < balls.length; n++) {
      const ball = balls[(first + n) % balls.length];
      if (!inPlay(ball) || ball.dy >= 0 || this.falling.has(ball)) continue;
      const speed = Math.hypot(ball.x - ball.px, ball.y - ball.py) / dt;
      const closest = body + BALL.radius * 2;
      const ahead = Math.max(closest, Math.min(speed * this.settings.lead, (ball.y - this.floor) / -ball.dy));
      const x = ball.x + ball.dx * ahead;
      const y = ball.y + ball.dy * ahead;
      if (y < this.floor - 1e-6) continue;
      if (!found) this.findStanding();
      found = true;
      if (!this.clearAhead(ball, ahead)) continue;
      if (!sealed) this.findSealed();
      sealed = true;
      if (!this.fits(x, y, body)) continue;
      this.appear(x, y, false);
      return;
    }
  }

  /** Whether a ball will fly `ahead` straight on without meeting a brick or a wall. */
  private clearAhead(ball: { x: number; y: number; dx: number; dy: number }, ahead: number): boolean {
    for (let d = 0; d < ahead; d += PATH_STEP) {
      const x = ball.x + ball.dx * d;
      const y = ball.y + ball.dy * d;
      if (this.brickWithin(x, y, BALL.radius) || (this.area && !this.area.contains(x, y))) return false;
    }
    return true;
  }

  /** A WORMHOLE_CHALLENGE setting on this level. */
  private challenge(key: keyof typeof WORMHOLE_CHALLENGE): number {
    const [first, last] = WORMHOLE_CHALLENGE[key];
    return first + (last - first) * this.difficulty;
  }

  /** How much faster than usual a ball with this far to fall comes out: less if it would leave too little time. */
  private flungFor(fall: number): number {
    const most = fall / (this.speed * this.challenge('time')) - 1;
    return clamp(most, 0, this.settings.fling);
  }

  /**
   * Opens the exit at random, with a clear way down from it, so that the ball lands a real move away from the paddle but
   * never further than it can get to in time. With nowhere like that, the nearest to it there is; with no room at all,
   * back where the ball went in. Sets the heading the ball will come out with: always down.
   */
  private openExit(): void {
    const b = this.bounds;
    const ball = this.carried!;
    const body = this.settings.size * WORMHOLE.body;
    const top = this.paddleY + PADDLE.halfH + BALL.radius;
    const lowest = this.paddleY + this.challenge('height');
    const dy = -Math.min(Math.abs(ball.dy), WORMHOLE.descent);
    const across = Math.sqrt(1 - dy * dy);
    const best = { miss: Infinity, x: this.x, y: this.y, dx: ball.dx < 0 ? -across : across };
    this.findStanding();
    this.findSealed();
    for (let n = 0; n < TRIES && best.miss > 0; n++) {
      const x = this.rng.range(b.left, b.right);
      const y = this.rng.range(lowest - (n < TRIES / 2 ? 0 : EXIT_LOWER), lowest + EXIT_BAND);
      const dx = this.rng.chance(0.5) ? across : -across;
      const fall = (y - top) / -dy;
      const move = Math.abs(this.offWalls(x + dx * fall) - this.paddleX);
      const time =
        WORMHOLE.opening + WORMHOLE.spit + fall / (this.speed * (1 + this.flungFor(fall))) - WORMHOLE.reaction;
      const most = Math.min(this.challenge('far'), PADDLE.keySpeed * Math.max(0, time) * WORMHOLE.reach);
      const least = Math.min(this.challenge('near'), most);
      // Too far is far worse than too near.
      const miss = (move > most ? 100 + move - most : Math.max(0, least - move)) + Math.max(0, lowest - y);
      // Is there room, and a clear way down? Asked last: these go through every brick.
      if (miss >= best.miss || !this.fits(x, y, body) || !this.clearDown(x, y, dx, dy, fall)) continue;
      Object.assign(best, { miss, x, y, dx });
    }
    this.flung = this.flungFor((best.y - top) / -dy);
    ball.dx = best.dx;
    ball.dy = dy;
    this.appear(best.x, best.y, true);
  }

  /** Whether a ball let out here falls all the way without meeting a brick, bouncing off the side walls. */
  private clearDown(x: number, y: number, dx: number, dy: number, fall: number): boolean {
    for (let d = 0; d < fall; d += PATH_STEP) {
      const at = this.offWalls(x + dx * d);
      if (this.brickWithin(at, y + dy * d, BALL.radius)) return false;
    }
    return true;
  }

  /** Where a ball heading for `x` gets to, bouncing off the side walls as often as it takes. */
  private offWalls(x: number): number {
    const left = this.bounds.left + BALL.radius;
    const width = this.bounds.right - BALL.radius - left;
    const along = (((x - left) % (2 * width)) + 2 * width) % (2 * width);
    return left + (along > width ? 2 * width - along : along);
  }

  /** The lowest one may open: just above the paddle's safe zone. */
  private get floor(): number {
    return this.paddleY + PADDLE.halfH + this.settings.safeZone;
  }

  /** Whether a circle at (x, y) is clear of every brick, inside the walls and not sealed in by steel. */
  private fits(x: number, y: number, r: number): boolean {
    if (this.brickWithin(x, y, r)) return false;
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

  /** Marks the grid cells with a standing brick in them, for `brickWithin`. */
  private findStanding(): void {
    this.standing.fill(0);
    for (const brick of this.bricks) if (brick.alive) this.standing[brick.row * GRID.cols + brick.col] = 1;
  }

  /** Whether a standing brick (as last marked by findStanding) comes within `r` of (x, y). */
  private brickWithin(x: number, y: number, r: number): boolean {
    const { cols, rows, cellW, cellH, halfW, halfH, topY } = GRID;
    // Only the cells near enough to matter.
    const middle = (cols - 1) / 2;
    const firstCol = Math.max(0, Math.ceil((x - r - halfW) / cellW + middle));
    const lastCol = Math.min(cols - 1, Math.floor((x + r + halfW) / cellW + middle));
    const firstRow = Math.max(0, Math.ceil((topY - y - r - halfH) / cellH));
    const lastRow = Math.min(rows - 1, Math.floor((topY - y + r + halfH) / cellH));
    for (let row = firstRow; row <= lastRow; row++) {
      const dy = Math.max(0, Math.abs(y - (topY - row * cellH)) - halfH);
      for (let col = firstCol; col <= lastCol; col++) {
        if (!this.standing[row * cols + col]) continue;
        const dx = Math.max(0, Math.abs(x - (col - middle) * cellW) - halfW);
        if (dx * dx + dy * dy < r * r) return true;
      }
    }
    return false;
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
