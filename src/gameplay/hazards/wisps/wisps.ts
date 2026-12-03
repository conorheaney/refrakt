import { BALL, GRID, PADDLE } from '../../config';
import type { EventBus } from '../../../engine/core/EventBus';
import type { Random } from '../../../engine/core/Random';
import type { ArenaBounds } from '../../arena/boundary';
import type { GameEvents } from '../../events';
import type { Ball, Brick, Paddle } from '../../types';
import type { CueResponses, HazardArea, HazardDef, HazardResponse, HazardSystem, WispsDef } from '../hazards';
import {
  MAX_WISPS,
  WISP_DEFAULTS,
  WISP_DEPTH,
  WISP_DISSOLVE,
  WISP_FAR,
  WISP_FIRST_DELAY,
  WISP_NEAR,
  WISP_MATERIALISE,
  WISP_STROKE_RATE,
  WISP_STROKE_SURGE,
  type WispSettings,
} from './wispInfo';

export interface Wisp {
  active: boolean;
  x: number;
  y: number;
  /** How far into the scene it is: 0 at the play, down to -WISP_DEPTH × depth roaming behind it. */
  z: number;
  /** Position at the previous step, for render interpolation. */
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds since it began to materialise. */
  age: number;
  /** Seconds it stays once materialised (then it dissolves over WISP_DISSOLVE). */
  life: number;
  /** Its own phase for the drift and the drawn flame (0-1000). */
  seed: number;
  /** How far it has come into being: 0 to 1 as it materialises, back to 0 as it dissolves. Scales its pull. */
  presence: number;
  /** How hard it is pulling on a ball right now, 0-1, eased (the view brightens it and sheds more motes). */
  influence: number;
  /** Past its life and dissolving. */
  dissolving: boolean;
  /**
   * Where it is in its swimming stroke (radians, growing): it surges on as sin(stroke) peaks (WISP_STROKE_SURGE);
   * the view times its bell's contraction and its tails' swish to it.
   */
  stroke: number;
}

/** Below this distance from a wisp's heart its pull eases off, so a ball passing straight through never flips. */
const CORE = 0.6;
/** Over this height above the safe zone the pull fades in, rather than switching on at a line. */
const SAFE_FADE = 1.5;
/** Kept this far inside the ball area's bounds, and apart from each other when they arrive. */
const MARGIN = 1.6;
const APART = 3.8;
/** The band wisps float in (see band): how far below the lowest bricks it reaches and how far up into them. */
const BAND_BELOW = 4.5;
const BAND_ABOVE = 0.6;
const BAND_MIN_HEIGHT = 3;
const BAND_MIN_WIDTH = 10;
/** How quickly a wisp's drift eases towards where its wander points (1/s), and its glow towards the pull it feels. */
const STEER = 1.2;
const FEEL_RISE = 10;
const FEEL_FALL = 2.5;
/** Pulls weaker than this (radians/second) are too faint to announce. */
const FELT = 0.05;

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Will-o'-the-wisps: spirits that drift through the play in waves and bend the ball's path towards them. They
 * are never solid and never touch the paddle; each pulls only on the ball, harder the closer it passes (a smooth
 * falloff, zero at the edge of its reach), by turning its direction: the ball's speed is World's and never
 * changes. A wisp may turn a ball at most `maxDeflection` in one pass through its field and only so fast, so a
 * ball can never be held in orbit or jerked about, and nothing pulls within `safeZone` of the paddle, where the
 * player needs the ball's path to be honest.
 *
 * They float in a band just beneath the lowest bricks still standing, following it up as the bricks are broken,
 * where the ball crosses on every trip to and from them.
 *
 * Self-contained: any world can have them (WispsDef in its hazards; a world with a debug override can have them
 * too, alongside its own hazard), and they know nothing of its scenery, ambience or other hazards. Owned by World,
 * which steps it with every other HazardSystem after the balls have moved; deterministic for a given seed.
 */
export class WispSystem implements HazardSystem {
  readonly cueable = 'wisps' as const;
  /**
   * What they do on the ambience cycle's cues (HazardTriggers). Appearing on one, waves keep no timer of their own;
   * dissolving on one, they stay out until then instead of for their lifetime.
   */
  get cues(): CueResponses {
    return this.cueMap;
  }

