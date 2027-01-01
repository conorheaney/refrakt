import { clock } from '../../src/app/clock';
import { BrickKind } from '../../src/gameplay/types';
import { BRUSHES } from './BrickGrid';
import { clearRate } from './assessment';
import { personal, showReadout, worldReports, type ReviewHost } from './DifficultyView';
import { diagram } from './diagram';
import { button, el, keepFocus, make } from './dom';
import { layouts, type Layout } from './layouts';

function drawLegend(): void {
  const legend = el('layout-legend');
  for (const { symbol, name } of BRUSHES) {
    if (symbol === '.') continue;
    const swatch = make('span', 'swatch');
    swatch.dataset.symbol = symbol;
    if (symbol !== '1') swatch.textContent = symbol;
    legend.append(make('span', '', swatch, name));
  }
}

/** Layouts in the design menu: every level's bricks on the board, the selected one's details in the panel. */
export function layoutsView(host: ReviewHost): { refresh: () => void } {
  const list = el('layout-list');
  const template = el<HTMLTemplateElement>('layout-card');
  drawLegend();
  button('layouts-edit').addEventListener('click', () => host.edit());
  button('layouts-test').addEventListener('click', () => host.test(host.selected()));
  /** The last card clicked, and when: selecting redraws the cards, so the browser sees no double-click on one. */
  let clicked = { stage: -1, at: 0 };

  function refresh(): void {
    const data = host.world();
    const levels = layouts(data);
    const { source, reports } = worldReports(data, levels);
    const now = levels[host.selected()];
    const pickups = ({ drops, levelDrops }: Layout) =>
      `${drops} pick${drops === 1 ? '' : 's'}` +
      levelDrops.map((drop) => (drop === 'slow' ? ' + Slow' : ' + ♥')).join('');
    el('layouts-facts').textContent = now.hp
      ? `${now.cells.length} bricks · ${now.hp} HP · ${clock(now.seconds)} · ${pickups(now)}`
      : 'Needs a breakable brick before it can be played.';
    button('layouts-test').disabled = !now.hp;
    showReadout('layouts-difficulty', data, host.selected());
    const bricks = levels.reduce((sum, level) => sum + level.cells.length, 0);
    const blank = levels.filter((level) => !level.hp).length;
    el('layouts-summary').textContent =
      `${levels.length} levels · ${bricks} bricks · ${clock(levels.reduce((sum, level) => sum + level.seconds, 0))} in all` +
      (blank ? ` · ${blank} need${blank === 1 ? 's' : ''} bricks` : '');

    const cards = levels.map((layout, stage) => {
      const { level, counts, hp, seconds, introduced, speed } = layout;
      const card = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
      const open = card.querySelector('button')!;
      const title = `Level ${stage + 1} · ${level.name}`;
      const breakdown = Array.from(counts, ([kind, count]) => `${BrickKind[kind]} × ${count}`).join(' · ');
      open.title = `${title}\n${breakdown}`;
      open.dataset.focus = `card-${stage}`;
      open.setAttribute('aria-label', `${title}, ${clock(seconds)}, ${breakdown}`);
      if (stage === host.selected()) open.setAttribute('aria-current', 'true');
      card.querySelector('.layout-number')!.textContent = String(stage + 1).padStart(2, '0');
      card.querySelector('strong')!.textContent = level.name;
      card.querySelector('time')!.textContent = clock(seconds);
      diagram(card.querySelector('.layout-grid')!, layout);

      const values = card.querySelector('.layout-values')!;
      values.textContent = `${hp} HP · ${speed.toFixed(2)} u/s · ${pickups(layout)}`;
      values.setAttribute('title', 'Breakable HP · Starting ball speed · Power-up picks (+ the level’s own drops)');
      const { row, stale } = reports[stage];
      const results = card.querySelector('.layout-results')!;
      if (row && source) {
        const rate = Math.round(100 * clearRate(row.clears, source.runs));
        results.textContent = `Difficulty ${row.score.toFixed(1)} · ${rate}% clear`;
        results.classList.toggle('stale', stale);
        if (stale) results.setAttribute('title', 'Edited since it was simulated');
      }
      const mine = personal(data, stage, seconds, reports, source);
      if (mine)
        card.querySelector('.manual-results')!.textContent =
          `You ${mine.score === undefined ? '' : `${mine.score.toFixed(1)} · `}${mine.clears}/${mine.runs} clears`;

      const note = card.querySelector('.layout-actions span')!;
      note.textContent = !hp
        ? 'Needs bricks'
        : introduced.length
          ? `New · ${introduced.join(' + ')}`
          : `${layout.cells.length} bricks`;
      note.classList.toggle('intro', hp > 0 && introduced.length > 0);
      const edit = card.querySelector<HTMLButtonElement>('[data-do=edit]')!;
      edit.setAttribute('aria-label', `Edit ${title}`);
      edit.addEventListener('click', () => {
        host.select(stage);
        host.edit();
      });
      const shape = card.querySelector<HTMLButtonElement>('[data-do=remodel]')!;
      shape.disabled = !hp;
      shape.setAttribute('aria-label', `Remodel ${title}`);
      shape.addEventListener('click', () => host.remodel(stage));
      const play = card.querySelector<HTMLButtonElement>('[data-do=test]')!;
      play.disabled = !hp;
      play.setAttribute('aria-label', `Test ${title}`);
      play.addEventListener('click', () => host.test(stage));
      open.addEventListener('click', (event) => {
        // A mouse only (detail is 0 from the keyboard, where Enter twice means nothing more).
        const again = event.detail > 0 && clicked.stage === stage && event.timeStamp - clicked.at < 500;
        clicked = { stage, at: event.timeStamp };
        if (again) host.edit();
        else host.select(stage);
      });
      return card;
    });
    keepFocus(() => list.replaceChildren(...cards));
  }
  return { refresh };
}
