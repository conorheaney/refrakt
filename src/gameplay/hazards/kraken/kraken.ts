import { BALL, PADDLE } from '../../config';
import type { EventBus } from '../../../engine/core/EventBus';
import { clamp, lerp } from '../../../engine/core/math';
import type { Random } from '../../../engine/core/Random';
import type { ArenaBounds } from '../../arena/boundary';
import type { GameEvents } from '../../events';
import type { Ball, Paddle } from '../../types';
import type { CueResponses, HazardDef, HazardResponse, HazardSystem, KrakenDef, PaddleTint } from '../hazards';
import { KRAKEN, KRAKEN_DEFAULTS, type KrakenSettings } from './krakenInfo';

/** calm: nowhere to be seen; stirring: it is coming; attacking: its tentacles come up one after another. */
export type KrakenPhase = 'calm' | 'stirring' | 'attacking';

/**
 * boil: the floor boils where it is coming; rise: bursting up; poise: reared over the lane; slam: coming down; lie:
 * down, having missed; grip: round the paddle; retreat: sinking away; recoil: wrenched off, flung back.
 */
export type TentacleState = 'boil' | 'rise' | 'poise' | 'slam' | 'lie' | 'grip' | 'retreat' | 'recoil';

export interface Tentacle {
  active: boolean;
  state: TentacleState;
  /** Where on the lane it comes up, and strikes. */
  x: number;
  /** Seconds left in this state, and how long the state lasts. */
  left: number;
  length: number;
  /** The state it was in when it began to go (retreat, recoil), for the view. */
  from: TentacleState;
  /** Counts up for each one that comes, so the view can tell a new one from the last. */
  id: number;
  /** A ball is against it now. */
  brushed: boolean;
}

/** States in which one stands or lies in the ball's way. */
const TOUCHABLE: ReadonlySet<TentacleState> = new Set(['rise', 'poise', 'slam', 'lie', 'grip']);

/**
 * The kraken: tentacles burst up through the floor behind the paddle's lane, rear, and slam down on it. Bubbles boil
 * up where one is coming, so there is time to be elsewhere. One that comes down on the paddle coils round it and holds
 * it still (Paddle.held) until its time is up; wrenching left and right frees it sooner. A ball flies through a
 * tentacle as if it were not there, and does nothing to it but make it shiver.
 *
 * Some come up where the paddle is heading and some beside where the ball will land, never right on it: the ball can
 * always be taken from the other side. While one has the paddle no other comes, and none strikes it for a moment after.
 *
 * Owned by World, which steps it after the balls have moved; deterministic for a given seed. It draws nothing from
 * the shared hazard stream in a world without a kraken.
 */
export class KrakenSystem implements HazardSystem {
  readonly cueable = 'kraken' as const;
  phase: KrakenPhase = 'calm';
  /** A fixed pool: `active` while there is anything of it to see. */
  readonly tentacles: readonly Tentacle[] = Array.from({ length: KRAKEN.most }, () => ({
    active: false,
    state: 'boil' as TentacleState,
    x: 0,
    left: 0,
    length: 1,
    from: 'boil' as TentacleState,
    id: 0,
    brushed: false,
  }));
  readonly settings: KrakenSettings = { ...KRAKEN_DEFAULTS };

  private cueMap: CueResponses = {};
  private cued: ReadonlySet<HazardResponse> = new Set();
  private def: KrakenDef | null = null;
  private difficulty = 0;
  private lane: readonly [number, number] = [0, 0];
  /** Until it stirs (calm), or what is left of the phase; and until the next tentacle. */
  private wait = 0;
  private next = 0;
  private mercy = 0;
  private count = 0;
  /** The player's steering while held: which way it last went, and how far. */
  private way = 0;
  /** Wrenches since it took hold. */
  private wrenches = 0;
  private furthest = 0;
  /** The paddle it last had hold of, to let go of it. */
  private paddle: Paddle | null = null;
  private readonly tint = { color: KRAKEN_DEFAULTS.glowColor, glow: 1.8 };

