import { PADDLE, SNAKE } from '../../config';
import type { EventBus } from '../../../engine/core/EventBus';
import type { Random } from '../../../engine/core/Random';
import { overlapCircleAabb, type SweepHit } from '../../arena/collision';
import type { GameEvents } from '../../events';
import type {
  CueResponses,
  HazardDef,
  HazardResponse,
  HazardSystem,
  PaddleTint,
  SnakeDef,
  SnakesDef,
} from '../hazards';
import { SNAKE_DEFAULTS, SNAKE_RAMP_FLOOR, SNAKE_RAMP_WAIT, SNAKE_RAMP_WARN, type SnakeSettings } from './snakeInfo';
import type { Ball, Paddle } from '../../types';

export type SnakeState = 'idle' | 'warn' | 'strike' | 'hold' | 'retract';

export interface Snake {
  readonly def: SnakeDef;
  /** +1 for a den on the left wall (strikes towards +x), -1 for the right wall. */
  readonly facing: 1 | -1;
  state: SnakeState;
  /** Seconds left in the current state (idle: until the next attempt). */
  timer: number;
  /** Full length of the current state, for animation progress. */
  duration: number;
  /** Strike point, fixed when the warning begins. */
  targetX: number;
  targetY: number;
  /** Head position along den -> target: 0 at rest, 1 fully extended, negative while rearing. */
  ext: number;
  headX: number;
  headY: number;
  /** Head at the previous step, for render interpolation. */
  phx: number;
  phy: number;
  /** This strike has already bitten (one bite per strike). */
  bit: boolean;
  /**
   * How far in from off the scene it is, sliding along its body: 0 out of sight, 1 in its resting pose. Always 1
   * unless the world cues its snakes to slide in and out (see SnakeSystem.respond).
   */
  presence: number;
  /** Presence at the previous step, for render interpolation. */
  pPresence: number;
}

const easeOut = (t: number): number => 1 - (1 - t) * (1 - t);
const smooth = (t: number): number => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Runs a world's wall snakes. Owned by World; deterministic for a given seed.
 *
 * A world can tie them to its ambience cycle (hazardCues, HazardTriggers): 'slideIn' brings them in from off the
 * scene along their bodies, 'strike' lets them start striking (on their own timers, as usual), and 'slideOut' stops
 * new strikes and sends each back out once any strike under way is over. Cued to slide in, they start a level out
 * of sight; cued to strike, they only strike from that cue until they slide out (otherwise whenever they are in).
 */
export class SnakeSystem implements HazardSystem {
  readonly cueable = 'snakes' as const;
  /** What they do on the ambience cycle's cues (HazardTriggers). */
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
  readonly items: Snake[] = [];
  /** The world's snake settings (its `snakes` hazard entry over the defaults). */
  settings: SnakeSettings = { ...SNAKE_DEFAULTS };
  /** Where they are heading: in (true) or out of sight. */
  private wantIn = true;
  /** Whether they may strike now (always, unless a cue starts their strikes). */
  private striking = true;
  /** 0 on a world's first level, 1 on its tenth. */
  private difficulty = 0;
  private readonly hit: SweepHit = { t: 0, nx: 0, ny: 0 };
  /** A bite's shove is playing out on the paddle: it glows with the world's venom colour until it settles. */
  private biting = false;
  private readonly venom = { color: SNAKE_DEFAULTS.venomColor, glow: 1.8 };

  get paddleTint(): PaddleTint | null {
    if (!this.biting) return null;
    this.venom.color = this.settings.venomColor;
    return this.venom;
  }

  constructor(
    private readonly rng: Random,
    private readonly events: EventBus<GameEvents>,
  ) {}

