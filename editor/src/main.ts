import './style.css';
import {
  createWorld,
  missingAreas,
  playProblems,
  unfinishedLevels,
  validateWorld,
} from '../../src/content/authoredWorlds';
import { EditorModel } from './EditorModel';
import { INTENTS, readSession, writeSession, type Intent } from './session';
import { GLASS_COLOURS, glassColourByRow, GRID, isSandstone } from '../../src/gameplay/config';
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
import { HazardChoice, hazardLayer, type HazardParts } from './HazardChoice';
import { EditorScene } from './Scene';
import { listWorldFiles, saveWorldFile, type SavePlace, type WorldFile } from './WorldFiles';
import { AudioEngine } from '../../src/engine/audio/AudioEngine';
import { Music, type MusicMode } from '../../src/app/audio/Music';
import { isMusicTrack, MUSIC_TRACKS } from '../../src/content/musicTracks';
import { DEFAULT_TIER, isWorldTier, WORLD_TIERS } from '../../src/content/worlds';
import { renderMusic, toWav } from '../../src/app/audio/renderMusic';

function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}
const symbols = ['.', '1', '2', '3', 'S', 'X', 'P', 'G'];
const names = ['Eraser', 'Glass', 'Ceramic', 'Armoured', 'Steel', 'Explosive', 'Prism', 'Phase'];
/** The world being edited, its selected level and its history (EditorModel); this module binds the page to it. */
const model = new EditorModel(createWorld(crypto.randomUUID()));
let brush = '1';
/** What Glass paints: `1` (the rainbow by row) or a colour's letter (GLASS_COLOURS). */
let glassBrush = '1';
const isGlass = (symbol: string): boolean => symbol === '1' || GLASS_COLOURS.some((c) => c.letter === symbol);
/** A glass brick's colour (index into GLASS_COLOURS) as the game shows it, in `row`. */
const glassColour = (symbol: string, row: number): number =>
  symbol === '1' ? glassColourByRow(row) : GLASS_COLOURS.findIndex((c) => c.letter === symbol);
