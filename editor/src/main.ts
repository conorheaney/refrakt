import './style.css';
import {
  createWorld,
  missingAreas,
  playProblems,
  unfinishedLevels,
  validateWorld,
  type AuthoredWorld,
} from '../../src/content/authoredWorlds';
import { withAreas } from './defaultAreas';
import { UNDO_LIMIT, undoSnapshot } from './undoSnapshot';
import { GRID, ROW_PALETTE } from '../../src/gameplay/config';
import type { LevelDef } from '../../src/content/levels';
import type { PlayAreas, PolygonArea } from '../../src/gameplay/arena/playAreas';
import { AreaEditor, type Mode } from './AreaEditor';
import { SnakeEditor } from './SnakeEditor';
import { IcicleEditor } from './IcicleEditor';
import { ScarabEditor } from './ScarabEditor';
import { AmbienceEditor } from './AmbienceEditor';
import type { AmbienceSettings } from '../../src/gameplay/ambience/settings';
import type { HazardDef } from '../../src/gameplay/hazards/hazards';
import { HazardChoice, hazardLayer, type HazardParts } from './HazardChoice';
import { EditorScene } from './Scene';
import { listWorldFiles, saveWorldFile, type WorldFile } from './WorldFiles';
import { AudioEngine } from '../../src/engine/audio/AudioEngine';
import { Music, type MusicMode } from '../../src/app/audio/Music';
import { isMusicTrack, MUSIC_TRACKS } from '../../src/content/musicTracks';
import { renderMusic, toWav } from '../../src/app/audio/renderMusic';

function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}
const symbols = ['.', '1', '2', '3', 'S', 'X', 'P', 'G'];
const names = ['Eraser', 'Glass', 'Ceramic', 'Armored', 'Steel', 'Explosive', 'Prism', 'Phase'];
let data = createWorld(crypto.randomUUID());
let selected = 0;
let brush = '1';
let dirty = true;
let currentFile: Pick<WorldFile, 'filename' | 'revision'> | null = null;
let fileLibrary: WorldFile[] = [];
let saving = false;
let painting = false;
let strokeSymbol = '1';
let focusedRow = 0;
let undo: AuthoredWorld[] = [];
let redo: AuthoredWorld[] = [];
const cells: HTMLButtonElement[] = [];
// Created once the DOM pieces exist (end of this module); the functions above tolerate their absence.
// eslint-disable-next-line prefer-const
let scene: EditorScene;
let areas: AreaEditor | undefined;
let snakes: SnakeEditor | undefined;
let icicles: IcicleEditor | undefined;
let scarabs: ScarabEditor | undefined;
let ambience: AmbienceEditor | undefined;
let hazardChoice: HazardChoice | undefined;
const paletteButtons: HTMLButtonElement[] = [];
/** What is being designed (the design menu, see setIntent), and which play area Arena shows. */
type Intent = 'level' | 'arena' | 'ambience' | 'hazard';
const INTENTS: readonly Intent[] = ['level', 'arena', 'ambience', 'hazard'];
let arenaMode: 'ball' | 'paddle' = 'ball';

/**
 * What was being worked on when the editor was last open (this browser): the world (by its file), the level, the
 * design menu's choice, Arena's play area and the guides. Restored when the editor opens; unsaved changes are not
 * part of it (a world that was never saved reopens as the most recently saved one).
 */
