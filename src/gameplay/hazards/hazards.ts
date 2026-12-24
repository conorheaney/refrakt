import type { Ball, Paddle } from '../types';
import type { ArenaBounds } from '../arena/boundary';
import { validateWispSettings, type WispSettings } from './wisps/wispInfo';
import { validateSnake, validateSnakeSettings, type SnakeDef, type SnakeSettings } from './snakes/snakeInfo';
import { validateIcicle, validateIcicleArea, type IcicleAreaDef, type IcicleDef } from './icicles/icicleInfo';
import { validateScarabNest, type ScarabNestDef } from './scarabs/scarabInfo';
import type { CueSet, HazardResponse } from './hazardCues';
import { validateKrakenSettings, type KrakenSettings } from './kraken/krakenInfo';
import { validateWormholeSettings, type WormholeSettings } from './wormholes/wormholeInfo';

/**
 * Hazards are enemies that belong to a world rather than to a level: they live in the world's JSON file
 * (`hazards`, next to `playAreas`) and are active in all ten of its levels. This file lists the kinds and what World
 * needs of each; a kind's own settings, definition and validation are in its folder's `...Info.ts`, and what it can do
 * on the ambience cycle's cues in hazardCues.ts. Each is run by its own system, in its folder here: SnakeSystem,
 * IcicleSystem, ScarabSystem, WispSystem, WormholeSystem and KrakenSystem.
 */
export type HazardKind = HazardDef['kind'];

/**
 * The hazards a world can be given (AuthoredWorld.hazard), one per world: everything in its `hazards` list is of
 * that kind (see hazardOf).
 */
export const WORLD_HAZARDS = ['snakes', 'icicles', 'scarabs', 'wisps', 'wormholes', 'kraken'] as const;
export type WorldHazard = (typeof WORLD_HAZARDS)[number];
/** Hazards placed nowhere: a world that has one holds a single entry, its settings. */
export const PLACELESS_HAZARDS = ['wisps', 'wormholes', 'kraken'] as const satisfies readonly WorldHazard[];
export type PlacelessHazard = (typeof PLACELESS_HAZARDS)[number];
export const isPlaceless = (hazard: unknown): hazard is PlacelessHazard =>
  (PLACELESS_HAZARDS as readonly unknown[]).includes(hazard);
export const isWorldHazard = (value: unknown): value is WorldHazard =>
  (WORLD_HAZARDS as readonly unknown[]).includes(value);

/** The world hazard each kind of entry in `hazards` belongs to. */
const HAZARD_OF: Record<HazardKind, WorldHazard> = {
  snake: 'snakes',
  snakes: 'snakes',
  icicle: 'icicles',
  icicles: 'icicles',
  scarabs: 'scarabs',
  wisps: 'wisps',
  wormholes: 'wormholes',
  kraken: 'kraken',
};

/** The world hazard a definition belongs to. */
export const hazardOf = (def: HazardDef): WorldHazard => HAZARD_OF[def.kind];

/**
 * What World needs from each kind of hazard: it loads, resets and steps every system in its `hazardSystems` list
 * the same way. A new kind of enemy is:
 *
 * - its folder here: its `...Info.ts` (settings, validation), its system, its visual and its sound;
 * - its entries in this file (WORLD_HAZARDS, HAZARD_OF, SETTINGS or PLACED, HazardDef), in hazardVisuals.ts and
 *   hazardSounds.ts, and in hazardCues.ts if the ambience cycle can set it off;
 * - its system in World, its events in events.ts, and its names and settings dialog in the editor (HazardChoice.ts,
 *   CycleTimeline.ts).
 *
 * The compiler checks the tables: a kind missing from any but hazardCues.ts (which not every kind is in) does not build.
 */
export interface HazardSystem {
  /**
   * For a hazard that can respond to the ambience cycle's cues (see `respond`): what it does on each, set before each
   * load (HazardTriggers). One that appears (or swarms) on a cue keeps no timer of its own.
   */
  readonly cues?: CueSet;
  /** A cue came, and this is what the world has it do (one of HAZARD_RESPONSES for its kind). */
  respond?(response: HazardResponse): void;
  /**
   * Takes the world's hazards (every kind; each system keeps its own) for a level; `difficulty` is 0 on a world's
   * first level, 1 on its tenth; `arena` is the extent of the world's drawn ball area.
   */
  load(defs: readonly HazardDef[] | undefined, difficulty: number, arena: ArenaBounds, area?: HazardArea): void;
  /** Back to the level's starting state after a life is lost. */
  reset(): void;
  /** Advances one fixed step. `live` is true while the ball is in play. Hazards score nothing. */
  update(dt: number, paddle: Paddle, balls: readonly Ball[], live: boolean): void;
  /** A ball bounced off the paddle at `x` (for a hazard the return can hit, such as clinging scarabs). */
  onPaddleBounce?(x: number): void;
  /**
   * The colour its light bar takes while this hazard has hold of the paddle (a snake's bite shoving it, scarabs
   * clinging to it), null while it hasn't; the paddle view eases to it and back.
   */
  readonly paddleTint?: PaddleTint | null;
}