  load(defs: readonly HazardDef[] | undefined, difficulty: number): void {
    this.difficulty = Math.min(1, Math.max(0, difficulty));
    this.items.length = 0;
    const tuned = defs?.find((d): d is SnakesDef => d.kind === 'snakes');
    const { kind: _kind, ...given } = tuned ?? { kind: 'snakes' };
    this.settings = { ...SNAKE_DEFAULTS, ...given };
    for (const def of defs ?? []) {
      if (def.kind !== 'snake') continue;
      this.items.push({
        def,
        facing: def.x < 0 ? 1 : -1,
        state: 'idle',
        timer: 0,
        duration: 0,
        targetX: def.x,
        targetY: def.y,
        ext: 0,
        headX: def.x,
        headY: def.y,
        phx: def.x,
        phy: def.y,
        bit: false,
        presence: 1,
        pPresence: 1,
      });
    }
    this.reset(true);
  }

  /**
   * Every snake back in its den with a fresh wait (level start, life lost). A new level starts them out of sight
   * if a cue slides them in; a lost life leaves them where the cycle has them (it holds until play resumes).
   */
  reset(firstOfLevel = false): void {
    this.biting = false;
    if (firstOfLevel) {
      this.wantIn = !this.cuedTo('slideIn');
      this.striking = !this.cuedTo('strike');
    }
    for (const h of this.items) {
      if (firstOfLevel) h.presence = h.pPresence = this.wantIn ? 1 : 0;
      h.state = 'idle';
      h.ext = 0;
      h.bit = false;
      h.headX = h.phx = h.def.x;
      h.headY = h.phy = h.def.y;
      h.timer = h.duration = (firstOfLevel ? this.settings.firstDelay : 0) + this.wait();
    }
  }

  private cuedTo(response: HazardResponse): boolean {
    return this.cued.has(response);
  }

  /** A cue came (HazardTriggers): slide in, start striking (sliding in first if out), or slide out. */
  respond(response: HazardResponse): void {
    if (response === 'slideIn') this.wantIn = true;
    else if (response === 'strike') {
      this.wantIn = true;
      if (!this.striking) {
        this.striking = true;
        // The first strike comes soon after the cue, not after a full wait.
        for (const h of this.items)
          if (h.state === 'idle') h.timer = h.duration = this.rng.range(SNAKE.firstStrike[0], SNAKE.firstStrike[1]);
      }
    } else if (response === 'slideOut') {
      this.wantIn = false;
      if (this.cuedTo('strike')) this.striking = false;
    }
  }

  /** Slides it towards where they are heading; one only leaves once its strike is over. */
  private slide(h: Snake, dt: number): void {
    h.pPresence = h.presence;
    const step = dt / this.settings.slide;
    if (this.wantIn) h.presence = Math.min(1, h.presence + step);
    else if (h.state === 'idle') h.presence = Math.max(0, h.presence - step);
  }

  /** A first-level time cut for this level: by `cut` on the tenth level at ramp 1, never below the floor. */
  private scaled(seconds: number, cut: number): number {
    return seconds * Math.max(SNAKE_RAMP_FLOOR, 1 - cut * this.difficulty * this.settings.ramp);
  }

  private wait(): number {
    const s = this.settings;
    return this.rng.range(this.scaled(s.waitMin, SNAKE_RAMP_WAIT), this.scaled(s.waitMax, SNAKE_RAMP_WAIT));
  }

  /** The bite's radius around the head: it grows with the drawn size, so it stays at the snout. */
  get headRadius(): number {
    return SNAKE.headRadius * this.settings.size;
  }