interface Session {
  world?: string;
  level?: number;
  intent?: Intent;
  arena?: 'ball' | 'paddle';
  guides?: boolean;
}
const SESSION_KEY = 'refrakt.editor-session';
function readSession(): Session {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SESSION_KEY) ?? '{}');
    return value && typeof value === 'object' ? (value as Session) : {};
  } catch {
    return {};
  }
}
const lastSession = readSession();
/** Until the last session has been restored, nothing is saved over it. */
let restoring = true;
function saveSession(): void {
  if (restoring) return;
  const session: Session = {
    world: currentFile?.filename,
    level: selected,
    intent: (document.body.dataset.intent as Intent | undefined) ?? 'level',
    arena: arenaMode,
    guides: !document.body.classList.contains('no-guides'),
  };
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Private mode or storage full: the session just isn't remembered.
  }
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
function markChanged(): void {
  dirty = true;
  el('dirty').textContent = 'Unsaved changes';
  el<HTMLButtonElement>('undo').disabled = undo.length === 0;
  el<HTMLButtonElement>('redo').disabled = redo.length === 0;
}
function snapshot(): void {
  undo.push(undoSnapshot(data));
  if (undo.length > UNDO_LIMIT) undo.shift();
  redo = [];
  markChanged();
}
function changeLevel(patch: Partial<LevelDef>): void {
  data.levels[selected] = { ...data.levels[selected], ...patch };
}
/** The level picker in the top bar: each level by number and name, marked if it still needs bricks. */
function refreshTabs(): void {
  const unfinished = unfinishedLevels(data);
  const select = el<HTMLSelectElement>('level-select');
  data.levels.forEach((level, i) => {
    const text = `${String(i + 1).padStart(2, '0')} · ${level.name}${unfinished.includes(i + 1) ? ' · needs bricks' : ''}`;
    const option = select.options[i] ?? select.appendChild(new Option('', String(i)));
    if (option.text !== text) option.text = text;
  });
  select.value = String(selected);
  el<HTMLButtonElement>('level-prev').disabled = selected === 0;
  el<HTMLButtonElement>('level-next').disabled = selected === data.levels.length - 1;
  el('level-number').textContent = String(selected + 1).padStart(2, '0');
  el('level-state').textContent = unfinished.includes(selected + 1)
    ? 'Needs a breakable brick before it can be played.'
    : 'Ready to play.';
}
function selectLevel(index: number): void {
  selected = Math.max(0, Math.min(data.levels.length - 1, index));
  render();
}
function renderGrid(): void {
  const level = data.levels[selected];
  let count = 0;
  cells.forEach((cell, i) => {
    const row = Math.floor(i / GRID.cols);
    const col = i % GRID.cols;
    const symbol = level.rows[row]?.[col] ?? '.';
    cell.dataset.symbol = symbol;
    cell.textContent = symbol === '.' ? '' : symbol;
    cell.setAttribute('aria-label', `Row ${row + 1}, column ${col + 1}: ${names[symbols.indexOf(symbol)]}`);
    if (symbol !== '.') count++;
  });
  el('count').textContent = `${count} bricks · ${GRID.cols} × ${GRID.rows}`;
  refreshTabs();
  // The real game scene behind the grid shows the bricks, scenery and arena exactly as the game will.
  scene?.sync(data, selected);
}
/** Depth of the bricks' outer front edge (see createBrickGeometry): the outline the game camera shows. */
const BRICK_FACE_Z = GRID.depth / 2 - 0.2;

/**
 * Places each brick cell over the cell as the game camera shows it: every cell is projected on its own at the
 * bricks' front face, so cells sit exactly where the game draws their bricks and nearer (lower) rows come out
 * slightly wider, as in the game. A cell spans its projected mid-height width and its projected height, so
 * neighbouring cells meet without gaps. Each painted cell shows its brick in 2D (see style.css), so the
 * editor's own 3D bricks are hidden (see EditorScene).
 */
