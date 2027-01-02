import type { Campaign } from '../content/campaign';
import { PLAYER } from '../gameplay/config';
import { POWERUPS } from '../gameplay/powerups/powerUps';
import { POWERUP_KINDS } from '../gameplay/types';
import type { RunStart } from '../gameplay/World';

/** The longest name a player can go by. */
export const NAME_LENGTH = 12;

/** What a player had as they came into a world: what playing it again from its start goes back to. */
export type WorldStart = Omit<RunStart, 'drops'>;

/** A place in a campaign, always between levels: about to play `level` (an index into the campaign). */
export interface SavePoint extends RunStart {
  readonly level: number;
  readonly worldStart: WorldStart;
}

/**
 * A player's saved campaign. Where it is goes by world name and level, as records do, so adding or reordering worlds
 * never moves a player; power-up counts go by name for the same reason.
 */
export interface SavedGame extends WorldStart {
  /** The campaign it belongs to: saving again replaces it. */
  readonly id: string;
  readonly player: string;
  readonly world: string;
  /** The level it resumes on, counted from 0 within its world. */
  readonly stage: number;
  /** How many of each power-up had dropped in this world. */
  readonly drops: Readonly<Record<string, number>>;
  readonly worldStart: WorldStart;
  /** When it was saved (ms since 1970). */
  readonly savedAt: number;
}

/** A typed name as it is kept: no stray spaces, and never too long. */
export function playerName(typed: string): string {
  return Array.from(typed.replace(/\s+/g, ' ').trim()).slice(0, NAME_LENGTH).join('').trim();
}

export function samePlayer(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function toSave(id: string, player: string, point: SavePoint, campaign: Campaign, savedAt: number): SavedGame {
  const drops: Record<string, number> = {};
  for (const kind of POWERUP_KINDS) if (point.drops[kind] > 0) drops[POWERUPS[kind].name] = point.drops[kind];
  return {
    id,
    player,
    world: campaign.worldDefAt(point.level).name,
    stage: campaign.stageOf(point.level),
    score: point.score,
    lives: point.lives,
    combos: point.combos,
    drops,
    worldStart: point.worldStart,
    savedAt,
  };
}

/** Where a save resumes, or null if its level is no longer in the campaign. */
export function savePoint(save: SavedGame, campaign: Campaign): SavePoint | null {
  const index = campaign.worlds.findIndex((world) => world.def.name === save.world);
  if (index < 0 || save.stage >= campaign.worlds[index].levels.length) return null;
  return {
    level: campaign.firstLevel(index) + save.stage,
    score: save.score,
    lives: save.lives,
    combos: save.combos,
    drops: POWERUP_KINDS.map((kind) => save.drops[POWERUPS[kind].name] ?? 0),
    worldStart: save.worldStart,
  };
}

/** `saves` with `save` added, newest first, in place of that campaign's last save and any other by the same player. */
export function withSave(saves: readonly SavedGame[], save: SavedGame): SavedGame[] {
  return [save, ...saves.filter((other) => other.id !== save.id && !samePlayer(other.player, save.player))];
}

/** The saves in stored data, newest first; anything corrupt is dropped. */
export function parseSaves(data: unknown): SavedGame[] {
  if (!Array.isArray(data)) return [];
  return data
    .map(parseSave)
    .filter((save) => save !== null)
    .sort((a, b) => b.savedAt - a.savedAt);
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function parseStart(data: unknown): WorldStart | null {
  if (!isObject(data)) return null;
  const { score, lives, combos } = data;
  if (!isCount(score) || !isCount(lives) || !isCount(combos) || lives < 1 || lives > PLAYER.maxLives) return null;
  return { score, lives, combos };
}

function parseSave(data: unknown): SavedGame | null {
  const start = parseStart(data);
  if (!start || !isObject(data)) return null;
  const { id, world, stage, savedAt } = data;
  const player = typeof data.player === 'string' ? playerName(data.player) : '';
  const worldStart = parseStart(data.worldStart);
  if (typeof id !== 'string' || !id || !player || typeof world !== 'string' || !isCount(stage)) return null;
  if (!isCount(savedAt) || !worldStart || !isObject(data.drops)) return null;
  const drops: Record<string, number> = {};
  for (const [name, count] of Object.entries(data.drops)) if (isCount(count) && count < 256) drops[name] = count;
  return { id, player, world, stage, ...start, drops, worldStart, savedAt };
}