  /**
   * @param _balls Unused: snakes only bite the paddle (the parameter keeps the HazardSystem signature).
   * @param live true while the ball is in play: only then do waits count down and bites land. Strikes
   *             already under way still finish their animation otherwise.
   * @returns 0: snakes never score.
   */
  update(dt: number, paddle: Paddle, _balls: readonly Ball[], live: boolean): number {
    if (paddle.shove === 0) this.biting = false;
    for (const h of this.items) {
      h.phx = h.headX;
      h.phy = h.headY;
      this.slide(h, dt);
      if (h.state === 'idle') {
        // Only a snake fully in, and allowed to strike, counts down to its next strike.
        if (live && this.striking && h.presence >= 1) {
          h.timer -= dt;
          if (h.timer <= 0) this.tryStrike(h, paddle);
        }
      } else {
        h.timer -= dt;
        if (h.timer <= 0) this.advance(h);
      }
      this.place(h);
      if (live && !h.bit && (h.state === 'strike' || h.state === 'hold') && h.ext > 0.25) {
        if (
          overlapCircleAabb(
            h.headX,
            h.headY,
            this.headRadius,
            paddle.x,
            paddle.y,
            paddle.width / 2,
            PADDLE.halfH,
            this.hit,
          )
        ) {
          h.bit = true;
          this.biting = true;
          // Pushed towards the centre, away from the snake's wall, stopping at the centre.
          paddle.shove = -Math.sign(paddle.x) * Math.min(this.settings.shove, Math.abs(paddle.x));
          this.events.emit('paddleBitten', { x: h.headX, y: h.headY, volume: this.settings.volume });
        }
      }
    }
    return 0;
  }

  private tryStrike(h: Snake, paddle: Paddle): void {
    const busy = !this.settings.together && this.items.some((other) => other !== h && other.state !== 'idle');
    const ty = paddle.y + SNAKE.aimLift;
    const nearestX = Math.max(paddle.x - paddle.width / 2, Math.min(paddle.x + paddle.width / 2, h.def.x));
    const inReach = Math.hypot(nearestX - h.def.x, ty - h.def.y) <= h.def.reach + this.headRadius;
    if (busy || (!inReach && !this.rng.chance(this.settings.feint))) {
      h.timer = h.duration = this.rng.range(SNAKE.retry[0], SNAKE.retry[1]);
      return;
    }
    // Aim where the paddle is now; the strike never tracks it afterwards, so moving away always dodges.
    let dx = paddle.x - h.def.x;
    let dy = ty - h.def.y;
    // Never strike backwards into the wall.
    if (dx * h.facing < 0.5) dx = 0.5 * h.facing;
    const d = Math.hypot(dx, dy);
    if (d > h.def.reach) {
      dx *= h.def.reach / d;
      dy *= h.def.reach / d;
    }
    h.targetX = h.def.x + dx;
    h.targetY = h.def.y + dy;
    h.bit = false;
    this.enter(h, 'warn', this.scaled(this.settings.warn, SNAKE_RAMP_WARN));
    this.events.emit('snakeWarn', { x: h.def.x, y: h.def.y, volume: this.settings.volume });
  }

  private advance(h: Snake): void {
    switch (h.state) {
      case 'warn':
        this.enter(h, 'strike', SNAKE.strike);
        this.events.emit('snakeStrike', { x: h.def.x, y: h.def.y, volume: this.settings.volume });
        break;
      case 'strike':
        this.enter(h, 'hold', SNAKE.hold);
        break;
      case 'hold':
        this.enter(h, 'retract', SNAKE.retract);
        break;
      default:
        h.state = 'idle';
        h.timer = h.duration = this.wait();
    }
  }

  private enter(h: Snake, state: SnakeState, duration: number): void {
    h.state = state;
    h.timer = h.duration = duration;
  }

  /** Head position for the current state's progress. */
  private place(h: Snake): void {
    const p = h.duration > 0 ? Math.min(1, Math.max(0, 1 - h.timer / h.duration)) : 1;
    switch (h.state) {
      case 'idle':
        h.ext = 0;
        break;
      case 'warn':
        h.ext = -SNAKE.rear * easeOut(p);
        break;
      case 'strike':
        h.ext = lerp(-SNAKE.rear, 1, easeOut(p));
        break;
      case 'hold':
        h.ext = 1;
        break;
      case 'retract':
        h.ext = 1 - smooth(p);
        break;
    }
    h.headX = lerp(h.def.x, h.targetX, h.ext);
    h.headY = lerp(h.def.y, h.targetY, h.ext);
  }
}