function layoutGrid(): void {
  const { cols, cellW, cellH, topY } = GRID;
  cells.forEach((cell, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const x = (col - (cols - 1) / 2) * cellW;
    const y = topY - row * cellH;
    const left = scene.project({ x: x - cellW / 2, y }, BRICK_FACE_Z).x;
    const right = scene.project({ x: x + cellW / 2, y }, BRICK_FACE_Z).x;
    const top = scene.project({ x, y: y + cellH / 2 }, BRICK_FACE_Z).y;
    const bottom = scene.project({ x, y: y - cellH / 2 }, BRICK_FACE_Z).y;
    // The game's glass tint: by row, shifted two along in the outer columns (BrickView.colorOf).
    cell.dataset.tint = String((row + (Math.abs(col - (cols - 1) / 2) > 3.5 ? 2 : 0)) % ROW_PALETTE.length);
    Object.assign(cell.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${right - left}px`,
      height: `${bottom - top}px`,
    });
  });
  refreshLayers();
}
function refreshLayers(): void {
  areas?.refresh();
  snakes?.refresh();
  icicles?.refresh();
  scarabs?.refresh();
  ambience?.refresh();
  hazardChoice?.refresh();
}
/** Applies the world's ambience (undefined: clear), with undo. */
function commitAmbience(settings: AmbienceSettings | undefined, message: string): void {
  snapshot();
  if (settings) data.ambience = structuredClone(settings);
  else delete data.ambience;
  render();
  status(message);
}
/** Shows ambience mid-edit in the scene without touching the world or its undo history. */
function previewAmbience(settings: AmbienceSettings | undefined): void {
  scene?.sync({ ...data, ambience: settings }, selected);
}
/** Replaces the world's hazards (snakes, icicles, scarab nests; undefined: none), with undo. */
function commitHazards(hazards: HazardDef[] | undefined): void {
  snapshot();
  if (hazards?.length) data.hazards = structuredClone(hazards);
  else delete data.hazards;
  render();
}
/** Sets the world's hazard, where it is placed and what sets it off (each undefined: none), with undo. */
function commitHazardParts(parts: HazardParts, message: string): void {
  snapshot();
  for (const key of ['hazard', 'hazards', 'hazardCues'] as const) {
    const value = parts[key];
    if (value === undefined || (Array.isArray(value) && !value.length)) delete data[key];
    else (data as unknown as Record<string, unknown>)[key] = structuredClone(value);
  }
  render();
  status(message);
}
/** Shows hazards mid-edit in the scene without touching the world or its undo history. */
function previewHazards(hazards: HazardDef[] | undefined): void {
  scene?.sync(hazards ? { ...data, hazards } : data, selected);
}
/** Applies a ball or paddle play area, with undo. (Reset applies the default shape; an area is never removed.) */
function commitArea(mode: 'ball' | 'paddle', area: PolygonArea): void {
  snapshot();
  const next: PlayAreas = { ...data.playAreas };
  (next as Record<string, PolygonArea>)[mode] = structuredClone(area);
  data.playAreas = next;
  render();
}
function render(): void {
  el<HTMLInputElement>('world-name').value = data.world.name;
  el<HTMLSelectElement>('music').value = data.world.music ?? 'space';
  if (music) music.track = data.world.music ?? 'space';
  el<HTMLInputElement>('level-name').value = data.levels[selected].name;
  el('remove-background').hidden = !data.backgroundImage;
  el('background-info').textContent = data.backgroundImage
    ? 'Included in saves and exports.'
    : 'Upload PNG, JPEG or WebP. The image fills the scene behind the arena; until then it is plain dark.';
  showWorldChoice();
  renderGrid();
  el<HTMLButtonElement>('undo').disabled = undo.length === 0;
  el<HTMLButtonElement>('redo').disabled = redo.length === 0;
  el('dirty').textContent = dirty ? 'Unsaved changes' : 'Saved in game folder';
  refreshLayers();
  saveSession();
}
function paint(index: number, symbol: string): void {
  const row = Math.floor(index / GRID.cols);
  const col = index % GRID.cols;
  focusedRow = row;
  const rows = Array.from({ length: GRID.rows }, (_, i) => data.levels[selected].rows[i] ?? '.'.repeat(GRID.cols));
  if (rows[row][col] === symbol) return;
  rows[row] = rows[row].slice(0, col) + symbol + rows[row].slice(col + 1);
  changeLevel({ rows });
  markChanged();
  renderGrid();
}
for (let i = 0; i < GRID.cols * GRID.rows; i++) {
  const cell = document.createElement('button');
  cell.className = 'cell';
  cell.type = 'button';
  cell.dataset.index = String(i);
  cell.addEventListener('focus', () => {
    focusedRow = Math.floor(i / GRID.cols);
  });
  cell.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 && event.button !== 2) return;
    event.preventDefault();
    cell.focus();
    snapshot();
    painting = true;
    strokeSymbol = event.button === 2 ? '.' : brush;
    paint(i, strokeSymbol);
  });
  cell.addEventListener('click', (event) => {
    if (event.detail === 0) {
      snapshot();
      paint(i, brush);
    }
  });
  cell.addEventListener('keydown', (event) => {
    const delta: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -GRID.cols, ArrowDown: GRID.cols };
    if (event.key in delta) {
      event.preventDefault();
      cells[Math.max(0, Math.min(cells.length - 1, i + delta[event.key]))].focus();
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      snapshot();
      paint(i, '.');
    }
  });
  cells.push(cell);
  el('grid').append(cell);
}
el('grid').addEventListener('contextmenu', (event) => event.preventDefault());
window.addEventListener('pointermove', (event) => {
  if (!painting) return;
  const target = document.elementFromPoint(event.clientX, event.clientY);
  if (target instanceof HTMLElement && target.classList.contains('cell'))
    paint(Number(target.dataset.index), strokeSymbol);
});
for (const event of ['pointerup', 'pointercancel', 'blur'])
  window.addEventListener(event, () => {
    painting = false;
  });
symbols.forEach((symbol, i) => {
  const button = document.createElement('button');
  const swatch = document.createElement('span');
  swatch.className = 'swatch';
  swatch.dataset.symbol = symbol;
  swatch.textContent = symbol === '.' ? '×' : symbol;
  button.append(swatch, document.createTextNode(names[i]));
  button.setAttribute('aria-pressed', String(symbol === brush));
  button.addEventListener('click', () => {
    brush = symbol;
    paletteButtons.forEach((item, j) => item.setAttribute('aria-pressed', String(symbols[j] === brush)));
  });
  paletteButtons.push(button);
  el('palette').append(button);
});
el('level-select').addEventListener('change', () => selectLevel(Number(el<HTMLSelectElement>('level-select').value)));
el('level-prev').addEventListener('click', () => selectLevel(selected - 1));
el('level-next').addEventListener('click', () => selectLevel(selected + 1));
el('world-name').addEventListener('change', () => {
  snapshot();
  data.world = { ...data.world, name: el<HTMLInputElement>('world-name').value };
  render();
});
el('level-name').addEventListener('change', () => {
  snapshot();
  changeLevel({ name: el<HTMLInputElement>('level-name').value });
  render();
});
for (const track of MUSIC_TRACKS) el<HTMLSelectElement>('music').add(new Option(track.label, track.id));
el('music').addEventListener('change', () => {
  const value = el<HTMLSelectElement>('music').value;
  if (!isMusicTrack(value)) return;
  snapshot();
  data.world = { ...data.world, music: value };
  render();
});
// Music preview: audition the world's soundtrack live in any part (menu or level) at any intensity, or
// save a recording of it.
let audio: AudioEngine | undefined;
let music: Music | undefined;
let listening = 0;
function previewMode(): MusicMode {
  const value = el<HTMLSelectElement>('music-mode').value;
  return value === 'menu' ? value : 'game';
}
function previewIntensity(): number {
  return Number(el<HTMLInputElement>('music-intensity').value);
}
function showIntensity(): void {
  el('music-intensity-value').textContent = `${Math.round(previewIntensity() * 100)}%`;
}
function stopListening(): void {
  if (!listening) return;
  cancelAnimationFrame(listening);
  listening = 0;
  if (audio && !audio.isMuted) audio.toggleMute();
  el('listen').setAttribute('aria-pressed', 'false');
  el('listen').textContent = '▶ Listen';
}
el('listen').addEventListener('click', () => {
  if (listening) {
    stopListening();
    return;
  }
  audio ??= new AudioEngine();
  audio.unlock();
  if (audio.isMuted) audio.toggleMute();
  music ??= new Music(audio);
  music.track = data.world.music ?? 'space';
  music.mode = previewMode();
  music.setIntensity(previewIntensity());
  const tick = (): void => {
    music!.update();
    listening = requestAnimationFrame(tick);
  };
  listening = requestAnimationFrame(tick);
  el('listen').setAttribute('aria-pressed', 'true');
  el('listen').textContent = '■ Stop';
});
el('music-mode').addEventListener('change', () => {
  if (music) music.mode = previewMode();
});
el('music-intensity').addEventListener('input', () => {
  showIntensity();
  music?.setIntensity(previewIntensity());
});
showIntensity();
el('record').addEventListener(
  'click',
  handle(async () => {
    const button = el<HTMLButtonElement>('record');
    const track = data.world.music ?? 'space';
    const mode = previewMode();
    const label = MUSIC_TRACKS.find((item) => item.id === track)?.label.split(' — ')[0] ?? track;
    const part = mode === 'game' ? 'level' : mode;
    button.disabled = true;
    button.textContent = 'Recording…';
    try {
      // A minute of the chosen part, easing in from a calm start to the chosen intensity over the first 15
      // seconds so every layer can be heard arriving.
      const intensity = previewIntensity();
      const buffer = await renderMusic(track, [
        { mode, seconds: 15, from: Math.min(intensity, 0.2), to: intensity },
        { mode, seconds: 45, from: intensity, to: intensity },
      ]);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(toWav(buffer));
      link.download = `${label} - ${part} - ${Math.round(intensity * 100)}%.wav`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      status(`Saved a one-minute recording of ${label} (${part}, ${Math.round(intensity * 100)}%) to your downloads.`);
    } catch (err) {
      status(`Could not record the music: ${err instanceof Error ? err.message : String(err)}`, true);
    } finally {
      button.disabled = false;
      button.textContent = 'Save recording';
    }
  }),
);
el('background-file').addEventListener(
  'change',
  handle(async () => {
    const input = el<HTMLInputElement>('background-file');
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const worldKey = data.key;
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024)
        throw new Error('Choose a PNG, JPEG or WebP under 10 MB.');
      const bitmap = await createImageBitmap(file);
      try {
        if (data.key !== worldKey) return;
        if (bitmap.width > 8192 || bitmap.height > 8192 || bitmap.width * bitmap.height > 32000000)
          throw new Error('Choose an image no larger than 8192 pixels per side and 32 megapixels.');
        // Match the game's 16:9 stage. Flatten alpha and resize to keep saves portable and storage modest.
        const canvas = document.createElement('canvas');
        canvas.width = 1600;
        canvas.height = 900;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Image processing is unavailable in this browser.');
        context.fillStyle = '#10151e';
        context.fillRect(0, 0, 1600, 900);
        const scale = Math.max(1600 / bitmap.width, 900 / bitmap.height);
        const width = bitmap.width * scale;
        const height = bitmap.height * scale;
        context.drawImage(bitmap, (1600 - width) / 2, (900 - height) / 2, width, height);
        let image = canvas.toDataURL('image/jpeg', 0.85);
        if (image.length > 1200000) image = canvas.toDataURL('image/jpeg', 0.65);
        if (image.length > 1200000)
          throw new Error('This image is too detailed to store. Try a smaller or simpler image.');
        snapshot();
        data.backgroundImage = image;
        render();
        status('Background uploaded and cropped to 16:9. Test the level to see it in the game. Save to keep it.');
      } finally {
        bitmap.close();
      }
    } catch (error) {
      report(error);
    }
  }),
);
el('remove-background').addEventListener('click', () => {
  snapshot();
  delete data.backgroundImage;
  render();
  status('Removed the background image.');
});
el('fill').addEventListener('click', () => {
  snapshot();
  for (let col = 0; col < GRID.cols; col++) paint(focusedRow * GRID.cols + col, brush);
  status(`Painted row ${focusedRow + 1}. Undo is available.`);
});
el('clear').addEventListener('click', () => {
  snapshot();
  changeLevel({ rows: Array.from({ length: GRID.rows }, () => '.'.repeat(GRID.cols)) });
  render();
  status('Layout cleared. Undo is available.');
});
function history(backwards: boolean): void {
  const source = backwards ? undo : redo;
  const destination = backwards ? redo : undo;
  const previous = source.pop();
  if (!previous) return;
  destination.push(undoSnapshot(data));
  data = previous;
  markChanged();
  render();
}
el('undo').addEventListener('click', () => history(true));
el('redo').addEventListener('click', () => history(false));
window.addEventListener('keydown', (event) => {
  if (
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLSelectElement ||
    el<HTMLDialogElement>('preview').open
  )
    return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    history(!event.shiftKey);
  }
});
async function refreshLibrary(): Promise<void> {
  const library = await listWorldFiles();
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
  unsaved.text = `${data.world.name || 'Untitled'} · not saved`;
  unsaved.hidden = !!currentFile;
  select.value = currentFile?.filename ?? '';
}
function canReplace(): boolean {
  return !saving && (!dirty || confirm('Discard unsaved changes to this world?'));
}
function replace(next: AuthoredWorld, saved: boolean, file: WorldFile | null = null): void {
  currentFile = file ? { filename: file.filename, revision: file.revision } : null;
  // The game needs both areas; an older draft without them gets the default shapes (saved with the world).
  const { world, added } = withAreas(structuredClone(next));
  data = world;
  selected = 0;
  undo = [];
  redo = [];
  dirty = !saved || added;
  render();
}
el('new').addEventListener('click', () => {
  if (canReplace()) {
    replace(createWorld(crypto.randomUUID()), false);
    status('Created 10 blank levels. Choose a background and start painting.');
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
    status('World loaded from the game folder.');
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
    const snapshot = structuredClone(data);
    try {
      const saved = await saveWorldFile(snapshot, currentFile);
      currentFile = { filename: saved.filename, revision: saved.revision };
      dirty = JSON.stringify(data) !== JSON.stringify(snapshot);
      render();
      const problems = playProblems(snapshot);
      status(
        problems
          ? `Draft saved in the game folder. Timestamped backup created. Not playable yet: ${problems}.`
          : `World saved for play in the game folder. Timestamped backup created. Refresh the game to load it.${dirty ? ' You have newer unsaved changes.' : ''}`,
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
    const value = validateWorld(data);
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${data.world.name.replace(/[^a-z0-9_-]/gi, '-') || 'world'}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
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
      status('World imported as a new copy. Save to add it to the game folder.');
    } catch (error) {
      report(error);
    }
  }),
);
el('test').addEventListener('click', () => {
  stopListening();
  try {
    const value = validateWorld(data);
    if (unfinishedLevels(value).includes(selected + 1))
      throw new Error('Add a breakable brick to this level before testing.');
    if (missingAreas(value).length) throw new Error('Draw a ball area and a paddle area before testing.');
    sessionStorage.setItem('refrakt.editor-preview', JSON.stringify(value));
    el<HTMLIFrameElement>('game-preview').src = `../?editorPreview=1&stage=${selected}`;
    el<HTMLDialogElement>('preview').showModal();
  } catch (error) {
    report(error);
  }
});
function closePreview(): void {
  el<HTMLIFrameElement>('game-preview').src = 'about:blank';
  sessionStorage.removeItem('refrakt.editor-preview');
}
el('close-preview').addEventListener('click', () => el<HTMLDialogElement>('preview').close());
el('preview').addEventListener('close', closePreview);
window.addEventListener('beforeunload', (event) => {
  if (dirty) {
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
}
el('hud-toggle').addEventListener('click', () => setHudHidden(true));
el('show-hud').addEventListener('click', () => setHudHidden(false));
window.addEventListener('keydown', (event) => {
  if (
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLSelectElement ||
    el<HTMLDialogElement>('preview').open
  )
    return;
  if (event.key.toLowerCase() === 'h' && !event.ctrlKey && !event.metaKey && !event.altKey)
    setHudHidden(!document.body.classList.contains('hud-hidden'));
});

// ------------------------------------------------------------------ the game scene and play-area tools
scene = new EditorScene(el('arena'), el<HTMLCanvasElement>('scene'), data);
scene.onLayout = layoutGrid;
scene.onError = (message) => status(message, true);
areas = new AreaEditor(scene, () => data, commitArea, status);
snakes = new SnakeEditor(scene, () => data, commitHazards, previewHazards, status);
icicles = new IcicleEditor(scene, () => data, commitHazards, previewHazards, status);
scarabs = new ScarabEditor(scene, () => data, commitHazards, previewHazards, status);
hazardChoice = new HazardChoice(
  () => data,
  commitHazardParts,
  // While Hazard is being designed, its panel follows the world's hazard onto that hazard's layer.
  (layer) => {
    if (document.body.dataset.intent === 'hazard' && areas && areas.mode !== layer) areas.setMode(layer);
  },
);
ambience = new AmbienceEditor(scene, () => data, commitAmbience, previewAmbience, status);
areas.onModeChange = () => {
  if (areas.mode === 'ball' || areas.mode === 'paddle') arenaMode = areas.mode;
  refreshLayers();
  saveSession();
};

// ------------------------------------------------------------------ the design menu
/**
 * What is being designed (the menu between the world and the level): its panel shows on the left, and the scene
 * takes the pointer for its layer. Level paints the level's bricks; Arena shapes the ball and paddle areas (the
 * last one used); Ambience draws the ambience's lines; Hazard sets what sets off the world's hazard and places it.
 */
function setIntent(intent: Intent): void {
  el<HTMLSelectElement>('intent').value = intent;
  document.body.dataset.intent = intent;
  const mode: Mode = intent === 'arena' ? arenaMode : intent === 'hazard' ? hazardLayer(data.hazard) : intent;
  areas?.setMode(mode);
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
    if (open && !currentFile && undo.length === 0) {
      replace(open.world, true, open);
      if (last && typeof lastSession.level === 'number') selectLevel(lastSession.level);
      const intent = el<HTMLSelectElement>('intent').selectedOptions[0]?.textContent ?? 'Level';
      status(
        last
          ? `Back where you left off: ${open.world.world.name}, level ${selected + 1}, ${intent}.`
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
    scene.sync(data, selected);
    // Only over the loading message: not over an error, or over where the world list reopened.
    if (!el('status').classList.contains('error') && el('status').textContent?.startsWith('Loading'))
      status('Paint bricks on the scene, or pick Arena in the design menu to shape where the ball and paddle can go.');
  })
  .catch((error: unknown) =>
    report(new Error(`The game scene could not start: ${error instanceof Error ? error.message : String(error)}`)),
  );