  constructor(
    private readonly rng: Random,
    private readonly events: EventBus<GameEvents>,
  ) {}

  /** What it does on the ambience cycle's cues (HazardTriggers): 'stir', then 'attack', then 'withdraw'. */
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

  /** The tentacle round the paddle, if one has it. */
  get gripping(): Tentacle | null {
    return this.tentacles.find((t) => t.active && t.state === 'grip') ?? null;
  }

  get paddleTint(): PaddleTint | null {
    if (!this.gripping) return null;
    this.tint.color = this.settings.glowColor;
    return this.tint;
  }

  load(defs: readonly HazardDef[] | undefined, difficulty: number, arena: ArenaBounds): void {
    this.def = (defs?.find((d) => d.kind === 'kraken') as KrakenDef | undefined) ?? null;
    this.difficulty = clamp(difficulty, 0, 1);
    this.lane = [arena.left + KRAKEN.edge, arena.right - KRAKEN.edge];
    const { kind: _kind, ...own } = this.def ?? { kind: 'kraken' as const };
    Object.assign(this.settings, KRAKEN_DEFAULTS, own);
    for (const t of this.tentacles) t.active = false;
    this.letGo();
    this.calm();
  }

  /** A life lost: what is out sinks away, and a fresh wait. An attack the cycle still has under way goes on. */
  reset(): void {
    this.withdrawAll();
    this.mercy = 0;
    if (this.enabled && !(this.cued.has('withdraw') && this.phase !== 'calm')) this.calm();
  }

  respond(response: HazardResponse): void {
    if (!this.enabled) return;
    if (response === 'stir') this.stir();
    else if (response === 'attack') this.attack();
    else if (response === 'withdraw') this.calm();
  }

  private calm(): void {
    this.phase = 'calm';
    this.wait = this.enabled ? this.rng.range(this.settings.everyMin, this.settings.everyMax) : 0;
  }

  private stir(): void {
    if (this.phase !== 'calm') return;
    this.phase = 'stirring';
    this.wait = KRAKEN.stir;
    this.events.emit('krakenStir', { volume: this.settings.volume });
  }

  private attack(): void {
    this.phase = 'attacking';
    this.wait = this.settings.life;
    this.next = KRAKEN.first;
  }

  update(dt: number, paddle: Paddle, balls: readonly Ball[], live: boolean): void {
    if (!this.enabled) return;
    this.paddle = paddle;
    if (live) {
      this.keepTime(dt);
      this.mercy = Math.max(0, this.mercy - dt);
      if (this.phase === 'attacking' && !this.gripping) {
        this.next -= dt;
        if (this.next <= 0) this.send(paddle, balls);
      }
    } else this.withdrawAll();
    for (const t of this.tentacles) {
      if (!t.active) continue;
      this.advance(t, dt, paddle);
      const brushed = live && t.active && TOUCHABLE.has(t.state) && this.touched(t, paddle, balls);
      if (brushed && !t.brushed) this.events.emit('krakenBrushed', { x: t.x, volume: this.settings.volume });
      t.brushed = brushed;
    }
  }

  /** Its own timer, for whatever no cue does. */
  private keepTime(dt: number): void {
    if (this.phase === 'calm') {
      if (this.cued.has('stir') || this.cued.has('attack')) return;
      this.wait -= dt;
      if (this.wait <= 0) this.stir();
      return;
    }
    if (this.cued.has(this.phase === 'stirring' ? 'attack' : 'withdraw')) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    if (this.phase === 'stirring') this.attack();
    else this.calm();
  }

  // ------------------------------------------------------------- where they come

