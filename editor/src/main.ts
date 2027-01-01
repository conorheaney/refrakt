import './style.css';
import {
  createWorld,
  missingAreas,
  playProblems,
  unfinishedLevels,
  validateWorld,
} from '../../src/content/authoredWorlds';
import { isTimeLimit, LEVEL_DROP_NAMES, TIME_LIMITS } from '../../src/content/levels';
import { DROP } from '../../src/gameplay/config';
import { clock, parseClock } from '../../src/app/clock';
import { fitBackground } from './backgroundImage';
import { BrickGrid } from './BrickGrid';
import { layoutsView } from './LayoutViewer';
import { difficultyView, showReadout, type ReviewHost } from './DifficultyView';
import { remodelDialog } from './RemodelDialog';
import { replaysView } from './Replays';
import { collectManual } from './manual';
import { startStats, statsUnsaved } from './PlaytestStats';
import { download, el } from './dom';
import { MusicPreview } from './MusicPreview';
import { EditorModel, type HazardParts } from './EditorModel';
import { INTENTS, isOverview, OVERVIEWS, readSession, writeSession, type Intent } from './session';
import type { PolygonArea } from '../../src/gameplay/arena/playAreas';
import { AreaEditor, type Mode } from './AreaEditor';
import { SnakeEditor } from './SnakeEditor';
import { IcicleEditor } from './IcicleEditor';
import { ScarabEditor } from './ScarabEditor';
import { AmbienceEditor } from './AmbienceEditor';
import { LightingEditor } from './LightingEditor';
import type { WorldLighting } from '../../src/content/worldLighting';
import type { AmbienceSettings } from '../../src/gameplay/ambience/settings';
import type { HazardDef } from '../../src/gameplay/hazards/hazards';
import { HazardChoice, hazardLayer } from './HazardChoice';
import { EditorScene } from './Scene';
import { listWorldFiles, saveWorldFile, type SavePlace, type WorldFile } from './WorldFiles';
import { isMusicTrack, MUSIC_TRACKS } from '../../src/content/musicTracks';
import { DEFAULT_TIER, isWorldTier, WORLD_TIERS } from '../../src/content/worlds';

/** The world being edited, its selected level and its history (EditorModel); this module binds the page to it. */
const model = new EditorModel(createWorld(crypto.randomUUID()));
let fileLibrary: WorldFile[] = [];
let saving = false;
/** Where Save world writes, as the world files' server says (unknown until the list first loads). */
let savePlace: SavePlace | undefined;
/** That place in a sentence: "the project", "this app's library". */
function savedIn(): string {
  return savePlace?.kind === 'app' ? "this app's library" : savePlace ? 'the project' : 'the world folder';
}
/** Shows beside Save world where it writes, with the folder and what that means on hover. */
function showSavePlace(): void {
  const badge = el('save-place');
  badge.hidden = !savePlace;
  if (!savePlace) return;
  const app = savePlace.kind === 'app';
  badge.classList.toggle('app', app);
  badge.textContent = app ? 'Saves to this app only' : 'Saves to project';
  badge.title = app
    ? `World saves stay in this app's own library:\n${savePlace.folder}\n\nThey do not reach your project. To bring a world into the project, Export it and put the file in public/worlds. A newer build replaces a shipped world you edit here, keeping your copy in the library's world-backups folder.`
    : `World saves go to your project's worlds:\n${savePlace.folder}\n\nThis is the master copy, tracked by git: commit a world to keep it, and build to ship it.`;
}
// Created once the DOM pieces exist (end of this module); the functions above tolerate their absence.
let scene: EditorScene;
let areas: AreaEditor | undefined;
let snakes: SnakeEditor | undefined;
let icicles: IcicleEditor | undefined;
let scarabs: ScarabEditor | undefined;
let ambience: AmbienceEditor | undefined;
let lighting: LightingEditor | undefined;
let hazardChoice: HazardChoice | undefined;
/** Which play area Arena shows. */
let arenaMode: 'ball' | 'paddle' = 'ball';

