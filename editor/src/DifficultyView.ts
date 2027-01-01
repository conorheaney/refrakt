import { playProblems, type AuthoredWorld } from '../../src/content/authoredWorlds';
import { isTimeLimit, TIME_LIMITS } from '../../src/content/levels';
import { clock, parseClock } from '../../src/app/clock';
import { DROP } from '../../src/gameplay/config';
import type { Condition } from '../../tools/difficulty/player';
import { timePlayed, TIMES, type Play } from '../../tools/difficulty/play';
import { weights } from '../../tools/difficulty/score';
import {
  assess,
  capital,
  clearRate,
  clearsWithin,
  differs,
  fromArchive,
  fromResults,
  interval,
  mainCause,
  outcomeName,
  ROUGH,
  PART_NAMES,
  PARTS,
  sensitivities,
  SKILLS,
  TIME_NAMES,
  timeForShare,
  type Report,
  type Source,
} from './assessment';
import { playComparison } from './PlayComparison';
import { drawChart, skillColor, type Measure, type Personal } from './DifficultyChart';
import { diagram } from './diagram';
import { button, el, keepFocus, make } from './dom';
import { layouts, worldFingerprint, type Layout } from './layouts';
import { manualKey, manualStats } from './manual';
import { attempts, latestSimulation, simulations } from './PlaytestStats';
import { hazardOption, type Watch } from './Replays';
import { simulationKey, simulationRunner } from './SimulationRunner';

/** What the views over every level need from the editor. Each of these redraws the view showing. */
export interface ReviewHost {
  world: () => AuthoredWorld;
  selected: () => number;
  select: (stage: number) => void;
  /** Opens the selected level's bricks (Level in the design menu). */
  edit: () => void;
  test: (stage: number) => void;
  setTime: (seconds: number) => void;
  setDrops: (drops: number | undefined) => void;
  /** Goes to Replays (in the design menu), on these attempts at the selected level. */
  watch: (watch: Watch) => void;
  /** New simulation results arrived, or were reset: they also show in the other views. */
  measured: () => void;
  status: (message: string, error?: boolean) => void;
}

