import { BALL, DROP, PADDLE, POWER_WARN, POWERUP_SCORE, SHIELD } from '../config';
import { clamp, lerp } from '../../engine/core/math';
import { Pool } from '../../engine/core/Pool';
import { BrickKind, POWERUP_KIND_COUNT, PowerUpKind, type Drop } from '../types';
import type { SweepHit } from '../arena/collision';
import type { WorldContext } from '../WorldContext';
import { PICKABLE_KINDS, POWERUPS, runLimit, type PowerUpFlag } from './powerUps';

/**
 * Power-ups in play: falling drops, pickup, the timers of timed kinds and their effects, and the player's
 * loadout. What each kind does lives in POWERUPS (powerups/powerUps.ts). Owned by World.
 */
export class PowerUpSystem {
  /** Remaining seconds for each timed power-up, indexed by PowerUpKind. */
  readonly effectTime = new Float32Array(POWERUP_KIND_COUNT);
  /** Hit points of bricks each piercing power-up can still smash, indexed by PowerUpKind. */
  readonly pierceHp = new Uint8Array(POWERUP_KIND_COUNT);
  readonly drops = new Pool<Drop>(DROP.capacity, () => ({
    active: false,
    kind: PowerUpKind.Multi,
    speed: DROP.speed,
    x: 0,
    y: 0,
    py: 0,
  }));
  /** Power-up kinds allowed to drop (1 = allowed), indexed by PowerUpKind; see setLoadout. */
  private readonly allowedKinds = new Uint8Array(POWERUP_KIND_COUNT);
  private loadoutKinds: readonly PowerUpKind[] | null = null;
  /** Power-ups the current level's bricks have released so far, of the scheduledDrops they will. */
  private dropsThisLevel = 0;
  /** Kinds that have dropped from the current level's bricks (1 = has): none does twice. Indexed by PowerUpKind. */
  private readonly droppedThisLevel = new Uint8Array(POWERUP_KIND_COUNT);
  /** How many of each kind have dropped from bricks this run (capped by runLimit), and had as the level began. */
  readonly runDrops = new Uint8Array(POWERUP_KIND_COUNT);
  private readonly runDropsAtStart = new Uint8Array(POWERUP_KIND_COUNT);
  /** Kinds may drop twice in a level and without limit: only for replaying recordings from before those rules. */
  unlimited = false;
  private scheduledDrops = 0;
  private eligibleTotal = 0;
  private eligibleBroken = 0;
  /** The level's own drops still to come, each once `at` eligible bricks are broken. */
  private levelDrops: { kind: PowerUpKind; at: number }[] = [];
  /** Those that have come, on this try at the level or one before it that ran out of time (see startLevel). */
  private spentDrops: PowerUpKind[] = [];
  private readonly ceiling: SweepHit = { t: 0, nx: 0, ny: 0 };

  constructor(private readonly world: WorldContext) {
    this.setLoadout(null);
  }

  has(kind: PowerUpKind): boolean {
    return this.effectTime[kind] > 0 || this.pierceHp[kind] > 0;
  }

  /** True while any running power-up grants `flag` (see PowerUpModifiers). */
  grants(flag: PowerUpFlag): boolean {
    for (let kind = 0; kind < POWERUP_KIND_COUNT; kind++) {
      if (this.has(kind) && POWERUPS[kind as PowerUpKind].modifiers?.[flag]) return true;
    }
    return false;
  }

  /** The product of every running power-up's ball speed scale (1 when none). */
  get ballSpeedScale(): number {
    let scale = 1;
    for (let kind = 0; kind < POWERUP_KIND_COUNT; kind++) {
      const full = POWERUPS[kind as PowerUpKind].modifiers?.ballSpeedScale;
      if (full !== undefined) scale *= lerp(1, full, clamp(this.effectTime[kind] / BALL.slowEase, 0, 1));
    }
    return scale;
  }

  /** The power-up kinds allowed to drop, or null when every pickable kind is allowed (the default). */
  get loadout(): readonly PowerUpKind[] | null {
    return this.loadoutKinds;
  }

  /** See World.setLoadout. */
  setLoadout(kinds: readonly PowerUpKind[] | null): void {
    if (kinds === null) {
      this.loadoutKinds = null;
      this.allowedKinds.fill(0);
      for (const k of PICKABLE_KINDS) this.allowedKinds[k] = 1;
      return;
    }
    if (kinds.length === 0) throw new Error('Power-up loadout must contain at least one kind');
    const seen = new Set<PowerUpKind>();
    for (const k of kinds) {
      if (!Number.isInteger(k) || k < 0 || k >= POWERUP_KIND_COUNT) throw new Error(`Unknown power-up kind ${k}`);
      if (seen.has(k)) throw new Error(`Duplicate power-up kind ${k} in loadout`);
      seen.add(k);
    }
    this.loadoutKinds = [...kinds];
    this.allowedKinds.fill(0);
    for (const k of kinds) this.allowedKinds[k] = 1;
  }