const lastSession = readSession(localStorage);
/** Until the last session has been restored, nothing is saved over it. */
let restoring = true;
function saveSession(): void {
  if (restoring) return;
  writeSession(localStorage, {
    world: model.file?.filename,
    level: model.selected,
    intent: (document.body.dataset.intent as Intent | undefined) ?? 'level',
    arena: arenaMode,
    guides: !document.body.classList.contains('no-guides'),
  });
}

function status(message: string, error = false): void {
  el('status').textContent = message;
  el('status').classList.toggle('error', error);
}
function report(error: unknown): void {
  status(error instanceof Error ? error.message : String(error), true);
}
/**
 * An event listener for an async handler: the handler's own try/catch deals with expected failures, and
 * anything it lets through is reported instead of becoming an unhandled rejection.
 */
function handle(run: () => Promise<void>): () => void {
  return () => {
    run().catch(report);
  };
}
/** Shows whether the world has unsaved changes, and whether undo and redo have anything to do. */
function showChanged(): void {
  el('dirty').textContent = model.dirty ? 'Unsaved changes' : `Saved in ${savedIn()}`;
  el<HTMLButtonElement>('undo').disabled = !model.canUndo;
  el<HTMLButtonElement>('redo').disabled = !model.canRedo;
}
/** Records an undo step for the edit about to be made (a paint stroke's cells follow it). */
function snapshot(): void {
  model.snapshot();
  showChanged();
}
/** The panels with a level picker: Level, Layouts, Difficulty and Replays. They all pick the one selected level. */
const LEVEL_PICKERS = ['level', 'layouts', 'review', 'replays'] as const;
/** The level pickers: each level by number and name, marked if it still needs bricks. */
function refreshTabs(): void {
  const { data, selected } = model;
  const unfinished = unfinishedLevels(data);
  for (const picker of LEVEL_PICKERS) {
    const select = el<HTMLSelectElement>(`${picker}-select`);
    while (select.options.length > data.levels.length) select.remove(select.options.length - 1);
    data.levels.forEach((level, i) => {
      const text = `${String(i + 1).padStart(2, '0')} · ${level.name}${unfinished.includes(i + 1) ? ' · needs bricks' : ''}`;
      const option = select.options[i] ?? select.appendChild(new Option('', String(i)));
      if (option.text !== text) option.text = text;
    });
    select.value = String(selected);
    el<HTMLButtonElement>(`${picker}-prev`).disabled = selected === 0;
    el<HTMLButtonElement>(`${picker}-next`).disabled = selected === data.levels.length - 1;
  }
  el('level-number').textContent = String(selected + 1).padStart(2, '0');
  el('level-state').textContent = unfinished.includes(selected + 1)
    ? 'Needs a breakable brick before it can be played.'
    : 'Ready to play.';
  showReadout('level-difficulty', data, selected);
}
function selectLevel(index: number): void {
  model.selectLevel(index);
  render();
}
function renderGrid(): void {
  bricks.show(model.level.rows);
  refreshTabs();
  // The real game scene behind the grid shows the bricks, scenery and arena exactly as the game will.
  scene?.sync(model.data, model.selected);
}
function refreshLayers(): void {
  areas?.refresh();
  lighting?.refresh();
  snakes?.refresh();
  icicles?.refresh();
  scarabs?.refresh();
  ambience?.refresh();
  hazardChoice?.refresh();
}
/** Applies the world's ambience (undefined: clear), with undo. */
function commitAmbience(settings: AmbienceSettings | undefined, message: string): void {
  model.commitAmbience(settings);
  render();
  status(message);
}
/** Shows ambience mid-edit in the scene without touching the world or its undo history. */
function previewAmbience(settings: AmbienceSettings | undefined): void {
  scene?.sync({ ...model.data, ambience: settings }, model.selected);
}
/** Sets the world's own lighting (undefined: standard), with undo. */
function commitLighting(settings: WorldLighting | undefined, message: string): void {
  model.commitLighting(settings);
  render();
  status(message);
}
/** Shows lighting mid-edit in the scene without touching the world or its undo history. */
function previewLighting(settings: WorldLighting | undefined): void {
  scene?.sync({ ...model.data, lighting: settings }, model.selected);
}
/** Replaces the world's hazards (snakes, icicles, scarab nests; undefined: none), with undo. */
function commitHazards(hazards: HazardDef[] | undefined): void {
  model.commitHazards(hazards);
  render();
}
/** Sets the world's hazard, where it is placed and what sets it off (each undefined: none), with undo. */
function commitHazardParts(parts: HazardParts, message: string): void {
  model.commitHazardParts(parts);
  render();
  status(message);
}
/** Shows hazards mid-edit in the scene without touching the world or its undo history. */
function previewHazards(hazards: HazardDef[] | undefined): void {
  scene?.sync(hazards ? { ...model.data, hazards } : model.data, model.selected);
}
/** Applies a ball or paddle play area, with undo. (Reset applies the default shape; an area is never removed.) */
function commitArea(mode: 'ball' | 'paddle', area: PolygonArea): void {
  model.commitArea(mode, area);
  render();
}
function render(): void {
  const { data } = model;
  el<HTMLInputElement>('world-name').value = data.world.name;
  el<HTMLSelectElement>('music').value = data.world.music ?? 'space';
  el<HTMLSelectElement>('tier').value = String(data.world.tier ?? DEFAULT_TIER);
  music.follow();
  el<HTMLInputElement>('level-name').value = model.level.name;
  el<HTMLInputElement>('level-time').value = clock(model.timeLimit);
  el<HTMLSelectElement>('level-picks').value = String(model.picks);
  for (const drop of LEVEL_DROP_NAMES) el<HTMLInputElement>(`level-${drop}`).checked = model.levelDrops.includes(drop);
  el('remove-background').hidden = !data.backgroundImage;
  el('background-info').textContent = data.backgroundImage
    ? 'Included in saves and exports.'
    : 'Upload PNG, JPEG or WebP. The image fills the scene behind the arena; until then it is plain dark.';
  showWorldChoice();
  renderGrid();
  showChanged();
  refreshLayers();
  refreshOverview();
  saveSession();
}
/** The grid of bricks and its palette. A stroke is one undo step, its cells painted after it. */
const bricks = new BrickGrid({
  stroke: snapshot,
  paint: (index, symbol) => {
    if (!model.paint(index, symbol)) return;
    showChanged();
    renderGrid();
  },
});
for (const picker of LEVEL_PICKERS) {
  const select = el<HTMLSelectElement>(`${picker}-select`);
  select.addEventListener('change', () => selectLevel(Number(select.value)));
  el(`${picker}-prev`).addEventListener('click', () => selectLevel(model.selected - 1));
  el(`${picker}-next`).addEventListener('click', () => selectLevel(model.selected + 1));
}
el('world-name').addEventListener('change', () => {
  model.setWorldName(el<HTMLInputElement>('world-name').value);
  render();
});
el('level-name').addEventListener('change', () => {
  model.setLevelName(el<HTMLInputElement>('level-name').value);
  render();
});
el('level-time').addEventListener('change', () => {
  const seconds = parseClock(el<HTMLInputElement>('level-time').value);
  if (!isTimeLimit(seconds)) {
    el<HTMLInputElement>('level-time').value = clock(model.timeLimit);
    status(`Type the time goal as m:ss, from ${clock(TIME_LIMITS.min)} to ${clock(TIME_LIMITS.max)}.`, true);
    return;
  }
  if (seconds !== model.timeLimit) model.setTimeLimit(seconds);
  render();
});
for (let n = 0; n <= DROP.maxPerLevel; n++) el<HTMLSelectElement>('level-picks').add(new Option(String(n)));
el('level-picks').addEventListener('change', () => {
  model.setPicks(Number(el<HTMLSelectElement>('level-picks').value));
  render();
});
for (const drop of LEVEL_DROP_NAMES)
  el(`level-${drop}`).addEventListener('change', () => {
    model.setLevelDrop(drop, el<HTMLInputElement>(`level-${drop}`).checked);
    render();
  });