/** A colour for the paddle's light bar (`#rrggbb`), lit up `glow` times so it reads as light. */
export interface PaddleTint {
  readonly color: string;
  readonly glow: number;
}

/** The ball area as a hazard may ask of it: whether a point lies inside its walls. */
export interface HazardArea {
  contains(x: number, y: number): boolean;
}

export type HazardDef =
  SnakeDef | SnakesDef | IcicleDef | IcicleAreaDef | ScarabNestDef | WispsDef | WormholesDef | KrakenDef;

/**
 * Will-o'-the-wisps (gameplay/hazards/wisps/wisps.ts): placed nowhere, they come out anywhere in the ball area.
 * The one entry holds the world's wisp settings; any left out are the defaults (wispInfo.ts, WISP_DEFAULTS).
 */
export type WispsDef = { readonly kind: 'wisps' } & Readonly<Partial<WispSettings>>;

/**
 * Wormholes (gameplay/hazards/wormholes/wormholes.ts): placed nowhere, each opens somewhere new. The one entry
 * holds the world's wormhole settings; any left out are the defaults (wormholeInfo.ts, WORMHOLE_DEFAULTS).
 */
export type WormholesDef = { readonly kind: 'wormholes' } & Readonly<Partial<WormholeSettings>>;

/**
 * The kraken (gameplay/hazards/kraken/kraken.ts): placed nowhere, its tentacles come up anywhere along the paddle's
 * lane. The one entry holds the world's kraken settings; any left out are the defaults (krakenInfo.ts, KRAKEN_DEFAULTS).
 */
export type KrakenDef = { readonly kind: 'kraken' } & Readonly<Partial<KrakenSettings>>;

/**
 * The world's wall snake settings (gameplay/hazards/snakes/snakeInfo.ts), beside its placed snakes (SnakeDef): at most
 * one entry; any setting left out (or the entry itself) is the default (SNAKE_DEFAULTS).
 */
export type SnakesDef = { readonly kind: 'snakes' } & Readonly<Partial<SnakeSettings>>;

export const MAX_HAZARDS = 12;

type Validator<T> = (h: Record<string, unknown>, where: string) => T;

/** Entries placed in the scene, as many as a world likes: how each is checked. */
const PLACED = {
  snake: validateSnake,
  icicle: validateIcicle,
  icicles: validateIcicleArea,
  scarabs: validateScarabNest,
} as const satisfies Record<string, Validator<HazardDef>>;

/** Entries that hold a hazard's settings, one to a world: how each is checked, and what the hazard is called. */
const SETTINGS = {
  snakes: { noun: 'snake', validate: validateSnakeSettings },
  wisps: { noun: 'wisp', validate: validateWispSettings },
  wormholes: { noun: 'wormhole', validate: validateWormholeSettings },
  kraken: { noun: 'kraken', validate: validateKrakenSettings },
} as const satisfies Record<Exclude<HazardKind, keyof typeof PLACED>, { noun: string; validate: Validator<object> }>;

/** A hazard whose settings a world can tune (they are all in its one settings entry). */
export type TunedHazard = keyof typeof SETTINGS;

/** Rejects malformed hazard lists from world files and editor saves. */
export function validateHazards(value: unknown): HazardDef[] {
  if (!Array.isArray(value) || value.length > MAX_HAZARDS)
    throw new Error(`Hazards must be a list of at most ${MAX_HAZARDS}.`);
  const tuned = new Set<string>();
  return value.map((item: unknown, i) => {
    const where = `Hazard ${i + 1}`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`${where}: expected an object.`);
    const h = item as Record<string, unknown>;
    const kind = String(h.kind);
    if (Object.hasOwn(PLACED, kind)) return PLACED[kind as keyof typeof PLACED](h, where);
    if (!Object.hasOwn(SETTINGS, kind)) throw new Error(`${where}: unknown kind.`);
    const { noun, validate } = SETTINGS[kind as TunedHazard];
    if (tuned.has(kind)) throw new Error(`${where}: a world has one set of ${noun} settings.`);
    tuned.add(kind);
    return { kind, ...validate(h, where) } as HazardDef;
  });
}