  /** How many more of `kind` can drop this run. */
  dropsLeft(kind: PowerUpKind): number {
    // (Attract mode plays level after level as one endless run.)
    if (this.unlimited || this.world.demo) return Infinity;
    return Math.max(0, runLimit(kind, this.world.runLevels) - this.runDrops[kind]);
  }

  /** A new run: nothing has dropped yet, but for what a saved one already had (`dropped`, indexed by PowerUpKind). */
  startRun(dropped: readonly number[] = []): void {
    this.runDrops.fill(0);
    this.runDrops.set(dropped);
  }

  /** Takes back what the level's bricks have dropped, for it to be tried again. */
  rewindLevel(): void {
    this.runDrops.set(this.runDropsAtStart);
  }

  /** Whether the current level's bricks can drop `kind` now. */
  private canDrop(kind: number): boolean {
    if (!this.allowedKinds[kind]) return false;
    return this.unlimited || (!this.droppedThisLevel[kind] && this.dropsLeft(kind) > 0);
  }

  /** The level's own drops that won't come again if it is tried again. */
  get spentLevelDrops(): readonly PowerUpKind[] {
    return this.spentDrops;
  }

  /**
   * Called after the formation loads. Losing a life clears effects but keeps this progress. `spent`: which of the
   * level's own drops came on an earlier try, and so don't on this one.
   */
  startLevel(
    scheduledDrops: number,
    levelDrops: readonly PowerUpKind[] = [],
    spent: readonly PowerUpKind[] = [],
  ): void {
    this.spentDrops = [...spent];
    this.dropsThisLevel = 0;
    this.droppedThisLevel.fill(0);
    this.runDropsAtStart.set(this.runDrops);
    this.scheduledDrops = scheduledDrops;
    this.eligibleBroken = 0;
    this.eligibleTotal = 0;
    // BrickField.destroy only calls maybeDrop for ordinary breakable bricks.
    for (const { alive, kind } of this.world.brickField.bricks) {
      if (alive && kind !== BrickKind.Steel && kind !== BrickKind.Explosive && kind !== BrickKind.Prism)
        this.eligibleTotal++;
    }
    this.levelDrops = levelDrops
      .filter((kind) => !spent.includes(kind))
      .map((kind) => {
        const share = lerp(DROP.levelFrom, DROP.levelTo, this.world.rng.next());
        return { kind, at: Math.max(1, Math.round(this.eligibleTotal * share)) };
      });
  }

  /** Ends every effect and clears drops (a life lost or a level change). */
  clear(): void {
    this.drops.releaseAll();
    this.effectTime.fill(0);
    this.pierceHp.fill(0);
  }

  /** Counts timed effects down, warning near the end and running each kind's expiry. */
  updateEffects(dt: number): void {
    const world = this.world;
    const effects = this.effectTime;
    for (let kind = 0; kind < effects.length; kind++) {
      if (effects[kind] <= 0) continue;
      const before = Math.ceil(effects[kind]);
      effects[kind] -= dt;
      const after = Math.ceil(effects[kind]);
      if (effects[kind] > 0 && after < before && after <= POWER_WARN) {
        world.events.emit('powerUpWarning', { kind: kind as PowerUpKind, left: after, x: world.paddle.x });
      }
      if (effects[kind] <= 0) {
        effects[kind] = 0;
        this.expire(kind);
      }
    }
  }

  /**
   * A ball struck a brick with `hp` hit points left: how many of them the running piercing power-up smashes (0 with
   * none running), used up from what it has left. At nothing left, it ends.
   */
  spendPierce(hp: number): number {
    const left = this.pierceHp;
    for (let kind = 0; kind < POWERUP_KIND_COUNT; kind++) {
      if (left[kind] === 0) continue;
      const spent = Math.min(hp, left[kind]);
      left[kind] -= spent;
      if (left[kind] === 0) this.expire(kind);
      return spent;
    }
    return 0;
  }

  /**
   * The barrier saved a ball: burns that save's share of its time, and returns the seconds left. A save that uses it
   * up is the end of it, told by `shieldHit` alone (it has its own sound), not as a timer running out.
   */
  spendShield(): number {
    const left = Math.max(0, this.effectTime[PowerUpKind.Shield] - SHIELD.saveCost);
    this.effectTime[PowerUpKind.Shield] = left;
    return left;
  }

