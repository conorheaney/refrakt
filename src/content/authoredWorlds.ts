import { isMusicTrack } from './musicTracks';
import { accentsFor, validateAccents, type BackdropAccent } from './backdropAccents';
import { validateLighting, type WorldLighting } from './worldLighting';
import { DROP, FIELD, GRID, PADDLE } from '../gameplay/config';
import {
  defaultBallArea,
  defaultPaddleArea,
  findPaddleLane,
  validateArea,
  type BallArea,
  type PlayAreas,
  type Point,
} from '../gameplay/arena/playAreas';
import {
  hazardOf,
  isPlaceless,
  isWorldHazard,
  validateHazards,
  type HazardDef,
  type WorldHazard,
} from '../gameplay/hazards/hazards';
import { validateHazardCues, type HazardCues } from '../gameplay/hazards/hazardCues';
import {
  isPickList,
  isTimeLimit,
  LEVEL_DROP_NAMES,
  parseLevel,
  PICK_NAMES,
  TIME_LIMITS,
  type LevelDef,
} from './levels';
import { checkStageCount, isWorldTier, STAGES_PER_WORLD, type WorldDef } from './worlds';
import { worldEntry, type WorldEntry } from './campaign';
import {
  upgradeAmbience,
  validateAmbience,
  ambienceProblem,
  type AmbienceSettings,
} from '../gameplay/ambience/settings';

/** Editor/library envelope only. WorldDef, LevelDef and their row alphabet are unchanged. */
export interface AuthoredWorld {
  key: string;
  world: WorldDef;
  levels: LevelDef[];
  /** The world's scenery, embedded for portable exports. Without one the arena shows a plain dark backdrop. */
  backgroundImage?: string;
  /** The ball's walls and the paddle's lane; a world needs both to be played (see missingAreas). */
  playAreas?: PlayAreas;
  /** The world's hazard (one kind per world); its `hazards` are all of that kind. Absent: none. */
  hazard?: WorldHazard;
  /** Enemies active in every level of this world (gameplay/hazards/hazards.ts), placed in the editor. */
  hazards?: HazardDef[];
  /**
   * Hazards set off by something else in the game instead of their own timer, such as `{ "scarabs": "pulse" }`:
   * the swarms come with each ambience pulse (gameplay/hazards/HazardTriggers.ts).
   */
  hazardCues?: HazardCues;
  /** The air of the world (gameplay/ambience/settings.ts): snow, rain, dust, fog. Absent means clear. */
  ambience?: AmbienceSettings;
  /** The world's own lighting (content/worldLighting.ts): its mood and placed lights. Absent: standard. */
  lighting?: WorldLighting;
  /**
   * Living touches on things painted in its backdrop (content/backdropAccents.ts). Absent: any built in for this
   * world (BUILT_IN_ACCENTS), else none.
   */
  accents?: BackdropAccent[];
}

export const LIBRARY_KEY = 'refrakt.authored-worlds';

export function createWorld(key: string): AuthoredWorld {
  return {
    key,
    world: { name: 'Untitled world' },
    // A world starts with the standard arena's walls and paddle line, ready to be reshaped in the editor.
    playAreas: { ball: defaultBallArea(FIELD), paddle: defaultPaddleArea(FIELD) },
    levels: Array.from({ length: STAGES_PER_WORLD }, (_, i) => ({
      name: `LEVEL ${i + 1}`,
      rows: Array.from({ length: GRID.rows }, () => '.'.repeat(GRID.cols)),
    })),
  };
}

function copyPoints(points: readonly Point[]): Point[] {
  return points.map((p) => ({ x: p.x, y: p.y }));
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a world object.');
  return value as Record<string, unknown>;
}

function name(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > 80)
    throw new Error('Names must contain 1–80 characters.');
}

