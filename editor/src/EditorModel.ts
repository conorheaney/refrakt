import type { AuthoredWorld } from '../../src/content/authoredWorlds';
import type { WorldLighting } from '../../src/content/worldLighting';
import {
  defaultLevelDrop,
  defaultTimeLimit,
  defaultPicks,
  levelDropsOf,
  picksOf,
  timeLimitOf,
  type LevelDef,
  type LevelDrop,
} from '../../src/content/levels';
import type { MusicTrackId } from '../../src/content/musicTracks';
import type { WorldTier } from '../../src/content/worlds';
import type { AmbienceSettings } from '../../src/gameplay/ambience/settings';
import type { PlayAreas, PolygonArea } from '../../src/gameplay/arena/playAreas';
import { GRID } from '../../src/gameplay/config';
import type { HazardCues } from '../../src/gameplay/hazards/hazardCues';
import type { HazardDef, WorldHazard } from '../../src/gameplay/hazards/hazards';
import { withAreas } from './defaultAreas';
import { UNDO_LIMIT, undoSnapshot } from './undoSnapshot';
import type { WorldFile } from './WorldFiles';

/** The world file a world was opened from or saved to, as of its last read or write. */
export type OpenFile = Pick<WorldFile, 'filename' | 'revision'>;

/** A world's hazard settings: which hazard it has, where they are placed and what sets them off. */
export interface HazardParts {
  readonly hazard?: WorldHazard;
  readonly hazards?: HazardDef[];
  readonly hazardCues?: HazardCues;
}

/**
 * The world being edited and its history, with no page behind it (editor/src/main.ts binds the page to it):
 * the world, the selected level, whether it has unsaved changes, the file it belongs to, and undo and redo.
 * Every edit that can be undone records one undo step first (`snapshot`); a paint stroke is one step, its
 * cells painted after it. Nothing here redraws anything: the caller does that after each change.
 */
export class EditorModel {
  /** The world as edited. Replaced (never mutated in place) by undo, redo and open. */
  data: AuthoredWorld;
  /** The zero-based level shown. */
  selected = 0;
  /** Changed since it was last saved or opened. A new world starts unsaved. */
  dirty = true;
  /** The file it belongs to; null for a new or imported world not saved yet. */
  file: OpenFile | null = null;
  private undoSteps: AuthoredWorld[] = [];
  private redoSteps: AuthoredWorld[] = [];

  constructor(world: AuthoredWorld) {
    this.data = world;
  }

  get canUndo(): boolean {
    return this.undoSteps.length > 0;
  }

  get canRedo(): boolean {
    return this.redoSteps.length > 0;
  }

  get level(): LevelDef {
    return this.data.levels[this.selected];
  }

  /** The seconds the selected level must be cleared in. */
  get timeLimit(): number {
    return timeLimitOf(this.level, this.selected, this.data.levels.length);
  }

  /** How many power-ups the player picks for the selected level. */
  get picks(): number {
    return picksOf(this.level, this.selected);
  }

  /** What the selected level drops of its own. */
  get levelDrops(): LevelDrop[] {
    return levelDropsOf(this.level, this.selected);
  }

  /** Records an undo step for the edit about to be made (dropping the redo steps), and marks the world changed. */
  snapshot(): void {
    this.undoSteps.push(undoSnapshot(this.data));
    if (this.undoSteps.length > UNDO_LIMIT) this.undoSteps.shift();
    this.redoSteps = [];
    this.dirty = true;
  }

  /** Steps back (or forward again); false when there is nothing to step to. */
  history(backwards: boolean): boolean {
    const source = backwards ? this.undoSteps : this.redoSteps;
    const destination = backwards ? this.redoSteps : this.undoSteps;
    const previous = source.pop();
    if (!previous) return false;
    destination.push(undoSnapshot(this.data));
    this.data = previous;
    this.dirty = true;
    return true;
  }

  selectLevel(index: number): void {
    this.selected = Math.max(0, Math.min(this.data.levels.length - 1, index));
  }

  /**
   * Sets one brick cell of the selected level (`index` counts across each row, then down). Part of a stroke:
   * record the stroke's undo step first. False when the cell already held `symbol` (nothing changed).
   */
  paint(index: number, symbol: string): boolean {
    const row = Math.floor(index / GRID.cols);
    const col = index % GRID.cols;
    const rows = Array.from({ length: GRID.rows }, (_, i) => this.level.rows[i] ?? '.'.repeat(GRID.cols));
    if (rows[row][col] === symbol) return false;
    rows[row] = rows[row].slice(0, col) + symbol + rows[row].slice(col + 1);
    this.changeLevel({ rows });
    this.dirty = true;
    return true;
  }

  /** Paints a whole row of the selected level with `symbol`, as one undo step. */
  fillRow(row: number, symbol: string): void {
    this.snapshot();
    for (let col = 0; col < GRID.cols; col++) this.paint(row * GRID.cols + col, symbol);
  }

