import type { AuthoredWorld } from '../../src/content/authoredWorlds';
import { clock } from '../../src/app/clock';
import { GRID } from '../../src/gameplay/config';
import { BrickKind } from '../../src/gameplay/types';
import { BRUSHES, styleBrick } from './BrickGrid';
import { el } from './dom';
import { layouts } from './layouts';
import { simulationRunner } from './SimulationRunner';
import { displayManual } from './manual';
import { openReplays } from './Replays';

type Layout = ReturnType<typeof layouts>[number];

function diagram(grid: HTMLElement, { cells, level }: Layout): void {
  for (const { row, col, kind } of cells) {
    const brick = document.createElement('span');
    const symbol = level.rows[row][col];
    brick.className = 'layout-brick';
    styleBrick(brick, symbol, row, col);
    brick.style.gridArea = `${row + 1} / ${col + 1}`;
    if (kind !== BrickKind.Glass) brick.textContent = symbol;
    grid.append(brick);
  }
}

function showStats(card: HTMLElement, { hp, speed, drops, result }: Layout): void {
  const pickups = drops === undefined ? 'Random drops' : `${drops} pickup${drops === 1 ? '' : 's'}`;
  const values = card.querySelector('.layout-values')!;
  values.textContent = `${hp} HP · ${speed.toFixed(2)} u/s · ${pickups}`;
  values.setAttribute('title', 'Breakable HP · Starting ball speed · Power-up drops');
  const line = card.querySelector('.layout-results')!;
  line.textContent = '';
  if (result) {
    const skill = el<HTMLSelectElement>('simulation-skill').value;
    const condition = el<HTMLSelectElement>('simulation-condition').value;
    const { comparisons } = result;
    const sample = comparisons?.[condition][skill] ?? result;
    const runs = comparisons && skill !== 'all' ? result.runs / 3 : result.runs;
    line.textContent = `${result.score.toFixed(1)}/10 · ${sample.time.toFixed(1)} s · ${sample.clears}/${runs} clears`;
    line.setAttribute('title', `Overall difficulty · Selected median time · Timed clears in ${runs} simulations`);
  }
}

/** Rebuild on opening, from the editor draft including any unsaved changes. */
export function showLayouts(
  data: AuthoredWorld,
  selected: number,
  edit: (stage: number) => void,
  test: (stage: number) => void,
): void {
  const dialog = el<HTMLDialogElement>('layout-dialog');
  const list = el('layout-list');
  const template = el<HTMLTemplateElement>('layout-card');
  el('layout-world').textContent = data.world.name;
  el('layout-error').hidden = true;
  list.replaceChildren();
  list.style.setProperty('--cols', String(GRID.cols));
  list.style.setProperty('--rows', String(GRID.rows));
  const legend = el('layout-legend');
  legend.replaceChildren();
  for (const { symbol, name } of BRUSHES) {
    if (symbol === '.') continue;
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.dataset.symbol = symbol;
    if (symbol !== '1') swatch.textContent = symbol;
    const item = document.createElement('span');
    item.append(swatch, name);
    legend.append(item);
  }

  const cards = layouts(data);
  const filters = el('simulation-filters');
  const key = document.createElement('span');
  key.className = 'layout-key';
  key.textContent = 'Overall difficulty / Median / Clears';
  legend.append(key);
  const control = el<HTMLSelectElement>('simulation-condition').querySelector<HTMLOptionElement>('[value=noWisps]')!;
  control.hidden = !data.hazard;
  control.textContent = data.hazard === 'wisps' ? 'Fresh, no wisps' : 'Fresh, no hazard';
  if (control.hidden && control.selected) el<HTMLSelectElement>('simulation-condition').value = 'fresh';
  cards.forEach((layout, stage) => {
    const { level, counts, hp, seconds, introduced } = layout;
    const card = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
    const open = card.querySelector('button')!;
    const title = `Level ${stage + 1} · ${level.name}`;
    const breakdown = Array.from(counts, ([kind, count]) => `${BrickKind[kind]} × ${count}`).join(' · ');
    open.title = `Edit ${title}\n${breakdown}`;
    open.setAttribute('aria-label', `Edit ${title}, ${clock(seconds)}, ${breakdown}`);
    if (stage === selected) open.setAttribute('aria-current', 'true');
    card.querySelector('.layout-number')!.textContent = String(stage + 1).padStart(2, '0');
    card.querySelector('strong')!.textContent = level.name;
    card.querySelector('time')!.textContent = clock(seconds);
    diagram(card.querySelector('.layout-grid')!, layout);

    const note = card.querySelector('.layout-actions span')!;
    note.textContent = !hp
      ? 'Needs bricks'
      : introduced.length
        ? `New · ${introduced.join(' + ')}`
        : `${layout.cells.length} bricks`;
    note.classList.toggle('intro', hp > 0 && introduced.length > 0);
    const play = card.querySelector<HTMLButtonElement>('.layout-actions button')!;
    play.disabled = !hp;
    play.setAttribute('aria-label', `Test ${title}`);
    play.addEventListener('click', () => test(stage));
    open.addEventListener('click', () => {
      dialog.close();
      edit(stage);
    });
    list.append(card);
  });
  displayManual(data);
  simulationRunner(data, (results) => {
    el('replays').onclick = () => openReplays(data, selected, results);
    filters.hidden = !results && !cards.some((card) => card.result?.comparisons);
    key.hidden = !results && !cards.some((card) => card.result);
    const refresh = () =>
      cards.forEach((card, i) => {
        const result = results ? { ...results.rows[i], layout: '', runs: results.runs } : card.result;
        showStats(list.children[i] as HTMLElement, { ...card, result });
      });
    filters.onchange = refresh;
    refresh();
  });
  dialog.showModal();
  const current = list.querySelector<HTMLButtonElement>('[aria-current]')!;
  current.focus({ preventScroll: true });
  current.closest('article')!.scrollIntoView({ block: 'nearest' });
}