/** Reject malformed imports before they reach the simulation or overwrite a saved world. */
export function validateWorld(value: unknown): AuthoredWorld {
  const data = record(value);
  if (typeof data.key !== 'string' || !/^[\w-]{1,100}$/.test(data.key)) throw new Error('Invalid world key.');
  if (
    data.backgroundImage !== undefined &&
    (typeof data.backgroundImage !== 'string' ||
      data.backgroundImage.length > 1200000 ||
      !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(data.backgroundImage))
  ) {
    throw new Error('Invalid background image. Upload a PNG, JPEG or WebP in the editor.');
  }
  const world = record(data.world);
  if (world.music !== undefined && !isMusicTrack(world.music)) throw new Error('Unsupported music track.');
  if (world.tier !== undefined && !isWorldTier(world.tier)) throw new Error('Unsupported tier: use 1, 2, 3 or 4.');
  name(world.name);
  // Kept as validated: only the fields the game reads, so stray keys never reach the simulation or a saved file.
  let playAreas: PlayAreas | undefined;
  if (data.playAreas !== undefined) {
    const areas = record(data.playAreas);
    playAreas = {};
    if (areas.ball !== undefined) {
      const ball = validateArea(areas.ball, true) as BallArea;
      playAreas.ball = { points: copyPoints(ball.points), radius: ball.radius, drainEdge: ball.drainEdge };
    }
    if (areas.paddle !== undefined) {
      const paddle = validateArea(areas.paddle);
      findPaddleLane(paddle, PADDLE.width, PADDLE.halfH);
      playAreas.paddle = { points: copyPoints(paddle.points), radius: paddle.radius };
    }
  }
  const defs = data.hazards !== undefined ? validateHazards(data.hazards) : [];
  // Older files only placed hazards; the world's hazard is the kind they are.
  if (data.hazard !== undefined && !isWorldHazard(data.hazard)) throw new Error('Unsupported hazard.');
  const kinds = new Set(defs.map(hazardOf));
  const hazard = (data.hazard as WorldHazard | undefined) ?? [...kinds][0];
  if ([...kinds].some((kind) => kind !== hazard)) throw new Error('A world has one kind of hazard: remove the others.');
  const hazardCues = data.hazardCues !== undefined ? validateHazardCues(data.hazardCues) : {};
  // Older files called it weather (`weather`, and before that a name on the world, `world.weather`, with dust's
  // line beside it, `dustLine`); in a tomb with scarab nests its pulses brought the scarabs, on the wait the nests
  // used to keep themselves.
  const ball = playAreas?.ball ?? defaultBallArea(FIELD);
  const nests = defs.some((h) => h.kind === 'scarabs');
  let ambience: AmbienceSettings | undefined;
  const saved = data.ambience ?? data.weather;
  if (saved !== undefined) {
    ambience = validateAmbience(saved);
    // Files from before hazards took their own cues listed them on the weather (`releases`).
    const releases = (saved as { releases?: unknown }).releases;
    if (Array.isArray(releases) && releases.includes('scarabs')) hazardCues.scarabs = { action: 'swarm' };
  } else if (world.weather !== undefined) {
    ambience = upgradeAmbience(world.weather, data.dustLine, ball);
    if (ambience.kind === 'dust' && nests) {
      ambience = { ...ambience, calm: [14, 22] };
      hazardCues.scarabs = { action: 'swarm' };
    }
  }
  if (!Array.isArray(data.levels)) throw new Error('Expected an array of levels.');
  checkStageCount(data.levels.length);
  data.levels.forEach((value: unknown, i: number) => {
    const level = record(value);
    name(level.name);
    if (!Array.isArray(level.rows) || !level.rows.every((row) => typeof row === 'string'))
      throw new Error(`Level ${i + 1}: invalid rows.`);
    if (level.timeLimit !== undefined && !isTimeLimit(level.timeLimit))
      throw new Error(`Level ${i + 1}: the time goal must be ${TIME_LIMITS.min}–${TIME_LIMITS.max} whole seconds.`);
    const drops = level.powerUpDrops;
    if (
      drops !== undefined &&
      (typeof drops !== 'number' || !Number.isInteger(drops) || drops < 0 || drops > DROP.maxPerLevel)
    )
      throw new Error(`Level ${i + 1}: powerUpDrops must be a whole number from 0 to ${DROP.maxPerLevel}.`);
    if (level.simulationPicks !== undefined && !isPickList(level.simulationPicks))
      throw new Error(
        `Level ${i + 1}: simulationPicks must list any of ${Object.keys(PICK_NAMES).join(', ')}, once each.`,
      );
    for (const drop of LEVEL_DROP_NAMES)
      if (level[drop] !== undefined && typeof level[drop] !== 'boolean')
        throw new Error(`Level ${i + 1}: ${drop} must be true or false.`);
    parseLevel(level as unknown as LevelDef, i);
  });
  // Only the world's own hazard can be cued.
  for (const key of Object.keys(hazardCues) as (keyof HazardCues)[]) if (key !== hazard) delete hazardCues[key];
  // The hazards as validated: upgraded from older names (wisps' `flameColor`), colours normalised, unknown keys
  // dropped. Wisps, wormholes and the kraken are placed nowhere: a world that names them without settings gets the defaults.
  const hazards =
    isPlaceless(hazard) && !defs.length
      ? [{ kind: hazard } as HazardDef]
      : data.hazards !== undefined
        ? defs
        : undefined;
  // Built only from what was validated, so stray keys (a typo, a hand edit, settings for things the game no longer
  // has: scenery templates, wall shapes, brick styles, bosses, per-level hues, the old `weather`) never reach the
  // simulation or a saved file. Each part keeps the order its keys had in the file, so a saved world keeps its
  // layout.
  return inOrder<AuthoredWorld>(data, {
    key: data.key,
    world: inOrder<WorldDef>(world, { name: world.name, music: world.music, tier: world.tier }),
    levels: (data.levels as Record<string, unknown>[]).map((level) =>
      inOrder<LevelDef>(level, {
        name: level.name,
        timeLimit: level.timeLimit,
        powerUpDrops: level.powerUpDrops,
        simulationPicks: level.simulationPicks && [...(level.simulationPicks as string[])],
        extraLife: level.extraLife,
        slow: level.slow,
        rows: [...(level.rows as string[])],
      }),
    ),
    backgroundImage: data.backgroundImage,
    playAreas,
    hazard,
    hazards,
    hazardCues: Object.keys(hazardCues).length ? hazardCues : undefined,
    ambience,
    lighting: validateLighting(data.lighting),
    accents: validateAccents(data.accents),
  });
}

