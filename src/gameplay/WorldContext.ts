import type { EventBus } from '../engine/core/EventBus';
import type { Pool } from '../engine/core/Pool';
import type { Random } from '../engine/core/Random';
import type { WorldDef } from '../content/worlds';
import type { PolygonBoundary } from './arena/boundary';
import type { BallPhysics } from './balls/BallPhysics';
import type { BrickField } from './bricks/BrickField';
import type { FieldDef, GridDef } from './config';
import type { GameEvents } from './events';
import type { HazardSystem } from './hazards/hazards';
import type { PowerUpSystem } from './powerups/PowerUpSystem';
import type { Ball, LossCause, Paddle, WorldPhase } from './types';

/**
 * The part of World its systems (BallPhysics, BrickField, PowerUpSystem) work through: the
 * shared game state and each other. World implements it and hands itself to each system, so a system's
 * dependencies are spelled out here rather than reached through World's whole surface.
 */
export interface WorldContext {
  readonly events: EventBus<GameEvents>;
  /** The simulation's main random stream (launch angles, drops). Hazards use their own. */
  readonly rng: Random;
  readonly time: number;
  phase: WorldPhase;
  /** Attract mode: infinite lives, auto-launch, no score bonuses. */
  readonly demo: boolean;

  score: number;
  lives: number;
  /**
   * A brick at (x, y) worth `base` points was destroyed (by anything): it scores, and counts towards starting the
   * combo or fills one of its slots. Returns the points scored.
   */
  brickBroken(base: number, x: number, y: number): number;
  /** A brick lost health and survived. This protects progress until the next paddle return. */
  brickDamaged(): void;
  /** A power-up was caught: its points go to the score (and the level's tally). */
  addPickupPoints(points: number): void;
  /** Adds seconds to the level's clock, unless the level is already cleared. */
  addTime(seconds: number): void;
  /** A return without brick damage resets progress towards the next combo. */
  paddleReturn(): void;
  /** Ends the current life: every ball is gone, unless `cause` says the time ran out. */
  loseLife(cause?: LossCause): void;

  /** Levels in the current world: what a run plays. */
  readonly runLevels: number;

  // Arena
  readonly worldDef: WorldDef;
  /** The shared arena: framing and effects only; the walls are `boundary`. */
  readonly field: FieldDef;
  readonly grid: GridDef;
  /** The walls: the world's drawn ball area. */
  readonly boundary: PolygonBoundary;
  /** Below this, falling power-ups have left the arena (under both the drain and the paddle). */
  readonly lowerLimit: number;

  // Player
  readonly paddle: Paddle;
  readonly balls: Pool<Ball>;
  /** Seconds the barrier has left (0: there is none). */
  readonly shieldTime: number;
  readonly shieldY: number;
  readonly shieldLeft: number;
  readonly shieldRight: number;
  /** Seconds of Refrakt left (started by breaking a Prism brick). */
  refraktTime: number;

  // Systems
  readonly ballPhysics: BallPhysics;
  readonly brickField: BrickField;
  readonly powerUps: PowerUpSystem;
  /** Every hazard, for the hooks they share (HazardSystem). */
  readonly hazardSystems: readonly HazardSystem[];
}