  set cues(cues: CueResponses) {
    this.cueMap = cues;
    this.cued = new Set(Object.values(cues));
  }

  private cueMap: CueResponses = {};
  /** Every response its cues ask for, worked out once when they are set (looked up every step). */
  private cued: ReadonlySet<HazardResponse> = new Set();
  readonly items: Wisp[] = Array.from({ length: MAX_WISPS }, () => ({
    active: false,
    x: 0,
    y: 0,
    z: 0,
    px: 0,
    py: 0,
    pz: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    life: 0,
    seed: 0,
    presence: 0,
    influence: 0,
    dissolving: false,
    stroke: 0,
  }));
  /** The settings in force: the world's (or the defaults), with any debug override on top. Read by the view. */
  readonly settings: WispSettings = { ...WISP_DEFAULTS };
  /**
   * Debug (app/WispDebugPanel.ts): settings laid over the world's, and wisps forced on in a world without
   * them. Both survive level loads until cleared.
   */
  private override: Partial<WispSettings> = {};
  private forced = false;
  /** The world's own wisp settings for this level, or null when it has none. */
  private def: WispsDef | null = null;
  private difficulty = 0;
  private bounds: ArenaBounds = { left: -14, right: 14, top: 10, bottom: -10 };
  private area: HazardArea | null = null;
  /** The paddle's height when last stepped, for where wisps may roam. */
  private paddleY: number = PADDLE.y;
  /** Until the next wave may come, and how long none have been out. */
  private wait = 0;
  private emptyFor = 0;
  /**
   * Per wisp and ball (wisp * BALL.capacity + ball): how far that wisp has turned that ball in its current pass,
   * and whether the ball is in its field (to announce the first pull of a pass).
   */
  private readonly turned = new Float32Array(MAX_WISPS * BALL.capacity);
  private readonly inField = new Uint8Array(MAX_WISPS * BALL.capacity);
  /** Each wisp's strongest pull this step, 0-1. */
  private readonly felt = new Float32Array(MAX_WISPS);
  private time = 0;

  /**
   * `bricks`: the level's bricks (World's BrickField), read only to find where the remaining ones end, so the wisps
   * float just beneath them. Without it they float in the middle of the ball area.
   */
  constructor(
    private readonly rng: Random,
    private readonly events: EventBus<GameEvents>,
    private readonly bricks: readonly Brick[] = [],
  ) {}

  /** True when this level has wisps (the world's, or forced on for debugging). */
  get enabled(): boolean {
    return this.def !== null || this.forced;
  }

  get activeCount(): number {
    let n = 0;
    for (const w of this.items) if (w.active) n++;
    return n;
  }

  load(defs: readonly HazardDef[] | undefined, difficulty: number, arena: ArenaBounds, area?: HazardArea): void {
    this.def = (defs?.find((d) => d.kind === 'wisps') as WispsDef | undefined) ?? null;
    this.difficulty = Math.min(1, Math.max(0, difficulty));
    this.bounds = arena;
    this.area = area ?? null;
    // The drift clock starts again with each level, so a seed replays the same on a World that played before.
    this.time = 0;
    this.applySettings();
    this.reset(true);
  }

  /** Every wisp gone at once (no dissolve), and a fresh wait (level start, life lost). */
  reset(firstOfLevel = false): void {
    for (const w of this.items) {
      w.active = false;
      w.presence = w.influence = 0;
    }
    this.turned.fill(0);
    this.inField.fill(0);
    this.emptyFor = this.settings.cooldown;
    this.wait = (firstOfLevel ? WISP_FIRST_DELAY : 0) + this.interval();
  }

  /**
   * A cue came (HazardTriggers): 'appear' brings a wave now (unless one is out); 'dissolve' sends every wisp out
   * away, dissolving.
   */
  respond(response: HazardResponse): void {
    if (response === 'appear') {
      if (this.enabled && this.activeCount === 0) this.spawnWave();
    } else if (response === 'dissolve') this.dismissAll();
  }

  /** Waves come on a cue, not their own timer. */
  private get cuedToAppear(): boolean {
    return this.cued.has('appear');
  }

  /** They stay out until a cue dissolves them, not for their lifetime. */
  private get heldUntilCue(): boolean {
    return this.cued.has('dissolve');
  }

  // ------------------------------------------------------------------ debug