for (const { tier, label } of WORLD_TIERS) el<HTMLSelectElement>('tier').add(new Option(label, String(tier)));
el('tier').addEventListener('change', () => {
  const value = Number(el<HTMLSelectElement>('tier').value);
  if (!isWorldTier(value)) return;
  model.setTier(value);
  render();
});
for (const track of MUSIC_TRACKS) el<HTMLSelectElement>('music').add(new Option(track.label, track.id));
el('music').addEventListener('change', () => {
  const value = el<HTMLSelectElement>('music').value;
  if (!isMusicTrack(value)) return;
  model.setMusic(value);
  render();
});
const music = new MusicPreview(() => model.data.world.music ?? 'space', status);
el('background-file').addEventListener(
  'change',
  handle(async () => {
    const input = el<HTMLInputElement>('background-file');
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const worldKey = model.data.key;
    try {
      const image = await fitBackground(file);
      // Another world was opened meanwhile: the picture was not for that one.
      if (model.data.key !== worldKey) return;
      model.setBackground(image);
      render();
      status('Background uploaded and cropped to 16:9. Test the level to see it in the game. Save to keep it.');
    } catch (error) {
      report(error);
    }
  }),
);
el('remove-background').addEventListener('click', () => {
  model.removeBackground();
  render();
  status('Removed the background image.');
});
el('fill').addEventListener('click', () => {
  const row = bricks.focusedRow;
  model.fillRow(row, bricks.brush);
  showChanged();
  renderGrid();
  status(`Painted row ${row + 1}. Undo is available.`);
});
el('clear').addEventListener('click', () => {
  model.clearLevel();
  render();
  status('Layout cleared. Undo is available.');
});
function history(backwards: boolean): void {
  if (model.history(backwards)) render();
}
el('undo').addEventListener('click', () => history(true));
el('redo').addEventListener('click', () => history(false));
window.addEventListener('keydown', (event) => {
  if (
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLSelectElement ||
    document.querySelector('dialog[open]')
  )
    return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    history(!event.shiftKey);
  }
});
async function refreshLibrary(): Promise<void> {
  const library = await listWorldFiles();
  savePlace = library.place;
  showSavePlace();
  showChanged();
  // Most recently saved first.
  fileLibrary = [...library.worlds].sort((a, b) => b.modified - a.modified);
  const select = el<HTMLSelectElement>('library');
  // The first option stands for the open world when it is not one of these files (new or imported, not yet saved).
  select.replaceChildren(new Option('', ''));
  fileLibrary.forEach((file) =>
    select.add(
      new Option(`${file.world.world.name}${unfinishedLevels(file.world).length ? ' · draft' : ''}`, file.filename),
    ),
  );
  showWorldChoice();
  if (library.warnings.length) status(`Some world files could not load: ${library.warnings.join(' ')}`, true);
}
/** Shows the open world in the world picker: its file, or (not saved yet) its name. */
function showWorldChoice(): void {
  const select = el<HTMLSelectElement>('library');
  const unsaved = select.options[0];
  if (!unsaved) return;
  unsaved.text = `${model.data.world.name || 'Untitled'} · not saved`;
  unsaved.hidden = !!model.file;
  select.value = model.file?.filename ?? '';
}
function canReplace(): boolean {
  return !saving && (!model.dirty || confirm('Discard unsaved changes to this world?'));
}
/** Opens another world (the game needs both areas: an older draft without them gets the default shapes). */
function replace(...args: Parameters<EditorModel['open']>): void {
  model.open(...args);
  render();
}
el('new').addEventListener('click', () => {
  if (canReplace()) {
    replace(createWorld(crypto.randomUUID()), false);
    status(`Created ${model.data.levels.length} blank levels. Choose a background and start painting.`);
  }
});
el('library').addEventListener('change', () => {
  const filename = el<HTMLSelectElement>('library').value;
  if (!filename || !canReplace()) {
    showWorldChoice();
    return;
  }
  const saved = fileLibrary.find((item) => item.filename === filename);
  if (saved) {
    replace(saved.world, true, saved);
    status(`World loaded from ${savedIn()}.`);
  }
});
el('refresh-library').addEventListener('click', () => {
  void refreshLibrary().catch(report);
});
el('save').addEventListener(
  'click',
  handle(async () => {
    if (saving) return;
    saving = true;
    el<HTMLButtonElement>('save').disabled = true;
    const snapshot = structuredClone(model.data);
    try {
      const saved = await saveWorldFile(snapshot, model.file);
      model.saved(snapshot, saved);
      render();
      const problems = playProblems(snapshot);
      status(
        problems
          ? `Draft saved in ${savedIn()}. Timestamped backup created. Not playable yet: ${problems}.`
          : `World saved for play in ${savedIn()}. Timestamped backup created. Refresh the game to load it.${model.dirty ? ' You have newer unsaved changes.' : ''}`,
      );
      await refreshLibrary();
    } catch (error) {
      report(error);
    } finally {
      saving = false;
      el<HTMLButtonElement>('save').disabled = false;
    }
  }),
);
el('export').addEventListener('click', () => {
  try {
    const value = validateWorld(model.data);
    download(
      new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }),
      `${model.data.world.name.replace(/[^a-z0-9_-]/gi, '-') || 'world'}.json`,
    );
    status('Exported world JSON. Keep this file as a backup or import it in another browser.');
  } catch (error) {
    report(error);
  }
});
el('import').addEventListener('click', () => el<HTMLInputElement>('import-file').click());
el('import-file').addEventListener(
  'change',
  handle(async () => {
    const input = el<HTMLInputElement>('import-file');
    const file = input.files?.[0];
    input.value = '';
    if (!file || !canReplace()) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('World files must be smaller than 2 MB.');
      const imported = validateWorld(JSON.parse(await file.text()));
      if (saving) throw new Error('Wait for the current save to finish before importing.');
      // Import as a copy so a shared file cannot overwrite an existing world.
      imported.key = crypto.randomUUID();
      replace(imported, false);
      status(`World imported as a new copy. Save to add it to ${savedIn()}.`);
    } catch (error) {
      report(error);
    }
  }),
);
/** The views with a board (Layouts, Difficulty, Replays), once the saved statistics have been read. */
let overviews:
  | {
      layouts: ReturnType<typeof layoutsView>;
      difficulty: ReturnType<typeof difficultyView>;
      replays: ReturnType<typeof replaysView>;
    }
  | undefined;