  private expire(kind: PowerUpKind): void {
    this.world.events.emit('powerUpExpired', { kind, x: this.world.paddle.x });
    POWERUPS[kind].onExpire?.(this.world);
  }

  /** Starts a lasting kind's effect, or tops it back up to full. */
  start(kind: PowerUpKind): void {
    const { duration, pierceHp = 0 } = POWERUPS[kind];
    if (duration > 0) this.effectTime[kind] = duration;
    if (pierceHp > 0) this.pierceHp[kind] = pierceHp;
  }

  collect(kind: PowerUpKind, x: number, y: number): void {
    const def = POWERUPS[kind];
    this.start(kind);
    def.onCollect?.(this.world, x, y);
    this.world.addPickupPoints(POWERUP_SCORE);
    this.world.events.emit('powerUpCollected', { kind, x, y });
  }

  /** A brick broke at (x, y): maybe release a power-up from the loadout there, and any of the level's own now due from the top. */
  maybeDrop(x: number, y: number): void {
    if (this.world.phase === 'cleared') return;
    this.eligibleBroken++;
    this.dropFromLoadout(x, y);
    for (const { kind, at } of this.levelDrops) if (at === this.eligibleBroken) this.dropFromTop(kind);
  }

  /** Releases one of the level's own under the ceiling, to one side of the paddle's lane. */
  private dropFromTop(kind: PowerUpKind): void {
    const { rng, shieldLeft, shieldRight, paddle, boundary } = this.world;
    const roll = rng.next() * 2;
    const side = lerp(DROP.levelSideFrom, DROP.levelSideTo, roll % 1);
    const x = lerp(shieldLeft, shieldRight, roll < 1 ? side : 1 - side);
    const rise = boundary.bounds.top - paddle.y;
    boundary.sweep(x, paddle.y, 0, rise, DROP.halfW, this.ceiling, true);
    if (this.release(kind, x, paddle.y + rise * this.ceiling.t, DROP.levelSpeed)) this.spentDrops.push(kind);
  }

  private release(kind: PowerUpKind, x: number, y: number, speed: number = DROP.speed): boolean {
    const drop = this.drops.acquire();
    if (!drop) return false;
    drop.kind = kind;
    drop.speed = speed;
    drop.x = x;
    drop.y = drop.py = y;
    return true;
  }

  private dropFromLoadout(x: number, y: number): void {
    const world = this.world;
    let kinds = 0;
    for (let k = 0; k < POWERUP_KIND_COUNT; k++) if (this.canDrop(k)) kinds++;
    if (kinds === 0) return;
    // With fewer kinds to drop than scheduled, those there are take their places.
    const scheduled = this.unlimited ? this.scheduledDrops : Math.min(this.scheduledDrops, this.dropsThisLevel + kinds);
    // For example, two drops arrive at one-third and two-thirds of the eligible breaks.
    // A chain reaction may cross several thresholds while earlier drops are still in flight.
    if (this.dropsThisLevel >= scheduled) return;
    if (this.eligibleBroken * (scheduled + 1) < this.eligibleTotal * (this.dropsThisLevel + 1)) return;
    // Weighted pick among the loadout's kinds still to drop. No loadout is the same as one of every pickable kind.
    let total = 0;
    let kind = PowerUpKind.Multi;
    let first = true;
    for (let k = 0; k < POWERUP_KIND_COUNT; k++) {
      if (!this.canDrop(k)) continue;
      total += POWERUPS[k as PowerUpKind].weight;
      if (first) {
        kind = k as PowerUpKind;
        first = false;
      }
    }
    let roll = world.rng.next() * total;
    for (let k = 0; k < POWERUP_KIND_COUNT; k++) {
      if (!this.canDrop(k)) continue;
      roll -= POWERUPS[k as PowerUpKind].weight;
      if (roll <= 0) {
        kind = k as PowerUpKind;
        break;
      }
    }
    if (!this.release(kind, x, y)) return;
    this.dropsThisLevel++;
    this.droppedThisLevel[kind] = 1;
    this.runDrops[kind]++;
  }

  updateDrops(dt: number): void {
    const p = this.world.paddle;
    for (const drop of this.drops.items) {
      if (!drop.active) continue;
      drop.py = drop.y;
      drop.y -= drop.speed * dt;
      if (Math.abs(drop.x - p.x) < p.width / 2 + DROP.halfW && Math.abs(drop.y - p.y) < PADDLE.halfH + DROP.halfH) {
        this.drops.release(drop);
        this.collect(drop.kind, drop.x, drop.y);
      } else if (drop.y < this.world.lowerLimit) {
        this.drops.release(drop);
      }
    }
  }
}