/** `values` in the order their keys come in `source`, then any it lacks; those undefined are left out. */
function inOrder<T>(source: Record<string, unknown>, values: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const key of [...Object.keys(source), ...Object.keys(values)])
    if (values[key] !== undefined && !(key in out)) out[key] = values[key];
  return out as T;
}

/** The drawn areas a world still needs before it can be played. */
export function missingAreas(data: Pick<AuthoredWorld, 'playAreas'>): ('ball' | 'paddle')[] {
  return (['ball', 'paddle'] as const).filter((area) => !data.playAreas?.[area]);
}

/** Ready to play: every level has something to break, both areas are drawn, and its ambience has its paths. */
export function isPlayable(data: AuthoredWorld): boolean {
  return playProblems(data) === '';
}

/** Why a world can't be played yet, as one line for status messages (empty when it can). */
export function playProblems(data: AuthoredWorld): string {
  const problems: string[] = [];
  const levels = unfinishedLevels(data);
  if (levels.length) problems.push(`unfinished levels: ${levels.join(', ')}`);
  for (const area of missingAreas(data)) problems.push(`no ${area} area drawn`);
  const ambience = data.ambience && ambienceProblem(data.ambience);
  if (ambience) problems.push(ambience);
  return problems.join('; ');
}

export function unfinishedLevels(data: AuthoredWorld): number[] {
  return data.levels.flatMap((level, i) => (level.rows.some((row) => /[^.S]/.test(row)) ? [] : [i + 1]));
}

export interface LibraryResult {
  worlds: AuthoredWorld[];
  warnings: string[];
}

export function readLibrary(storage: Pick<Storage, 'getItem'>): LibraryResult {
  const worlds: AuthoredWorld[] = [];
  const warnings: string[] = [];
  const raw = storage.getItem(LIBRARY_KEY);
  if (!raw) return { worlds, warnings };
  const values: unknown = JSON.parse(raw);
  if (!Array.isArray(values))
    throw new Error('The saved world library is invalid. Export a backup before replacing it.');
  for (const value of values) {
    try {
      const world = validateWorld(value);
      if (worlds.some((item) => item.key === world.key)) throw new Error('Duplicate world key.');
      worlds.push(world);
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : String(error));
    }
  }
  return { worlds, warnings };
}

/** The campaign entry for a playable authored world (its levels are numbered from `firstLevel` in errors). */
export function authoredEntry(data: AuthoredWorld, firstLevel = 0): WorldEntry {
  const { ball, paddle } = data.playAreas ?? {};
  if (!ball || !paddle) throw new Error(`${data.world.name}: draw a ball area and a paddle area before playing.`);
  return worldEntry(
    data.world,
    data.levels,
    { ball, paddle },
    {
      hazards: data.hazards,
      hazardCues: data.hazardCues,
      background: data.backgroundImage,
      ambience: data.ambience,
      lighting: data.lighting,
      accents: accentsFor(data.key, data.accents),
    },
    firstLevel,
  );
}