/** Redraws the one showing, if any is. */
function refreshOverview(): void {
  const intent = document.body.dataset.intent as Intent | undefined;
  if (intent && isOverview(intent)) overviews?.[intent].refresh();
}
const remodeller = remodelDialog({
  world: () => model.data,
  apply: (stage, rows) => {
    model.selectLevel(stage);
    model.setRows(rows);
    render();
  },
  measured: () => {
    refreshTabs();
    refreshOverview();
  },
  status,
});
for (const open of document.querySelectorAll('[data-remodel]'))
  open.addEventListener('click', () => remodeller.open(model.selected));
void startStats().then(() => {
  const host: ReviewHost = {
    world: () => model.data,
    selected: () => model.selected,
    select: selectLevel,
    edit: () => setIntent('level'),
    test: testLevel,
    remodel: (stage) => remodeller.open(stage),
    setTime: (seconds) => {
      model.setTimeLimit(seconds);
      render();
    },
    setPicks: (picks) => {
      model.setPicks(picks);
      render();
    },
    setLevelDrop: (drop, on) => {
      model.setLevelDrop(drop, on);
      render();
    },
    watch: (watch) => {
      overviews?.replays.watch(watch);
      setIntent('replays');
    },
    measured: () => {
      refreshTabs();
      if (document.body.dataset.intent !== 'difficulty') refreshOverview();
    },
    status,
  };
  overviews = { layouts: layoutsView(host), difficulty: difficultyView(host), replays: replaysView(host) };
  refreshTabs();
  refreshOverview();
});
for (const id of ['level-difficulty', 'layouts-difficulty', 'replays-difficulty'])
  el(id).addEventListener('click', () => setIntent('difficulty'));