  /** Lays `settings` over the world's (an empty object clears the override). */
  setOverride(settings: Partial<WispSettings>): void {
    this.override = { ...settings };
    this.applySettings();
  }

  get overrides(): Readonly<Partial<WispSettings>> {
    return this.override;
  }

  /** Forces wisps on in any world (alongside its own hazard), or back to the world's choice. */
  setForced(on: boolean): void {
    if (on === this.forced) return;
    this.forced = on;
    if (!this.enabled) this.reset();
  }

  get isForced(): boolean {
    return this.forced;
  }

  /** Brings out one wisp now, at (x, y) or somewhere free; false when none could be (all out, or wisps off). */
  spawnOne(x?: number, y?: number): boolean {
    if (!this.enabled) return false;
    const w = this.items.find((item) => !item.active);
    if (!w) return false;
    this.start(w, true, x, y);
    return true;
  }

  /** A whole wave now (as the timer would bring). */
  spawnWave(): number {
    if (!this.enabled) return 0;
    let n = this.waveSize();
    let first = true;
    let made = 0;
    for (const w of this.items) {
      if (n <= 0) break;
      if (w.active) continue;
      this.start(w, first);
      first = false;
      n--;
      made++;
    }
    return made;
  }

  /** Every wisp out starts to dissolve (or, `now`, is simply gone). */
  dismissAll(now = false): void {
    for (const w of this.items) {
      if (!w.active) continue;
      if (now) {
        w.active = false;
        w.presence = w.influence = 0;
      } else this.dissolve(w);
    }
  }

  // ---------------------------------------------------------------- stepping

  update(dt: number, paddle: Paddle, balls: readonly Ball[], live: boolean): number {
    this.time += dt;
    this.paddleY = paddle.y;
    if (!this.enabled) {
      if (this.activeCount) this.reset();
      return 0;
    }
    const s = this.settings;
    let anyOut = false;
    if (this.activeCount) this.updateBand();
    for (let k = 0; k < this.items.length; k++) {
      const w = this.items[k];
      if (!w.active) continue;
      anyOut = true;
      w.px = w.x;
      w.py = w.y;
      w.pz = w.z;
      w.age += dt;
      if (!w.dissolving && !this.heldUntilCue && w.age >= WISP_MATERIALISE + w.life) this.dissolve(w);
      if (w.dissolving) {
        w.presence = 1 - smoothstep(0, WISP_DISSOLVE, w.age - WISP_MATERIALISE - w.life);
        if (w.presence <= 0) {
          w.active = false;
          w.influence = 0;
          this.forget(k);
          continue;
        }
      } else w.presence = smoothstep(0, WISP_MATERIALISE, w.age);
      this.drift(w, dt, s);
    }

    this.felt.fill(0);
    if (live && anyOut) this.pull(dt, paddle, balls, s);
    for (let k = 0; k < this.items.length; k++) {
      const w = this.items[k];
      if (!w.active) continue;
      const target = this.felt[k];
      const rate = target > w.influence ? FEEL_RISE : FEEL_FALL;
      w.influence += (target - w.influence) * Math.min(1, dt * rate);
    }

    // Waves keep their own timer (unless a cue brings them), counting only while the ball is in play.
    if (live && !this.cuedToAppear) {
      this.wait -= dt;
      this.emptyFor = this.activeCount ? 0 : this.emptyFor + dt;
      if (this.wait <= 0 && this.emptyFor >= s.cooldown) {
        this.spawnWave();
        this.wait = this.interval();
      }
    }
    return 0;
  }