  /** Replaces the selected level's bricks, as one undo step. */
  setRows(rows: string[]): void {
    this.snapshot();
    this.changeLevel({ rows });
  }

  /** Empties the selected level, as one undo step. */
  clearLevel(): void {
    this.snapshot();
    this.changeLevel({ rows: Array.from({ length: GRID.rows }, () => '.'.repeat(GRID.cols)) });
  }

  setWorldName(name: string): void {
    this.snapshot();
    this.data.world = { ...this.data.world, name };
  }

  setLevelName(name: string): void {
    this.snapshot();
    this.changeLevel({ name });
  }

  /** The selected level's time goal in seconds. The default for its place is not stored, so it follows later tuning. */
  setTimeLimit(seconds: number): void {
    this.snapshot();
    const { timeLimit: _old, ...level } = this.level;
    this.data.levels[this.selected] =
      seconds === defaultTimeLimit(this.selected, this.data.levels.length) ? level : { ...level, timeLimit: seconds };
  }

  /** How many power-ups the player picks for the selected level. As with the time goal, the default is not stored. */
  setPicks(picks: number): void {
    this.snapshot();
    const { powerUpDrops: _old, ...level } = this.level;
    this.data.levels[this.selected] = picks === defaultPicks(this.selected) ? level : { ...level, powerUpDrops: picks };
  }

  /** Whether the selected level drops this of its own. As with the time goal, the default for its place is not stored. */
  setLevelDrop(drop: LevelDrop, on: boolean): void {
    this.snapshot();
    const { [drop]: _old, ...level } = this.level;
    this.data.levels[this.selected] = on === defaultLevelDrop(drop, this.selected) ? level : { ...level, [drop]: on };
  }

  setMusic(music: MusicTrackId): void {
    this.snapshot();
    this.data.world = { ...this.data.world, music };
  }

  setTier(tier: WorldTier): void {
    this.snapshot();
    this.data.world = { ...this.data.world, tier };
  }

  /** The world's background, as a data URL already cropped and sized (backgroundImage.ts). */
  setBackground(image: string): void {
    this.snapshot();
    this.data.backgroundImage = image;
  }

  removeBackground(): void {
    this.snapshot();
    delete this.data.backgroundImage;
  }

  /** The world's ambience (undefined: clear). */
  commitAmbience(settings: AmbienceSettings | undefined): void {
    this.snapshot();
    if (settings) this.data.ambience = structuredClone(settings);
    else delete this.data.ambience;
  }

  /** The world's own lighting (undefined: standard). */
  commitLighting(lighting: WorldLighting | undefined): void {
    this.snapshot();
    if (lighting) this.data.lighting = structuredClone(lighting) as WorldLighting;
    else delete this.data.lighting;
  }

  /** The world's placed hazards (snakes, icicles, scarab nests; undefined or empty: none). */
  commitHazards(hazards: HazardDef[] | undefined): void {
    this.snapshot();
    if (hazards?.length) this.data.hazards = structuredClone(hazards);
    else delete this.data.hazards;
  }

  /** The world's hazard, where it is placed and what sets it off (each undefined or empty: none). */
  commitHazardParts(parts: HazardParts): void {
    this.snapshot();
    for (const key of ['hazard', 'hazards', 'hazardCues'] as const) {
      const value = parts[key];
      if (value === undefined || (Array.isArray(value) && !value.length)) delete this.data[key];
      else (this.data as unknown as Record<string, unknown>)[key] = structuredClone(value);
    }
  }

  /** A ball or paddle play area. (Reset applies the default shape; an area is never removed.) */
  commitArea(mode: 'ball' | 'paddle', area: PolygonArea): void {
    this.snapshot();
    const next: PlayAreas = { ...this.data.playAreas };
    (next as Record<string, PolygonArea>)[mode] = structuredClone(area);
    this.data.playAreas = next;
  }

  /**
   * Opens another world (new, from the saved worlds, or imported): its first level, no history. `saved`: it is
   * as stored in `file`. A draft without play areas gets the default shapes, which counts as a change to save.
   */
  open(world: AuthoredWorld, saved: boolean, file: OpenFile | null = null): void {
    this.file = file ? { filename: file.filename, revision: file.revision } : null;
    const { world: opened, added } = withAreas(structuredClone(world));
    this.data = opened;
    this.selected = 0;
    this.undoSteps = [];
    this.redoSteps = [];
    this.dirty = !saved || added;
  }

  /**
   * `copy` (taken when the save began) was written to `file`. Edits made while it was being written stay unsaved.
   */
  saved(copy: AuthoredWorld, file: OpenFile): void {
    this.file = { filename: file.filename, revision: file.revision };
    this.dirty = JSON.stringify(this.data) !== JSON.stringify(copy);
  }

  private changeLevel(patch: Partial<LevelDef>): void {
    this.data.levels[this.selected] = { ...this.level, ...patch };
  }
}