el('test').addEventListener('click', () => testLevel(model.selected));
el('manual-run').addEventListener('click', () => testLevel(0, true));
function testLevel(stage: number, manual = false): void {
  music.stop();
  overviews?.replays.pause();
  try {
    const value = validateWorld(model.data);
    if (manual && playProblems(value)) throw new Error(playProblems(value));
    if (unfinishedLevels(value).includes(stage + 1))
      throw new Error('Add a breakable brick to this level before testing.');
    if (missingAreas(value).length) throw new Error('Draw a ball area and a paddle area before testing.');
    sessionStorage.setItem('refrakt.editor-preview', JSON.stringify(value));
    const preview = el<HTMLDialogElement>('preview');
    const frame = el<HTMLIFrameElement>('game-preview');
    preview.classList.toggle('manual', manual);
    el('close-preview').textContent = manual ? 'End run' : 'Close playtest';
    frame.src = manual ? '../?editorPreview=1&manualRun&debug=0' : `../?editorPreview=1&stage=${stage}`;
    preview.showModal();
    if (manual) {
      collectManual(model.data, refreshOverview, (message) => status(message, true));
      const screen = el('preview-screen');
      void screen.requestFullscreen?.().catch(() => {
        /* The dialog still fills the viewport. */
      });
      frame.focus();
    }
  } catch (error) {
    report(error);
  }
}
function closePreview(): void {
  if (document.fullscreenElement === el('preview-screen')) void document.exitFullscreen().catch(() => {});
  el<HTMLIFrameElement>('game-preview').src = 'about:blank';
  sessionStorage.removeItem('refrakt.editor-preview');
}
el('close-preview').addEventListener('click', () => el<HTMLDialogElement>('preview').close());
el('preview').addEventListener('close', closePreview);
window.addEventListener('beforeunload', (event) => {
  if (model.dirty || statsUnsaved()) {
    event.preventDefault();
    event.returnValue = '';
  }
});