  /**
   * Turns each ball's direction towards the wisps it passes near. The turn rate is strength × falloff ×
   * presence, falling smoothly to zero at the field's edge, easing off at the very heart and below the safe
   * zone, never more than `maxDeflection` per pass, and never so far that the ball runs flat (BALL.minVertical).
   */
  private pull(dt: number, paddle: Paddle, balls: readonly Ball[], s: WispSettings): void {
    const r = s.radius;
    const r2 = r * r;
    const strength = this.scaled(s.strength, 0.4);
    const safeY = paddle.y + PADDLE.halfH + s.safeZone;
    for (let i = 0; i < balls.length && i < BALL.capacity; i++) {
      const b = balls[i];
      if (!b.active || b.stuck) {
        for (let k = 0; k < MAX_WISPS; k++)
          this.turned[k * BALL.capacity + i] = this.inField[k * BALL.capacity + i] = 0;
        continue;
      }
      const safe = smoothstep(safeY, safeY + SAFE_FADE, b.y);
      for (let k = 0; k < this.items.length; k++) {
        const w = this.items[k];
        const slot = k * BALL.capacity + i;
        if (!w.active) continue;
        const ox = w.x - b.x;
        const oy = w.y - b.y;
        const d2 = ox * ox + oy * oy;
        if (d2 >= r2) {
          // Out of the field: its next pass starts afresh.
          this.turned[slot] = 0;
          this.inField[slot] = 0;
          continue;
        }
        if (safe <= 0) continue;
        const d = Math.sqrt(d2);
        const q = d2 / r2;
        const falloff = (1 - q) * (1 - q);
        // Deep in the scene it is only seen there, behind the play: its pull fades out with distance.
        const near = 1 - smoothstep(WISP_NEAR, WISP_FAR, -w.z);
        if (near <= 0) continue;
        const rate = strength * falloff * smoothstep(0, CORE, d) * w.presence * safe * near;
        // Sine of the angle from the ball's heading to the wisp: positive when the wisp is to its left. Scaled
        // so the turn is proportional near dead ahead (no twitching about the line) and full off to the side.
        const cross = (b.dx * oy - b.dy * ox) / Math.max(d, 1e-6);
        const left = s.maxDeflection - this.turned[slot];
        let turn = rate * Math.max(-1, Math.min(1, cross * 2)) * dt;
        if (turn > left) turn = left;
        else if (turn < -left) turn = -left;
        if (turn === 0) continue;
        const c = Math.cos(turn);
        const sn = Math.sin(turn);
        const nx = b.dx * c - b.dy * sn;
        const ny = b.dx * sn + b.dy * c;
        // Never bend the ball into a flat rally (BallPhysics keeps the same floor on bounces).
        if (Math.abs(ny) < BALL.minVertical && Math.abs(ny) < Math.abs(b.dy)) continue;
        b.dx = nx;
        b.dy = ny;
        this.turned[slot] += Math.abs(turn);
        const feel = strength > 0 ? rate / strength : 0;
        if (feel > this.felt[k]) this.felt[k] = feel;
        if (!this.inField[slot] && rate > FELT) {
          this.inField[slot] = 1;
          this.events.emit('wispPull', { x: w.x, y: w.y, volume: s.volume });
        }
      }
    }
  }