  private send(paddle: Paddle, balls: readonly Ball[]): void {
    this.next = lerp(this.settings.gapFirst, this.settings.gapLast, this.difficulty) * this.rng.range(0.85, 1.15);
    const free = this.tentacles.find((t) => !t.active);
    const x = this.aim(paddle, balls);
    if (!free || x === null) {
      // No room just now: it looks again shortly.
      this.next = KRAKEN.again;
      return;
    }
    free.active = true;
    free.x = x;
    free.id = ++this.count;
    const { warnFirst, warnLast, volume } = this.settings;
    this.enter(free, 'boil', lerp(warnFirst, warnLast, this.difficulty));
    this.events.emit('krakenBoil', { x, time: free.length, volume });
  }

  /** Where the next should come up, or null when others are in the way. */
  private aim(paddle: Paddle, balls: readonly Ball[]): number | null {
    const [left, right] = this.lane;
    const landing = this.landing(paddle, balls);
    const cunning = this.rng.chance(KRAKEN.cunning);
    const side = this.rng.chance(0.5) ? 1 : -1;
    const beside = this.rng.range(KRAKEN.beside[0], KRAKEN.beside[1]);
    let spots: number[];
    if (landing !== null && cunning) spots = [landing + side * beside, landing - side * beside];
    else {
      const heading = paddle.x + clamp(paddle.vx * 0.25, -3, 3) + side * (beside - KRAKEN.beside[0]) * 0.6;
      // Not right where the ball is about to land.
      spots = landing !== null && Math.abs(heading - landing) < KRAKEN.beside[0] ? [] : [heading];
      if (landing !== null) spots.push(landing + side * beside, landing - side * beside);
    }
    for (const spot of spots) {
      const x = clamp(spot, left, right);
      if (landing !== null && Math.abs(x - landing) < KRAKEN.beside[0] - 0.01) continue;
      if (this.tentacles.every((t) => !t.active || Math.abs(t.x - x) >= KRAKEN.apart)) return x;
    }
    return null;
  }

  /** Where the lowest ball on its way down will reach the paddle, bouncing off the sides as it goes (null: none is). */
  private landing(paddle: Paddle, balls: readonly Ball[]): number | null {
    let low: Ball | null = null;
    for (const b of balls) if (b.active && !b.stuck && !b.away && b.dy < 0 && (!low || b.y < low.y)) low = b;
    if (!low) return null;
    const [a, b] = [this.lane[0] - KRAKEN.edge + BALL.radius, this.lane[1] + KRAKEN.edge - BALL.radius];
    const fall = Math.max(0, low.y - (paddle.y + PADDLE.halfH + BALL.radius));
    const span = 2 * (b - a);
    const along = (((low.x + (low.dx / -low.dy) * fall - a) % span) + span) % span;
    return a + (along > span / 2 ? span - along : along);
  }

  // ---------------------------------------------------------------- what they do

  private enter(t: Tentacle, state: TentacleState, seconds: number): void {
    t.from = t.state;
    t.state = state;
    t.left = t.length = seconds;
  }

  private advance(t: Tentacle, dt: number, paddle: Paddle): void {
    const { volume } = this.settings;
    if (t.state === 'grip') this.wrestle(t, paddle);
    t.left -= dt;
    // Down, and in the way: the paddle can still run into it.
    if (t.state === 'lie' && this.catches(t, paddle)) this.grab(t, paddle);
    if (t.left > 0) return;
    switch (t.state) {
      case 'boil':
        this.enter(t, 'rise', KRAKEN.rise);
        this.events.emit('krakenBurst', { x: t.x, volume });
        break;
      case 'rise':
        this.enter(t, 'poise', KRAKEN.poise);
        break;
      case 'poise':
        this.enter(t, 'slam', KRAKEN.slam);
        break;
      case 'slam': {
        const caught = this.catches(t, paddle);
        this.events.emit('krakenSlam', { x: t.x, caught, volume });
        if (caught) this.grab(t, paddle);
        else this.enter(t, 'lie', KRAKEN.lie);
        break;
      }
      case 'grip': {
        // Wrenched off, it is flung back lashing; otherwise it tires and slides away.
        const forced = this.wrenches >= KRAKEN.forced;
        this.release(t, forced);
        if (forced) this.enter(t, 'recoil', KRAKEN.recoil);
        else this.enter(t, 'retreat', KRAKEN.retreat);
        break;
      }
      case 'lie':
        this.enter(t, 'retreat', KRAKEN.retreat);
        break;
      default:
        t.active = false;
    }
  }