// ------------------------------------------------------------------ the world dialog and view toggles
el('world-button').addEventListener('click', () => el<HTMLDialogElement>('world-dialog').showModal());
el('guides-toggle').addEventListener('change', () => {
  document.body.classList.toggle('no-guides', !el<HTMLInputElement>('guides-toggle').checked);
  saveSession();
});
function setHudHidden(hidden: boolean): void {
  document.body.classList.toggle('hud-hidden', hidden);
  el('show-hud').hidden = !hidden;
  el('hud-toggle').setAttribute('aria-pressed', String(hidden));
  if (hidden) overviews?.replays.pause();
}
el('hud-toggle').addEventListener('click', () => setHudHidden(true));
el('show-hud').addEventListener('click', () => setHudHidden(false));
window.addEventListener('keydown', (event) => {
  if (
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLSelectElement ||
    document.querySelector('dialog[open]')
  )
    return;
  if (event.key.toLowerCase() === 'h' && !event.ctrlKey && !event.metaKey && !event.altKey)
    setHudHidden(!document.body.classList.contains('hud-hidden'));
});

// ------------------------------------------------------------------ the game scene and play-area tools
scene = new EditorScene(el('arena'), el<HTMLCanvasElement>('scene'), model.data);
scene.onLayout = () => {
  bricks.layout((p, z) => scene.project(p, z));
  refreshLayers();
};
scene.onError = (message) => status(message, true);
areas = new AreaEditor(scene, () => model.data, commitArea, status);
snakes = new SnakeEditor(scene, () => model.data, commitHazards, previewHazards, status);
icicles = new IcicleEditor(scene, () => model.data, commitHazards, previewHazards, status);
scarabs = new ScarabEditor(scene, () => model.data, commitHazards, previewHazards, status);
hazardChoice = new HazardChoice(
  () => model.data,
  commitHazardParts,
  // While Hazard is being designed, its panel follows the world's hazard onto that hazard's layer.
  (layer) => {
    if (document.body.dataset.intent === 'hazard' && areas && areas.mode !== layer) areas.setMode(layer);
  },
);
ambience = new AmbienceEditor(scene, () => model.data, commitAmbience, previewAmbience, status);
lighting = new LightingEditor(scene, () => model.data, commitLighting, previewLighting, status);
areas.onModeChange = () => {
  if (areas.mode === 'ball' || areas.mode === 'paddle') arenaMode = areas.mode;
  refreshLayers();
  saveSession();
};