  /**
   * Floats about its own wandering anchor in the band under the bricks (see band): the anchor sweeps the band in
   * slow, unrelated sines of the wisp's own phase, so each wisp roams the whole width and rises and sinks through the
   * band's height without ever repeating; the wisp is drawn after it on a soft spring (never faster than about
   * twice its drift speed), bobs gently, flutters with turbulence and keeps its distance from the others. Eased,
   * so it never changes course abruptly.
   */
  private drift(w: Wisp, dt: number, s: WispSettings): void {
    const t = this.time;
    const p = w.seed;
    const tb = s.turbulence;
    const band = this.band;
    const cx = (band.left + band.right) / 2;
    const cy = (band.bottom + band.top) / 2;
    const hw = (band.right - band.left) / 2;
    const hh = (band.top - band.bottom) / 2;
    // Slow enough that, at drift speed 1, the anchor crosses the band in about 15-25 s.
    const pace = Math.max(0.15, s.speed) / Math.max(4, hw);
    const ax = cx + hw * (0.75 * Math.sin(t * pace * 1.0 + p) + 0.25 * Math.sin(t * pace * 2.3 + p * 2.1));
    const ay = cy + hh * (0.7 * Math.sin(t * pace * 1.7 + p * 3.3) + 0.3 * Math.sin(t * pace * 3.9 + p * 1.3));
    let tx = (ax - w.x) * 0.55;
    let ty = (ay - w.y) * 0.55;
    // A gentle bob and, with turbulence, a restless flutter.
    ty += Math.sin(t * 1.3 + p) * 0.35 * Math.max(0.3, s.speed);
    tx += Math.sin(t * (1.7 + tb * 2.2) + p * 4.1) * tb * 0.8;
    ty += Math.sin(t * (2.3 + tb * 2.9) + p * 5.7) * tb * 0.6;
    // Wisps keep apart.
    for (const other of this.items) {
      if (other === w || !other.active) continue;
      const ox = w.x - other.x;
      const oy = w.y - other.y;
      const d = Math.hypot(ox, oy);
      if (d < APART && d > 1e-4) {
        tx += (ox / d) * (APART - d) * 2;
        ty += (oy / d) * (APART - d) * 2;
      }
    }
    const most = Math.max(0.3, s.speed) * 2;
    const len = Math.hypot(tx, ty);
    if (len > most) {
      tx *= most / len;
      ty *= most / len;
    }
    // Out of the walls' shape (a concave ball area): back towards the band's middle.
    if (this.area && !this.area.contains(w.x, w.y)) {
      const bx = cx - w.x;
      const by = cy - w.y;
      const l = Math.hypot(bx, by) || 1;
      tx += (bx / l) * most;
      ty += (by / l) * most;
    }
    const k = Math.min(1, dt * STEER);
    w.vx += (tx - w.vx) * k;
    w.vy += (ty - w.vy) * k;
    // Into the scene and back: drifting out of the play for a while now and then (about a third of the time far
    // back), on a slow wave of its own; coming out of the depths as it arrives and sinking back as it dissolves.
    const deepest = WISP_DEPTH * s.depth;
    const wave = 0.5 + 0.5 * Math.sin(t * pace * 0.8 + p * 1.7) * Math.cos(t * pace * 0.31 + p * 0.6);
    let az = -deepest * smoothstep(0.42, 0.85, wave);
    if (w.dissolving) az = -deepest * 0.6;
    let tz = (az - w.z) * 0.45;
    const deepMost = most * 2.5;
    if (Math.abs(tz) > deepMost) tz = Math.sign(tz) * deepMost;
    w.vz += (tz - w.vz) * k;
    // Swimming: it surges on with each stroke and eases between them, going as far on average.
    w.stroke = (w.stroke + dt * WISP_STROKE_RATE * (1 + 0.35 * w.influence)) % (Math.PI * 2000);
    const surge = 1 + WISP_STROKE_SURGE * Math.sin(w.stroke);
    w.x += w.vx * dt * surge;
    w.y += w.vy * dt * surge;
    w.z = Math.min(0, Math.max(-deepest, w.z + w.vz * dt * surge));
    // Kept in the arena and out of the safe zone, wherever the band has gone.
    const floor = this.floorY();
    w.x = Math.min(this.bounds.right - MARGIN, Math.max(this.bounds.left + MARGIN, w.x));
    w.y = Math.min(this.bounds.top - MARGIN, Math.max(floor, w.y));
  }

  /**
   * Where the wisps float: a band just under the lowest bricks still standing (BAND_BELOW below to BAND_ABOVE up
   * into the last row), across the span the remaining bricks cover and a little beyond, so they haunt the gap the
   * ball crosses on its way to and from the bricks. Follows the bricks as they are broken; never into the paddle's
   * safe zone. Worked out once per step.
   */
  private readonly band = { left: 0, right: 0, top: 0, bottom: 0 };

  private updateBand(): void {
    const b = this.bounds;
    const band = this.band;
    let lowest = Infinity;
    let minX = Infinity;
    let maxX = -Infinity;
    for (const brick of this.bricks) {
      if (!brick.alive) continue;
      lowest = Math.min(lowest, brick.y - GRID.halfH);
      minX = Math.min(minX, brick.x - GRID.halfW);
      maxX = Math.max(maxX, brick.x + GRID.halfW);
    }
    const floor = this.floorY();
    const roof = b.top - MARGIN;
    if (lowest === Infinity) {
      lowest = (floor + roof) / 2 + BAND_BELOW / 2;
      minX = b.left;
      maxX = b.right;
    }
    band.top = Math.min(roof, lowest + BAND_ABOVE);
    band.bottom = Math.max(floor, lowest - BAND_BELOW);
    if (band.top - band.bottom < BAND_MIN_HEIGHT) {
      band.top = Math.min(roof, band.bottom + BAND_MIN_HEIGHT);
      band.bottom = Math.max(floor, band.top - BAND_MIN_HEIGHT);
    }
    const mid = (minX + maxX) / 2;
    const half = Math.max(BAND_MIN_WIDTH / 2, (maxX - minX) / 2 + 1.5);
    band.left = Math.max(b.left + MARGIN, mid - half);
    band.right = Math.min(b.right - MARGIN, mid + half);
  }