const percent = (n: number): string => `${Math.round(n * 100)}%`;
const signed = (n: number, digits = 0): string => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n).toFixed(digits)}`;

/** The results on show: the last simulation, or else the report shipped with the editor. */
function activeSource(file: AuthoredWorld): Source | undefined {
  const last = latestSimulation(simulationKey(file));
  return (last && fromResults(last, last.recordedAt)) || fromArchive(file) || undefined;
}
/** Everything else that was measured on this world, newest first. */
function otherSources(file: AuthoredWorld): Source[] {
  const last = latestSimulation(simulationKey(file));
  const earlier = simulations(simulationKey(file)).filter((v) => v !== last);
  const sources = earlier.map((v) => fromResults(v, v.recordedAt));
  if (last) sources.push(fromArchive(file));
  return sources.filter((s): s is Source => s?.rows.length === file.levels.length);
}

export function personal(file: AuthoredWorld, stage: number, seconds: number): Personal | undefined {
  const rows = attempts(manualKey(file, stage));
  return rows.length ? { ...manualStats(rows, seconds), runs: rows.length } : undefined;
}

/** Every level of `file` beside its current results. */
export function worldReports(file: AuthoredWorld, cards = layouts(file)): { source?: Source; reports: Report[] } {
  const source = activeSource(file);
  const usable = source?.rows.length === file.levels.length ? source : undefined;
  return { source: usable, reports: assess(file, cards, usable) };
}

/** A panel's one-line difficulty readout for a level (the button `id`), which leads to Difficulty. */
export function showReadout(id: string, file: AuthoredWorld, stage: number): void {
  const { source, reports } = worldReports(file);
  const { row, stale, flags } = reports[stage];
  const line = button(id);
  const warn = flags.find((f) => f.tone === 'warn');
  line.replaceChildren(
    make('span', '', 'Difficulty'),
    row && source
      ? make('b', '', `${row.score.toFixed(1)} · ${percent(clearRate(row.clears, source.runs))} clear`)
      : make('b', '', 'Not simulated'),
  );
  if (stale || warn) line.append(make('small', '', stale ? 'Edited since the last simulation' : warn!.text));
}

/**
 * Difficulty in the design menu: the world's curve and its levels side by side on the board, and in the panel the
 * selected one's settings and results, with the simulation that measures them.
 */
export function difficultyView(host: ReviewHost): { refresh: () => void } {
  let measure: Measure = 'score';
  const condition = el<HTMLSelectElement>('simulation-condition');
  const baselines = el<HTMLSelectElement>('review-baseline');
  const body = el('review-table').querySelector('tbody')!;
  const panel = el('review-level');
  /** The world on show: a comparison chosen for one means nothing for another. */
  let shown: string | undefined;
  let source: Source | undefined;
  let baseline: Source | undefined;
  let reports: Report[] = [];
  let cards: Layout[] = [];
  let you: (Personal | undefined)[] = [];
  /** Levels that differ from the version compared with. The others' scores only move because scores are relative. */
  let changed: boolean[] = [];
  /** The results to compare with: '' for none, undefined for the last version before this one. */
  let baselineChoice: string | undefined;

  const replay = (watch: Watch = {}): void => host.watch({ condition: condition.value as Condition, ...watch });

  /** Reads the world, results and attempts again. */
  function update(): void {
    const file = host.world();
    if (file.key !== shown) baselineChoice = undefined;
    shown = file.key;
    cards = layouts(file);
    ({ source, reports } = worldReports(file, cards));
    you = cards.map(({ seconds }, i) => personal(file, i, seconds));
    const others = source ? otherSources(file) : [];
    // Two runs of the same version differ only by their seeds or timing: compare with an older version by default.
    const settings = worldFingerprint(file);
    const current = (s: Source) => s.settings === settings && cards.every((layout) => s.matches(layout));
    const earlier = source && current(source) ? others.filter((s) => !current(s)) : [];
    // Best against as many attempts: a few seeds beside many mostly show luck.
    const previous = others.indexOf(earlier.find((s) => s.runs === source?.runs) ?? earlier[0]);
    const chosen = baselineChoice ?? (previous < 0 ? '' : String(previous));
    baselines.replaceChildren(new Option('Nothing', ''), ...others.map((s, i) => new Option(s.label, String(i))));
    baselines.value = chosen;
    baselines.disabled = !others.length;
    baseline = chosen ? others[Number(chosen)] : undefined;
    changed = cards.map((layout) => !!baseline && !(baseline.settings === settings && baseline.matches(layout)));
    hazardOption(condition, file);
    button('manual-run').disabled = !!playProblems(file);
    keepFocus(() => {
      drawTable();
      show();
    });
  }

  function draw(): void {
    if (el('difficulty-board').hidden || !reports.length) return;
    const data = { reports, source, baseline, you, condition: condition.value, measure, selected: host.selected() };
    drawChart(el('review-chart'), data, host.select);
  }
  /** Shows which level is selected. */
  function show(): void {
    draw();
    Array.from(body.rows).forEach((row, i) => {
      row.classList.toggle('selected', i === host.selected());
      const open = row.querySelector('button')!;
      if (i === host.selected()) open.setAttribute('aria-current', 'true');
      else open.removeAttribute('aria-current');
    });
    drawLevel();
  }

  function sampleOf(row: Report['row'], skill: string) {
    return row?.comparisons ? row.comparisons[condition.value]?.[skill] : row;
  }
  /** The change in clear rate from the baseline, muted when chance alone could explain it. */
  function clearChange(stage: number): HTMLElement | '' {
    const now = sampleOf(reports[stage].row, 'all');
    const before = sampleOf(baseline?.rows[stage], 'all');
    if (!now || !before || !source || !baseline || reports[stage].stale) return '';
    const change = 100 * (clearRate(now.clears, source.runs) - clearRate(before.clears, baseline.runs));
    if (!Math.round(change) && !changed[stage]) return '';
    const real = differs(now.clears, source.runs, before.clears, baseline.runs);
    const mark = make('small', real ? 'change real' : 'change', signed(Math.round(change)));
    mark.title = real
      ? 'Percentage points since before'
      : 'Percentage points since before: within chance for this many attempts';
    return mark;
  }

  function drawTable(): void {
    const runs = source?.runs ?? 0;
    const notes = [];
    if (source) notes.push('Scores rank this world’s levels from 3 to 9, so changing one level can shift the others.');
    if (source && runs < ROUGH)
      notes.push(`${runs} attempts a level only show the rough shape: run Full before tuning on a small difference.`);
    if (reports.some(({ row }) => row && !row.play))
      notes.push('Run the simulation to see each level’s main cause, wasted shots, longest gap and lives lost.');
    el('review-note').textContent = notes.join(' ');
    body.replaceChildren(
      ...reports.map(({ stage, layout, row, stale, flags }) => {
        const open = make('button', 'review-open', make('span', 'layout-number', String(stage + 1).padStart(2, '0')));
        open.append(layout.level.name);
        open.dataset.focus = `row-${stage}`;
        open.addEventListener('click', () => host.select(stage));
        const line = make('tr', stale ? 'stale' : '', make('th', '', open));
        line.querySelector('th')!.scope = 'row';
        line.addEventListener('click', (event) => {
          if (!(event.target as Element).closest('button')) host.select(stage);
        });
        const cell = (...content: (Node | string)[]) => line.append(make('td', '', ...content));
        if (row) {
          const before = stale || !changed[stage] ? undefined : baseline?.rows[stage]?.score;
          const change = before === undefined ? 0 : +(row.score - before).toFixed(1);
          cell(make('b', '', row.score.toFixed(1)), change ? make('small', 'change', signed(change, 1)) : '');
          const all = sampleOf(row, 'all');
          const strip = make('span', 'skill-strip');
          const said: string[] = [];
          if (row.comparisons)
            for (const skill of SKILLS) {
              const rate = clearRate(sampleOf(row, skill)?.clears ?? 0, runs / SKILLS.length);
              const dot = make('i');
              dot.style.left = percent(rate);
              dot.style.background = skillColor(skill);
              strip.append(dot);
              said.push(`${capital(skill)} ${percent(rate)}`);
            }
          strip.title = said.join(' · ');
          cell(
            make('b', '', all ? percent(clearRate(all.clears, runs)) : '–'),
            row.comparisons ? strip : '',
            clearChange(stage),
          );
          cell(all ? clock(all.time) : '–', make('small', '', ` of ${clock(layout.seconds)}`));
        } else {
          cell('–');
          cell('–');
          cell(make('small', '', `Goal ${clock(layout.seconds)}`));
        }
        const play = row?.play?.all;
        if (play) {
          const cause = mainCause(play);
          const { beginner, expert } = row.play!;
          cell(make('b', '', cause.name), make('small', '', ` ${cause.detail}`));
          line.lastElementChild!.setAttribute(
            'title',
            `${cause.hint}${cause.detail.endsWith('%') ? ` ${cause.detail} of the time played.` : ''}`,
          );
          cell(percent(play.wasted / (play.shots || 1)));
          line.lastElementChild!.setAttribute(
            'title',
            `${play.wasted.toFixed(0)} of ${play.shots.toFixed(0)} shots an attempt · Beginner ${percent(beginner.wasted / (beginner.shots || 1))} · Expert ${percent(expert.wasted / (expert.shots || 1))}`,
          );
          cell(`${play.gap.toFixed(0)} s`);
          cell(play.losses.toFixed(1));
        } else for (let i = 0; i < 4; i++) cell('–');
        const mine = you[stage];
        cell(
          mine ? make('b', 'mine', mine.score.toFixed(1)) : '–',
          mine ? make('small', '', ` ${mine.clears}/${mine.runs}`) : '',
        );
        const notes = !layout.hp
          ? [make('span', 'flag warn', 'Needs bricks')]
          : stale
            ? [make('span', 'flag edited', 'Edited · simulate to update')]
            : flags.filter((f) => f.tone === 'warn').map((f) => make('span', 'flag warn', f.text));
        if (changed[stage] && !stale && !notes.length) notes.push(make('span', 'flag edited', 'Changed'));
        cell(...notes.slice(0, 1), notes.length > 1 ? make('small', '', ` +${notes.length - 1}`) : '');
        return line;
      }),
    );
  }

  function drawLevel(): void {
    const stage = host.selected();
    const report = reports[stage];
    if (!report) return;
    const { layout, row, stale, flags, parts } = report;
    const { hp, speed, drops, seconds, introduced } = layout;
    const grid = make('div', 'layout-grid');
    diagram(grid, layout);
    const editButton = make('button', '', 'Edit level');
    editButton.addEventListener('click', () => host.edit());
    const test = make('button', '', '▶ Test');
    test.disabled = !hp;
    test.addEventListener('click', () => host.test(stage));
    el('review-tuning').replaceChildren(
      grid,
      make(
        'p',
        'hint',
        `${hp} HP · ${layout.cells.length} bricks · ${speed.toFixed(2)} u/s${introduced.length ? ` · New: ${introduced.join(', ')}` : ''}`,
      ),
      make('div', 'actions', editButton, test),
      tuning(seconds, drops, report),
    );
    panel.replaceChildren();
    const section = (title: string, ...content: (Node | string)[]) => panel.append(make('h3', '', title), ...content);
    if (row && stale)
      panel.append(
        make('p', 'flag-note edited', 'Edited since it was simulated. The results below describe the older version.'),
      );
    if (flags.length)
      section(
        'Stands out',
        ...flags.map((f) => make('p', `flag-note ${f.tone}`, make('b', '', f.text), make('span', '', f.hint))),
      );
    if (row && source && !stale && changed[stage] && baseline?.rows[stage])
      section('Since before', since(row, baseline.rows[stage]));
    section('You and the simulation', compared(stage, stale ? undefined : row));
    if (row && source) {
      if (row.play) section('Where the time goes', ...whereTimeGoes(row.play.all));
      if (parts) {
        const rows = PARTS.map((part) => {
          const most = weights[part] * 100;
          const points = parts[part] * most;
          const bar = make('i');
          bar.style.width = percent(Math.max(0, Math.min(1, parts[part])));
          return make(
            'div',
            'part',
            make('span', '', PART_NAMES[part]),
            make('span', 'bar', bar),
            make('b', '', points.toFixed(0).replace('-', '−')),
            make('small', '', `/ ${most.toFixed(0)}`),
          );
        });
        section(`Why it scores ${row.score.toFixed(1)}`, ...rows);
      }
      if (row.comparisons) section('Players', players(row.comparisons, seconds, stale));
      const costs = sensitivities(row, source.runs, !!host.world().hazard);
      if (costs.length)
        section(
          'Effect on clears',
          ...costs.map(({ name, change }) => {
            const bar = make('i', change > 0 ? 'up' : '');
            bar.style.width = `${Math.min(50, Math.abs(change) * 100)}%`;
            return make(
              'div',
              'part',
              make('span', '', name),
              make('span', 'bar centred', bar),
              make('b', '', signed(Math.round(change * 100))),
              make('small', '', 'pts'),
            );
          }),
        );
      section('Failures', failures(row, source.runs));
    }
    section('You', ...mine(stage, seconds));
  }

  function compared(stage: number, row: Report['row']): HTMLElement {
    const file = host.world();
    return playComparison(file, attempts(manualKey(file, stage)), row, source?.runs ?? 0);
  }

  /** The average Fresh attempt's time on the clock, split by what it was spent on. */
  function whereTimeGoes(play: Play): HTMLElement[] {
    const total = timePlayed(play) || 1;
    const cause = mainCause(play);
    const rows = TIMES.map((name) => {
      const bar = make('i');
      bar.style.width = percent(play.times[name] / total);
      const part = make(
        'div',
        'part',
        make('span', '', TIME_NAMES[name].name),
        make('span', 'bar', bar),
        make('b', '', play.times[name].toFixed(0)),
        make('small', '', 's'),
      );
      part.title = TIME_NAMES[name].hint;
      return part;
    });
    return [
      make('p', 'flag-note note', make('b', '', `Main cause: ${cause.name}`), make('span', '', cause.hint)),
      ...rows,
    ];
  }

  /** The selected level against the version compared with. */
  function since(now: NonNullable<Report['row']>, before: NonNullable<Report['row']>): HTMLElement {
    const table = make('table', 'players');
    const line = (name: string, from: string, to: string) =>
      table.append(make('tr', '', make('th', '', name), make('td', '', from, ' → ', make('b', '', to))));
    const [runs, runsBefore] = [source!.runs, baseline!.runs];
    line('Difficulty', before.score.toFixed(1), now.score.toFixed(1));
    line('Clear rate', percent(clearRate(before.clears, runsBefore)), percent(clearRate(now.clears, runs)));
    line('Median time', clock(before.time), clock(now.time));
    if (!differs(now.clears, runs, before.clears, runsBefore))
      table.append(
        Object.assign(make('caption', '', 'This change in clear rate could be chance.'), {
          title: 'The difference is within what this many attempts would vary by on their own (95%)',
        }),
      );
    return table;
  }

  function players(
    comparisons: NonNullable<NonNullable<Report['row']>['comparisons']>,
    seconds: number,
    stale: boolean,
  ) {
    const each = source!.runs / SKILLS.length;
    const table = make('table', 'players');
    for (const skill of SKILLS) {
      const sample = comparisons[condition.value][skill];
      const [from, to] = interval(sample.clears, each);
      const mark = make('i', 'dot');
      mark.style.color = skillColor(skill);
      const range = make('small', '', `${percent(from)}–${percent(to)}`);
      range.title = 'Where the true clear rate most likely lies, given this many attempts (95%)';
      table.append(
        make(
          'tr',
          '',
          make('th', '', mark, skill[0].toUpperCase() + skill.slice(1)),
          make('td', '', make('b', '', percent(clearRate(sample.clears, each))), ' ', range),
          make('td', '', clock(sample.time), stale ? '' : make('small', '', ` · ${percent(sample.time / seconds)}`)),
        ),
      );
    }
    return table;
  }

  function failures(row: NonNullable<Report['row']>, runs: number): HTMLElement {
    const failed = runs - row.clears;
    const box = make('div', 'failures');
    const ends = row.outcomes;
    let text = failed ? `${failed} of ${runs} Fresh attempts fail` : `All ${runs} Fresh attempts clear`;
    if (failed && ends)
      text += `: ${ends.clock} on the clock, ${ends.lives} out of lives. Typically ${ends.left} brick${ends.left === 1 ? '' : 's'} left.`;
    else text += '.';
    box.append(make('p', '', text));
    const watch = make('button', '', failed ? 'Watch failures' : 'Watch attempts');
    watch.addEventListener('click', () => {
      // The players who fail most have the most to show.
      const fresh = row.comparisons?.fresh;
      const skill = fresh ? [...SKILLS].sort((a, b) => fresh[a].clears - fresh[b].clears)[0] : 'intermediate';
      replay({ skill, condition: 'fresh', failed: failed > 0 });
    });
    box.append(watch);
    return box;
  }

  function mine(stage: number, seconds: number): HTMLElement[] {
    const rows = attempts(manualKey(host.world(), stage)).reverse();
    if (!rows.length)
      return [
        make('p', '', 'No attempts on this version. Manual run records them as you play the world from level 1.'),
      ];
    const stats = manualStats(rows, seconds);
    const list = make('ul', 'attempts');
    for (const attempt of rows.slice(0, 5)) {
      const item = make(
        'li',
        '',
        make('span', attempt.outcome === 'clear' ? 'outcome clear' : 'outcome', outcomeName(attempt.outcome)),
        make('span', '', clock(attempt.seconds)),
        make('small', '', `${attempt.returns} returns`),
      );
      const { replayId } = attempt;
      if (replayId) {
        const watch = make('button', '', '▶ Watch');
        watch.addEventListener('click', () => replay({ recording: replayId }));
        item.append(watch);
      }
      list.append(item);
    }
    const summary = `${stats.score.toFixed(1)}/10 · ${stats.clears} of ${rows.length} cleared · median ${clock(stats.time)}`;
    const text = make('p', '', summary);
    text.title = 'A personal estimate from your failures and median clock use. It is not on the simulation’s scale.';
    return [text, list];
  }

  /** The two settings that change a level's difficulty without touching its bricks. */
  function tuning(seconds: number, drops: number | undefined, { row, stale }: Report): HTMLElement {
    const time = make('input');
    time.id = 'review-time';
    time.value = clock(seconds);
    time.maxLength = 5;
    time.autocomplete = 'off';
    const pickups = make('select');
    pickups.id = 'review-drops';
    pickups.add(new Option('Random', ''));
    for (let n = 0; n <= DROP.maxPerLevel; n++) pickups.add(new Option(String(n), String(n)));
    pickups.value = drops === undefined ? '' : String(drops);
    const note = make('p', 'hint');
    const usable = row?.outcomes && source && !stale ? row : undefined;
    const shares = (): string => {
      if (!usable) return 'Run the simulation to see how a new time goal would change the clear rate.';
      const at = [0.5, 0.75, 0.9].flatMap((share) => {
        const t = timeForShare(usable, source!.runs, share);
        return t === null ? [] : [`${percent(share)} by ${clock(Math.ceil(t))}`];
      });
      return at.length
        ? `Simulated players clear: ${at.join(' · ')}`
        : 'Fewer than half the simulated attempts clear within this goal.';
    };
    note.textContent = shares();
    time.addEventListener('input', () => {
      const typed = parseClock(time.value);
      if (!usable || !isTimeLimit(typed) || typed === seconds) {
        note.textContent = shares();
        return;
      }
      const share = clearsWithin(usable, source!.runs, typed, seconds);
      note.textContent =
        share === null
          ? 'Longer than was simulated: run the simulation to see the effect.'
          : `About ${percent(share)} would clear in ${clock(typed)}, from ${percent(clearRate(usable.clears, source!.runs))} now.`;
    });
    time.addEventListener('change', () => {
      const typed = parseClock(time.value);
      if (!isTimeLimit(typed)) {
        time.value = clock(seconds);
        note.textContent = `Type m:ss, from ${clock(TIME_LIMITS.min)} to ${clock(TIME_LIMITS.max)}.`;
      } else if (typed !== seconds) {
        host.setTime(typed);
      }
    });
    pickups.addEventListener('change', () => {
      host.setDrops(pickups.value === '' ? undefined : Number(pickups.value));
    });
    const rows = make(
      'div',
      'control-rows',
      make('label', '', 'Time goal', time),
      make('label', '', 'Pickups', pickups),
    );
    return make('div', 'tuning', rows, note);
  }
  for (const choice of el('review-measure').querySelectorAll('button')) {
    const mark = () => choice.setAttribute('aria-pressed', String(choice.dataset.measure === measure));
    mark();
    choice.onclick = () => {
      measure = choice.dataset.measure as Measure;
      for (const other of el('review-measure').querySelectorAll('button'))
        other.setAttribute('aria-pressed', String(other === choice));
      draw();
    };
  }
  condition.onchange = () => {
    drawTable();
    show();
  };
  baselines.onchange = () => {
    baselineChoice = baselines.value;
    update();
  };
  button('replays').onclick = () => replay();
  const runner = simulationRunner(
    host.world,
    () => {
      // The comparison was with results that may now be one place further back.
      if (baselineChoice) baselineChoice = undefined;
      update();
      host.measured();
    },
    host.status,
  );
  new ResizeObserver(draw).observe(el('review-chart'));
  return {
    /** After an edit, a manual attempt, or another level or world. */
    refresh: () => {
      update();
      runner.refresh();
    },
  };
}
