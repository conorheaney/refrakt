import { BALL, DROP, PADDLE, POWER_WARN, POWERUP_SCORE, SHIELD } from '../config';
import { clamp, lerp } from '../../engine/core/math';
import { Pool } from '../../engine/core/Pool';
import { BrickKind, POWERUP_KIND_COUNT, PowerUpKind, type Drop } from '../types';
import type { WorldContext } from '../WorldContext';
import { POWERUPS, type PowerUpFlag } from './powerUps';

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
    x: 0,
    y: 0,
    py: 0,
  }));
  /** Power-up kinds allowed to drop (1 = allowed), indexed by PowerUpKind; see setLoadout. */
  private readonly allowedKinds = new Uint8Array(POWERUP_KIND_COUNT).fill(1);
  private loadoutKinds: readonly PowerUpKind[] | null = null;
  /** Power-ups released so far in the current level (capped by DROP.maxPerLevel). */
  private dropsThisLevel = 0;
  private scheduledDrops?: number;
  private eligibleTotal = 0;
  private eligibleBroken = 0;

  constructor(private readonly world: WorldContext) {}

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

  /** The power-up kinds allowed to drop, or null when every kind is allowed (the default). */
  get loadout(): readonly PowerUpKind[] | null {
    return this.loadoutKinds;
  }

  /** See World.setLoadout. */
  setLoadout(kinds: readonly PowerUpKind[] | null): void {
    if (kinds === null) {
      this.loadoutKinds = null;
      this.allowedKinds.fill(1);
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

  /** Called after the formation loads. Losing a life clears effects but keeps this progress. */
  startLevel(scheduledDrops?: number): void {
    this.dropsThisLevel = 0;
    this.scheduledDrops = scheduledDrops;
    this.eligibleBroken = 0;
    this.eligibleTotal = 0;
    if (scheduledDrops === undefined) return;
    // BrickField.destroy only calls maybeDrop for ordinary breakable bricks.
    for (const { alive, kind } of this.world.brickField.bricks) {
      if (alive && kind !== BrickKind.Steel && kind !== BrickKind.Explosive && kind !== BrickKind.Prism)
        this.eligibleTotal++;
    }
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

  /** A brick broke at (x, y): maybe release a power-up from the loadout. */
  maybeDrop(x: number, y: number): void {
    const world = this.world;
    if (world.phase === 'cleared' || this.dropsThisLevel >= DROP.maxPerLevel) return;
    if (this.scheduledDrops === undefined) {
      if (this.drops.activeCount >= DROP.maxActive || !world.rng.chance(DROP.chance)) return;
    } else {
      // For example, two drops arrive at one-third and two-thirds of the eligible breaks.
      // A chain reaction may cross several thresholds while earlier drops are still in flight.
      this.eligibleBroken++;
      if (this.dropsThisLevel >= this.scheduledDrops) return;
      if (this.eligibleBroken * (this.scheduledDrops + 1) < this.eligibleTotal * (this.dropsThisLevel + 1)) return;
    }
    // Weighted pick restricted to the loadout. With every kind allowed this is exactly the original pick
    // (same RNG calls, same weights), so runs without a loadout are unchanged.
    const allowed = this.allowedKinds;
    let total = 0;
    let kind = PowerUpKind.Multi;
    let first = true;
    for (let k = 0; k < POWERUP_KIND_COUNT; k++) {
      if (!allowed[k]) continue;
      total += POWERUPS[k as PowerUpKind].weight;
      if (first) {
        kind = k as PowerUpKind;
        first = false;
      }
    }
    if (total <= 0) return;
    let roll = world.rng.next() * total;
    for (let k = 0; k < POWERUP_KIND_COUNT; k++) {
      if (!allowed[k]) continue;
      roll -= POWERUPS[k as PowerUpKind].weight;
      if (roll <= 0) {
        kind = k as PowerUpKind;
        break;
      }
    }
    const drop = this.drops.acquire();
    if (!drop) return;
    this.dropsThisLevel++;
    drop.kind = kind;
    drop.x = x;
    drop.y = drop.py = y;
  }

  updateDrops(dt: number): void {
    const p = this.world.paddle;
    for (const drop of this.drops.items) {
      if (!drop.active) continue;
      drop.py = drop.y;
      drop.y -= DROP.speed * dt;
      if (Math.abs(drop.x - p.x) < p.width / 2 + DROP.halfW && Math.abs(drop.y - p.y) < PADDLE.halfH + DROP.halfH) {
        this.drops.release(drop);
        this.collect(drop.kind, drop.x, drop.y);
      } else if (drop.y < this.world.lowerLimit) {
        this.drops.release(drop);
      }
    }
  }
}