  private catches(t: Tentacle, paddle: Paddle): boolean {
    if (this.mercy > 0 || this.gripping) return false;
    return Math.abs(t.x - paddle.x) < paddle.width / 2 + KRAKEN.reach;
  }

  private grab(t: Tentacle, paddle: Paddle): void {
    // Round the paddle, not past its end.
    const half = Math.max(0, paddle.width / 2 - 0.9);
    t.x = clamp(t.x, paddle.x - half, paddle.x + half);
    this.enter(t, 'grip', this.settings.hold);
    paddle.held = true;
    paddle.heldX = paddle.x;
    paddle.heldGive = KRAKEN.give[0];
    this.way = this.wrenches = 0;
    this.furthest = paddle.steer;
    this.events.emit('krakenGrab', { x: t.x, volume: this.settings.volume });
    // One at a time: the rest leave it be.
    for (const other of this.tentacles) if (other !== t) this.sendBack(other);
  }

  /** Each time the player's steering turns back the other way it loses some of its hold. */
  private wrestle(t: Tentacle, paddle: Paddle): void {
    const steer = paddle.steer;
    paddle.heldGive = lerp(KRAKEN.give[0], KRAKEN.give[1], this.loose(t));
    if (this.way !== 0 && (steer - this.furthest) * this.way > 0) this.furthest = steer;
    const back = steer - this.furthest;
    if (Math.abs(back) < KRAKEN.turn) return;
    this.way = Math.sign(back);
    this.furthest = steer;
    t.left -= this.settings.wrench;
    this.wrenches++;
    this.events.emit('krakenWrench', { x: t.x, way: this.way, loose: this.loose(t), volume: this.settings.volume });
  }

  /** How far its hold has gone: 0 just caught, 1 letting go. */
  private loose(t: Tentacle): number {
    return clamp(1 - t.left / t.length, 0, 1);
  }

  private release(t: Tentacle, forced: boolean): void {
    this.letGo();
    this.mercy = KRAKEN.mercy;
    this.events.emit('krakenRelease', { x: t.x, forced, volume: this.settings.volume });
  }

  private letGo(): void {
    if (this.paddle) this.paddle.held = false;
  }

  private sendBack(t: Tentacle): void {
    if (!t.active || t.state === 'retreat' || t.state === 'recoil') return;
    if (t.state === 'boil') t.active = false;
    else this.enter(t, 'retreat', KRAKEN.retreat);
  }

  private withdrawAll(): void {
    this.letGo();
    for (const t of this.tentacles) this.sendBack(t);
  }

  // ------------------------------------------------------------------- the ball

  /** Whether a ball touches it, standing (or lying) over its place on the lane. */
  private touched(t: Tentacle, paddle: Paddle, balls: readonly Ball[]): boolean {
    const floor = paddle.y - PADDLE.halfH;
    const up = t.state === 'rise' ? 1 - t.left / t.length : 1;
    const down = t.state === 'lie' || t.state === 'grip' || t.state === 'slam';
    const top = floor + (down ? KRAKEN.lying : KRAKEN.height * up);
    const reach = KRAKEN.reach + BALL.radius;
    return balls.some((b) => {
      if (!b.active || b.stuck || b.away) return false;
      const dx = b.x - t.x;
      const dy = Math.max(0, b.y - top);
      return dx * dx + dy * dy < reach * reach;
    });
  }
}