// ------------------------------------------------------------------ the design menu
/**
 * What is being designed (the menu between the world and the level): its panel shows on the left, and the scene
 * takes the pointer for its layer. Level paints the level's bricks; Arena shapes the ball and paddle areas (the
 * last one used); Ambience draws the ambience's lines; Hazard sets what sets off the world's hazard and places it;
 * Lighting places the world's lights and sets its mood, over the level's bricks as the game lights them. Layouts and
 * Difficulty lay every level out on a board over the scene, with the selected one in the panel; Replays plays the
 * attempts at it there.
 */
function setIntent(intent: Intent): void {
  el<HTMLSelectElement>('intent').value = intent;
  document.body.dataset.intent = intent;
  const overview = isOverview(intent);
  if (intent !== 'replays') overviews?.replays.leave();
  for (const view of OVERVIEWS) el(`${view}-tools`).hidden = el(`${view}-board`).hidden = view !== intent;
  // Behind a board the scene shows the level as it plays, for when the panels are hidden (H).
  const showBricks = overview || intent === 'lighting';
  if (scene && scene.showBricks !== showBricks) {
    scene.showBricks = showBricks;
    scene.sync(model.data, model.selected);
  }
  const mode: Mode = overview
    ? 'overview'
    : intent === 'arena'
      ? arenaMode
      : intent === 'hazard'
        ? hazardLayer(model.data.hazard)
        : intent;
  areas?.setMode(mode);
  // What the panel says may have changed while another was showing.
  refreshTabs();
  refreshOverview();
  if (overview) el(`${intent}-board`).querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  saveSession();
}
el('intent').addEventListener('change', () => setIntent(el<HTMLSelectElement>('intent').value as Intent));
// Back to what was being worked on last time: the design menu's choice, Arena's area and the guides now; the world
// and level once the world list has loaded.
if (lastSession.arena === 'ball' || lastSession.arena === 'paddle') arenaMode = lastSession.arena;
if (lastSession.guides === false) {
  el<HTMLInputElement>('guides-toggle').checked = false;
  document.body.classList.add('no-guides');
}
setIntent(INTENTS.includes(lastSession.intent as Intent) ? (lastSession.intent as Intent) : 'level');
render();
// Opens on the world last worked on, or else the most recently saved one (a new one if there are none).
void refreshLibrary()
  .then(() => {
    const last = fileLibrary.find((file) => file.filename === lastSession.world);
    const open = last ?? fileLibrary[0];
    if (open && !model.file && !model.canUndo) {
      replace(open.world, true, open);
      if (last && typeof lastSession.level === 'number') selectLevel(lastSession.level);
      const intent = el<HTMLSelectElement>('intent').selectedOptions[0]?.textContent ?? 'Level';
      status(
        last
          ? `Back where you left off: ${open.world.world.name}, level ${model.selected + 1}, ${intent}.`
          : `Opened ${open.world.world.name}, the most recently saved world. Pick another from the world list at the top.`,
      );
    }
  })
  .catch(report)
  .finally(() => {
    restoring = false;
    saveSession();
  });
scene
  .init()
  .then(() => {
    scene.sync(model.data, model.selected);
    // Only over the loading message: not over an error, or over where the world list reopened.
    if (!el('status').classList.contains('error') && el('status').textContent?.startsWith('Loading'))
      status('Paint bricks on the scene, or pick Arena in the design menu to shape where the ball and paddle can go.');
  })
  .catch((error: unknown) =>
    report(new Error(`The game scene could not start: ${error instanceof Error ? error.message : String(error)}`)),
  );
