import type { MusicTrackId } from './musicTracks';
import type { BackdropAccent } from './backdropAccents';
import type { WorldLighting } from './worldLighting';
import type { BallArea, PolygonArea } from '../gameplay/arena/playAreas';
import type { HazardCues } from '../gameplay/hazards/hazardCues';
import type { HazardDef } from '../gameplay/hazards/hazards';
import { ambienceProblem, type AmbienceSettings } from '../gameplay/ambience/settings';
import type { PowerUpKind } from '../gameplay/types';
import { LEVEL_DROPS, levelDropsOf, parseLevel, picksOf, timeLimitOf, type LevelCell, type LevelDef } from './levels';
import { checkStageCount, type WorldDef } from './worlds';

/** A playable world's drawn areas: the walls the ball bounces off and the lane the paddle runs in. */
export interface WorldAreas {
  readonly ball: BallArea;
  readonly paddle: PolygonArea;
}

/** What a world may have besides its levels and areas. */
export interface WorldExtras {
  /** Enemies active in every level of this world (gameplay/hazards/hazards.ts). */
  readonly hazards?: readonly HazardDef[];
  /** Hazards set off by something else in the game (an ambience pulse) instead of their own timer. */
  readonly hazardCues?: HazardCues;
  /** The world's scenery: an uploaded image (a data: URL). Without one the backdrop is plain dark. */
  readonly background?: string;
  /** The air of the world (gameplay/ambience/settings.ts): snow, rain, dust, fog. Absent means clear. */
  readonly ambience?: AmbienceSettings;
  /** The world's own lighting (content/worldLighting.ts). Absent: the standard studio lights only. */
  readonly lighting?: WorldLighting;
  /** Living touches on things painted in its backdrop (content/backdropAccents.ts). Absent: none. */
  readonly accents?: readonly BackdropAccent[];
}

/** One world of a campaign: its definition, its levels and everything authored alongside them. */
export interface WorldEntry extends WorldExtras {
  readonly def: WorldDef;
  readonly levels: readonly LevelDef[];
  /** `levels` parsed into brick cells (parseLevel), once, when the entry is made. */
  readonly cells: readonly (readonly LevelCell[])[];
  /** Drawn ball and paddle areas (gameplay/arena/playAreas.ts). Every playable world has both. */
  readonly playAreas: WorldAreas;
}

/**
 * Builds a WorldEntry, parsing (and so validating) its levels. `firstLevel` only numbers the levels in
 * parse errors.
 */
export function worldEntry(
  def: WorldDef,
  levels: readonly LevelDef[],
  areas: WorldAreas,
  extras: WorldExtras = {},
  firstLevel = 0,
): WorldEntry {
  checkStageCount(levels.length);
  if (!areas.ball || !areas.paddle) throw new Error(`${def.name}: draw a ball area and a paddle area before playing.`);
  const ambience = extras.ambience && ambienceProblem(extras.ambience);
  if (ambience) throw new Error(`${def.name}: ${ambience} (draw one before playing).`);
  return {
    def,
    levels,
    cells: levels.map((level, i) => parseLevel(level, firstLevel + i)),
    playAreas: { ball: areas.ball, paddle: areas.paddle },
    ...(extras.hazards ? { hazards: extras.hazards } : {}),
    ...(extras.hazardCues ? { hazardCues: extras.hazardCues } : {}),
    ...(extras.background ? { background: extras.background } : {}),
    ...(extras.ambience ? { ambience: extras.ambience } : {}),
    ...(extras.lighting ? { lighting: extras.lighting } : {}),
    ...(extras.accents?.length ? { accents: extras.accents } : {}),
  };
}

/**
 * The worlds a game plays, in order: built once at boot from the project's world files and browser saves (see
 * content/fileWorlds.ts) and handed to the simulation, view and UI. Immutable; the `with...` methods return a
 * new campaign.
 */
export class Campaign {
  /** Every level in play order (worlds[w].levels flattened). */
  readonly levels: readonly LevelDef[];

  private readonly starts: readonly number[];

  constructor(readonly worlds: readonly WorldEntry[]) {
    if (worlds.length === 0)
      throw new Error('No playable worlds: add a finished world file with a ball area and a paddle area.');
    const levels: LevelDef[] = [];
    this.starts = worlds.map((world) => {
      const first = levels.length;
      levels.push(...world.levels);
      return first;
    });
    this.levels = levels;
  }

  get levelCount(): number {
    return this.levels.length;
  }

  /** The world a level belongs to (clamped to the campaign). */
  worldIndexOf(levelIndex: number): number {
    for (let i = this.starts.length - 1; i > 0; i--) {
      if (levelIndex >= this.starts[i]) return i;
    }
    return 0;
  }

  firstLevel(worldIndex: number): number {
    return this.starts[worldIndex];
  }

  /** Zero-based level within the containing world. */
  stageOf(levelIndex: number): number {
    return levelIndex - this.firstLevel(this.worldIndexOf(levelIndex));
  }

  worldAt(levelIndex: number): WorldEntry {
    return this.worlds[this.worldIndexOf(levelIndex)];
  }

  worldDefAt(levelIndex: number): WorldDef {
    return this.worldAt(levelIndex).def;
  }

  level(levelIndex: number): LevelDef {
    const level = this.levels[levelIndex];
    if (!level) throw new Error(`No level ${levelIndex} in this campaign.`);
    return level;
  }

  levelCells(levelIndex: number): readonly LevelCell[] {
    return this.worldAt(levelIndex).cells[this.stageOf(levelIndex)];
  }

  /** The seconds a level must be cleared in. */
  timeLimit(levelIndex: number): number {
    return timeLimitOf(this.level(levelIndex), this.stageOf(levelIndex), this.worldAt(levelIndex).levels.length);
  }

  /** How many power-ups the player picks for a level. */
  picks(levelIndex: number): number {
    return picksOf(this.level(levelIndex), this.stageOf(levelIndex));
  }

  /** The power-ups a level drops of its own, besides those from bricks. */
  levelDrops(levelIndex: number): PowerUpKind[] {
    return levelDropsOf(this.level(levelIndex), this.stageOf(levelIndex)).map((drop) => LEVEL_DROPS[drop].kind);
  }

  /** The soundtrack for the world a level belongs to. */
  musicTrackOf(levelIndex: number): MusicTrackId {
    return this.worldDefAt(levelIndex).music ?? 'space';
  }

  /** "Sunken Citadel Level 3". */
  stageLabel(levelIndex: number): string {
    return `${this.worldDefAt(levelIndex).name} Level ${this.stageOf(levelIndex) + 1}`;
  }

  /** Index one past a run's last level: a run plays the world it starts in. */
  runEndLevel(start: number): number {
    return this.starts[this.worldIndexOf(start) + 1] ?? this.levelCount;
  }

  /** This campaign with `entry` appended as a new world. */
  withWorld(entry: WorldEntry): Campaign {
    return new Campaign([...this.worlds, entry]);
  }

  /** This campaign with world `index` replaced by `entry`. */
  withWorldAt(index: number, entry: WorldEntry): Campaign {
    if (!Number.isInteger(index) || index < 0 || index >= this.worlds.length)
      throw new Error(`No world slot ${index}.`);
    return new Campaign(this.worlds.map((world, i) => (i === index ? entry : world)));
  }
}