  /** The lowest a wisp may float: just above the paddle's safe zone. */
  private floorY(): number {
    return Math.min(this.bounds.top - MARGIN, this.paddleY + PADDLE.halfH + this.settings.safeZone + SAFE_FADE + 0.5);
  }

  private start(w: Wisp, announce: boolean, x?: number, y?: number): void {
    this.updateBand();
    const box = this.band;
    let bx = x ?? 0;
    let by = y ?? 0;
    if (x === undefined || y === undefined) {
      // The roomiest of a few random spots in the band under the bricks: farthest from the other wisps.
      let best = -1;
      for (let attempt = 0; attempt < 12; attempt++) {
        const cx = this.rng.range(box.left, box.right);
        const cy = this.rng.range(box.bottom, box.top);
        if (this.area && !this.area.contains(cx, cy)) continue;
        let room = APART * 4;
        for (const other of this.items)
          if (other.active && other !== w) room = Math.min(room, Math.hypot(other.x - cx, other.y - cy));
        if (room > best) {
          best = room;
          bx = cx;
          by = cy;
        }
        if (room >= APART * 4) break;
      }
      if (best < 0) {
        bx = (box.left + box.right) / 2;
        by = (box.bottom + box.top) / 2;
      }
    }
    const k = this.items.indexOf(w);
    this.forget(k);
    w.active = true;
    w.x = w.px = bx;
    w.y = w.py = by;
    // It comes up out of the depths of the scene (or appears at the play, without depth roaming).
    w.z = w.pz = -WISP_DEPTH * this.settings.depth * 0.6;
    w.vx = w.vy = w.vz = 0;
    w.age = 0;
    w.life = this.settings.life * this.rng.range(0.8, 1.2);
    w.seed = this.rng.range(0, 1000);
    w.stroke = w.seed % (Math.PI * 2);
    w.presence = 0;
    w.influence = 0;
    w.dissolving = false;
    this.emptyFor = 0;
    this.events.emit('wispArrive', { x: bx, y: by, wave: announce, volume: this.settings.volume });
  }

  private dissolve(w: Wisp): void {
    if (w.dissolving) return;
    w.dissolving = true;
    // Dissolving from wherever it has got to, even part-way through materialising.
    w.age = WISP_MATERIALISE + w.life + (1 - w.presence) * WISP_DISSOLVE * 0.5;
    this.events.emit('wispDissolve', { x: w.x, y: w.y, volume: this.settings.volume });
  }

  /** Clears what wisp `k` remembered of each ball's pass. */
  private forget(k: number): void {
    this.turned.fill(0, k * BALL.capacity, (k + 1) * BALL.capacity);
    this.inField.fill(0, k * BALL.capacity, (k + 1) * BALL.capacity);
  }

  private applySettings(): void {
    const { kind: _kind, ...own } = this.def ?? { kind: 'wisps' as const };
    Object.assign(this.settings, WISP_DEFAULTS, own, this.override);
    if (this.settings.countMin > this.settings.countMax) this.settings.countMin = this.settings.countMax;
    if (this.settings.everyMin > this.settings.everyMax) this.settings.everyMin = this.settings.everyMax;
  }

  /** How far into the world's ramp this level is, scaled by `ramp` (0-2). */
  private get ramp(): number {
    return this.difficulty * this.settings.ramp;
  }

  /** `value` raised by up to `gain` of itself over the ramp. */
  private scaled(value: number, gain: number): number {
    return value * (1 + gain * this.ramp);
  }

  private interval(): number {
    const s = this.settings;
    const quicker = 1 - 0.3 * Math.min(1.5, this.ramp);
    return this.rng.range(s.everyMin, s.everyMax) * quicker;
  }

  /** Early levels draw from the lower part of countMin-countMax; by the tenth the whole span. */
  private waveSize(): number {
    const s = this.settings;
    const top = s.countMin + Math.round((s.countMax - s.countMin) * Math.min(1, 0.5 + 0.5 * this.ramp));
    return Math.min(MAX_WISPS, s.countMin + this.rng.int(top - s.countMin + 1));
  }
}
