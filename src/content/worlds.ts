import type { MusicTrackId } from './musicTracks';

/**
 * A world is a run of levels sharing one scenery (an uploaded background image) and arena (walls and paddle
 * lane drawn in the editor). Bricks, ball, paddle, camera and HUD are the same in every world.
 */
export interface WorldDef {
  /** Shown as the level prefix: "Sunken Citadel Level 3". */
  readonly name: string;
  /** Soundtrack played in this world (app/audio/Music.ts). Absent means 'space'. */
  readonly music?: MusicTrackId;
  /** How hard the world is (WORLD_TIERS): how fast its ball starts and climbs. Absent means DEFAULT_TIER. */
  readonly tier?: WorldTier;
}

/** A world's difficulty tier, set in its file and the editor (never from where it sits in the world list). */
export type WorldTier = 1 | 2 | 3 | 4;

/** The tiers, easiest first, with the names the editor shows. */
export const WORLD_TIERS: readonly { readonly tier: WorldTier; readonly label: string }[] = [
  { tier: 1, label: 'Gentle' },
  { tier: 2, label: 'Normal' },
  { tier: 3, label: 'Hard' },
  { tier: 4, label: 'Expert' },
];

/** The tier of a world whose file gives none. */
export const DEFAULT_TIER: WorldTier = 2;

export function isWorldTier(value: unknown): value is WorldTier {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

/** New worlds have 15 levels. Existing ten-level files and saves keep their original run length. */
export const STAGES_PER_WORLD = 15;
export const LEGACY_STAGES = 10;

export function checkStageCount(count: number): void {
  if (count !== LEGACY_STAGES && count !== STAGES_PER_WORLD)
    throw new Error(`A world must contain exactly ${LEGACY_STAGES} levels or ${STAGES_PER_WORLD} levels.`);
}

/**
 * How many ball-speed steps (BALL.speedPerLevel each) a level adds to the base speed, from its number within its
 * world (`stage`, zero-based) and the world's tier. A Gentle world climbs one step per level from the base. Harder tiers
 * start part-way up and climb more gently, so each opens easier than the tier below it ends but finishes faster.
 */
export function speedSteps(stage: number, tier: WorldTier = DEFAULT_TIER): number {
  if (tier === 1) return stage;
  return 4 + (tier - 2) * 2 + stage * 0.8;
}