/** What a cell's brick is called, for screen readers. */
function brickName(symbol: string, row: number, sandstone: boolean): string {
  if (symbol === '2') return sandstone ? 'Sandstone ceramic' : 'Terracotta ceramic';
  if (!isGlass(symbol)) return names[symbols.indexOf(symbol)];
  const colour = GLASS_COLOURS[glassColour(symbol, row)].name;
  return symbol === '1' ? `Glass (${colour}, by row)` : `${colour} glass`;
}
const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
/** Mixes sRGB `n` toward white (amount > 0) or black (amount < 0). */
function shade(n: number, amount: number): string {
  const to = amount > 0 ? 255 : 0;
  const c = [16, 8, 0].map((s) => Math.round(((n >> s) & 255) + (to - ((n >> s) & 255)) * Math.abs(amount)));
  return hex((c[0] << 16) | (c[1] << 8) | c[2]);
}
/** A glass brick's look in the grid, in colour `n` (as the other kinds' in style.css). */
const glassLook = (n: number) => ({
  brick: `linear-gradient(${shade(n, 0.38)}, ${hex(n)} 55%, ${shade(n, -0.18)})`,
  glow: `${hex(n)}55`,
});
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
let painting = false;
let strokeSymbol = '1';
let focusedRow = 0;
const cells: HTMLButtonElement[] = [];
// Created once the DOM pieces exist (end of this module); the functions above tolerate their absence.
let scene: EditorScene;
let areas: AreaEditor | undefined;
let snakes: SnakeEditor | undefined;
let icicles: IcicleEditor | undefined;
let scarabs: ScarabEditor | undefined;
let ambience: AmbienceEditor | undefined;
let lighting: LightingEditor | undefined;
let hazardChoice: HazardChoice | undefined;
const paletteButtons: HTMLButtonElement[] = [];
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
/** The level picker in the top bar: each level by number and name, marked if it still needs bricks. */
function refreshTabs(): void {
  const { data, selected } = model;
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
  model.selectLevel(index);
  render();
}
function renderGrid(): void {
  const level = model.level;
  let count = 0;
  cells.forEach((cell, i) => {
    const row = Math.floor(i / GRID.cols);
    const col = i % GRID.cols;
    const symbol = level.rows[row]?.[col] ?? '.';
    cell.dataset.symbol = symbol;
    cell.textContent = symbol === '.' ? '' : symbol;
    const sandstone = symbol === '2' && isSandstone(col, row);
    cell.classList.toggle('sandstone', sandstone);
    cell.setAttribute('aria-label', `Row ${row + 1}, column ${col + 1}: ${brickName(symbol, row, sandstone)}`);
    // Glass takes the game's colour (BrickView.colorOf): its own, or the rainbow by row.
    const look = isGlass(symbol) ? glassLook(GLASS_COLOURS[glassColour(symbol, row)].hex) : null;
    cell.style.setProperty('--brick', look?.brick ?? '');
    cell.style.setProperty('--glow', look?.glow ?? '');
    if (symbol !== '.') count++;
  });
  el('count').textContent = `${count} bricks · ${GRID.cols} × ${GRID.rows}`;
  refreshTabs();
  // The real game scene behind the grid shows the bricks, scenery and arena exactly as the game will.
  scene?.sync(model.data, model.selected);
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
  if (music) music.track = data.world.music ?? 'space';
  el<HTMLInputElement>('level-name').value = model.level.name;
  el('remove-background').hidden = !data.backgroundImage;
  el('background-info').textContent = data.backgroundImage
    ? 'Included in saves and exports.'
    : 'Upload PNG, JPEG or WebP. The image fills the scene behind the arena; until then it is plain dark.';
  showWorldChoice();
  renderGrid();
  showChanged();
  refreshLayers();
  saveSession();
}
function paint(index: number, symbol: string): void {
  focusedRow = Math.floor(index / GRID.cols);
  if (!model.paint(index, symbol)) return;
  showChanged();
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
  button.addEventListener('click', () => setBrush(symbol === '1' ? glassBrush : symbol));
  paletteButtons.push(button);
  el('palette').append(button);
});
// Glass's colours: the rainbow by row, or one colour.
const glassButtons = [
  { symbol: '1', label: 'Rainbow by row' },
  ...GLASS_COLOURS.map((c) => ({ symbol: c.letter as string, label: c.name })),
].map(({ symbol, label }) => {
  const button = document.createElement('button');
  button.className = 'glass-colour';
  button.dataset.symbol = symbol;
  button.title = label;
  button.setAttribute('aria-label', `Glass: ${label}`);
  const colour = GLASS_COLOURS.find((c) => c.letter === symbol);
  if (colour) button.style.background = glassLook(colour.hex).brick;
  button.addEventListener('click', () => {
    glassBrush = symbol;
    setBrush(symbol);
  });
  el('glass-colours').append(button);
  return button;
});
/** Paints with `symbol` from now on, and shows it chosen. */
function setBrush(symbol: string): void {
  brush = symbol;
  paletteButtons.forEach((item, j) =>
    item.setAttribute('aria-pressed', String(symbols[j] === brush || (symbols[j] === '1' && isGlass(brush)))),
  );
  glassButtons.forEach((item) => item.setAttribute('aria-pressed', String(item.dataset.symbol === glassBrush)));
  // Glass's swatch shows the colour it paints.
  const swatch = paletteButtons[symbols.indexOf('1')].querySelector<HTMLElement>('.swatch')!;
  const colour = GLASS_COLOURS.find((c) => c.letter === glassBrush);
  swatch.style.background = colour ? glassLook(colour.hex).brick : '';
  swatch.textContent = glassBrush;
}
setBrush(brush);
el('level-select').addEventListener('change', () => selectLevel(Number(el<HTMLSelectElement>('level-select').value)));
el('level-prev').addEventListener('click', () => selectLevel(model.selected - 1));
el('level-next').addEventListener('click', () => selectLevel(model.selected + 1));
el('world-name').addEventListener('change', () => {
  model.setWorldName(el<HTMLInputElement>('world-name').value);
  render();
});
el('level-name').addEventListener('change', () => {
  model.setLevelName(el<HTMLInputElement>('level-name').value);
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
  music.track = model.data.world.music ?? 'space';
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
    const track = model.data.world.music ?? 'space';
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
    const worldKey = model.data.key;
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024)
        throw new Error('Choose a PNG, JPEG or WebP under 10 MB.');
      const bitmap = await createImageBitmap(file);
      try {
        if (model.data.key !== worldKey) return;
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
        model.setBackground(image);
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
  model.removeBackground();
  render();
  status('Removed the background image.');
});
el('fill').addEventListener('click', () => {
  model.fillRow(focusedRow, brush);
  showChanged();
  renderGrid();
  status(`Painted row ${focusedRow + 1}. Undo is available.`);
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
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${model.data.world.name.replace(/[^a-z0-9_-]/gi, '-') || 'world'}.json`;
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
      status(`World imported as a new copy. Save to add it to ${savedIn()}.`);
    } catch (error) {
      report(error);
    }
  }),
);
el('test').addEventListener('click', () => {
  stopListening();
  try {
    const value = validateWorld(model.data);
    if (unfinishedLevels(value).includes(model.selected + 1))
      throw new Error('Add a breakable brick to this level before testing.');
    if (missingAreas(value).length) throw new Error('Draw a ball area and a paddle area before testing.');
    sessionStorage.setItem('refrakt.editor-preview', JSON.stringify(value));
    el<HTMLIFrameElement>('game-preview').src = `../?editorPreview=1&stage=${model.selected}`;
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
  if (model.dirty) {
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
scene = new EditorScene(el('arena'), el<HTMLCanvasElement>('scene'), model.data);
scene.onLayout = layoutGrid;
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
 * Lighting places the world's lights and sets its mood, over the level's bricks as the game lights them.
 */
function setIntent(intent: Intent): void {
  el<HTMLSelectElement>('intent').value = intent;
  document.body.dataset.intent = intent;
  if (scene && scene.showBricks !== (intent === 'lighting')) {
    scene.showBricks = intent === 'lighting';
    scene.sync(model.data, model.selected);
  }
  const mode: Mode = intent === 'arena' ? arenaMode : intent === 'hazard' ? hazardLayer(model.data.hazard) : intent;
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
