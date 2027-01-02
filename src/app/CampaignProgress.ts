import type { Campaign } from '../content/campaign';
import { PLAYER } from '../gameplay/config';
import { POWERUP_KINDS } from '../gameplay/types';
import type { World } from '../gameplay/World';
import { playerName, savePoint, toSave, withSave, type SavedGame, type SavePoint } from './saves';

/**
 * Whether there is anything to save: `off` outside a campaign (or at its end), `none` until a level is cleared,
 * `unsaved` with progress not yet saved, `saved` once it is, `failed` when the browser would not store it.
 */
export type SaveState = 'off' | 'none' | 'unsaved' | 'saved' | 'failed';

/** What it tells the menus. */
export interface ProgressUi {
  /** The saved games changed: what Continue, Load game and the name check show. */
  setSaves(saves: readonly SavedGame[]): void;
  /** What every Save game button offers. */
  setSaveState(state: SaveState): void;
}

export interface SaveStore {
  loadGames(): SavedGame[];
  /** False if they could not be stored. */
  saveGames(saves: readonly SavedGame[]): boolean;
}

/** Nothing dropped yet. */
const NO_DROPS: readonly number[] = POWERUP_KINDS.map(() => 0);
const FRESH = { score: 0, lives: PLAYER.lives, combos: 0 } as const;

/**
 * A named player's way through the campaign: the place between levels a save keeps, and the saved games. GameFlow
 * runs the levels and tells it as they start and clear.
 */
export class CampaignProgress {
  private saves: readonly SavedGame[];
  /** The campaign being played; null on the menu and in runs outside it (the autopilot's, the editor's). */
  private player: { readonly id: string; readonly name: string } | null = null;
  /** Where the level in play began. */
  private entry: SavePoint | null = null;
  private state: SaveState = 'off';

  constructor(
    private readonly world: World,
    private readonly campaign: Campaign,
    private readonly store: SaveStore,
    private readonly ui: ProgressUi,
    /** Off for the autopilot and the editor's test play: they neither see nor touch the player's saves. */
    enabled: boolean,
    private readonly now: () => number = Date.now,
  ) {
    this.saves = enabled ? store.loadGames() : [];
    ui.setSaves(this.saves);
  }

  get active(): boolean {
    return this.player !== null;
  }

  /** Progress would be lost by leaving now. */
  get unsaved(): boolean {
    return this.state === 'unsaved' || this.state === 'failed';
  }

  /** The level the menu's demo starts from: where the latest save is, else the beginning. */
  get menuLevel(): number {
    for (const save of this.saves) {
      const point = savePoint(save, this.campaign);
      if (point) return point.level;
    }
    return 0;
  }

  /** The score the current world began with: its own best score counts from there. */
  get scoreAtWorldStart(): number {
    return this.entry?.worldStart.score ?? 0;
  }

  /** This campaign's own save, if it has one. */
  get lastSave(): SavedGame | null {
    return this.saves.find((save) => save.id === this.player?.id) ?? null;
  }

  /** A new campaign for `name`, from `level` (the first, but for `?level`). Null without a name. */
  begin(name: string, level: number): SavePoint | null {
    const player = playerName(name);
    if (!player) return null;
    this.player = { id: `${this.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, name: player };
    return this.enter({ level, ...FRESH, drops: NO_DROPS, worldStart: FRESH }, 'none');
  }

  /** Takes up a saved game; null if it is gone, or its level is. */
  load(id: string): SavePoint | null {
    const save = this.saves.find((other) => other.id === id);
    const point = save && savePoint(save, this.campaign);
    if (!save || !point) return null;
    this.player = { id: save.id, name: save.player };
    return this.enter(point, 'saved');
  }

  /** The current world again from its start, as the player came into it. */
  restartWorld(): SavePoint | null {
    if (!this.entry) return null;
    const { worldStart, level } = this.entry;
    const first = this.campaign.firstLevel(this.campaign.worldIndexOf(level));
    return this.enter({ level: first, ...worldStart, drops: NO_DROPS, worldStart }, 'none');
  }

  /** On into the next world, once this one's last level is cleared; null at the campaign's end. */
  nextWorld(): SavePoint | null {
    const next = this.afterClear();
    return next && this.enter(next, this.state);
  }

  /** The next level of the same world has loaded. */
  levelStarted(): void {
    if (!this.entry) return;
    const { world } = this;
    this.entry = {
      level: world.levelIndex,
      score: world.score,
      lives: world.lives,
      combos: world.combosCompleted,
      drops: [...world.powerUps.runDrops],
      worldStart: this.entry.worldStart,
    };
  }

  levelCleared(): void {
    if (this.player) this.setState(this.afterClear() ? 'unsaved' : 'off');
  }

  /** Back to the menu. */
  leave(): void {
    this.player = null;
    this.entry = null;
    this.setState('off');
  }

  /** Saves the game as it stood between levels: after the one just cleared, or before the one in play. */
  save(): boolean {
    const { player } = this;
    const point = this.world.phase === 'cleared' ? this.afterClear() : this.entry;
    if (!player || !point || !this.unsaved) return false;
    const saves = withSave(this.saves, toSave(player.id, player.name, point, this.campaign, this.now()));
    const stored = this.keep(saves);
    this.setState(stored ? 'saved' : 'failed');
    return stored;
  }

  remove(id: string): void {
    this.keep(this.saves.filter((save) => save.id !== id));
  }

  private enter(point: SavePoint, state: SaveState): SavePoint {
    this.entry = point;
    this.setState(state);
    return point;
  }

  /** Where clearing the current level leads. A new world restores the lives a game starts with, and every power-up. */
  private afterClear(): SavePoint | null {
    const { world, campaign, entry } = this;
    const level = world.levelIndex + 1;
    if (!entry || level >= campaign.levelCount) return null;
    const now = { score: world.score, lives: world.lives, combos: world.combosCompleted };
    if (campaign.worldIndexOf(level) === campaign.worldIndexOf(world.levelIndex))
      return { level, ...now, drops: [...world.powerUps.runDrops], worldStart: entry.worldStart };
    const start = { ...now, lives: Math.max(now.lives, PLAYER.lives) };
    return { level, ...start, drops: NO_DROPS, worldStart: start };
  }

  private keep(saves: readonly SavedGame[]): boolean {
    if (!this.store.saveGames(saves)) return false;
    this.saves = saves;
    this.ui.setSaves(saves);
    return true;
  }

  private setState(state: SaveState): void {
    this.state = state;
    this.ui.setSaveState(state);
  }
}
