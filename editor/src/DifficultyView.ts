import { playProblems, type AuthoredWorld } from '../../src/content/authoredWorlds';
import { isTimeLimit, simulatedPicks, TIME_LIMITS, type LevelDrop } from '../../src/content/levels';
import { clock, parseClock } from '../../src/app/clock';
import { DROP } from '../../src/gameplay/config';
import { POWERUPS } from '../../src/gameplay/powerups/powerUps';
import { timePlayed, TIMES, type Play } from '../../tools/difficulty/play';
import { weights } from '../../tools/difficulty/score';
import {
  assess,
  clearRate,
  clearsWithin,
  differs,
  fromArchive,
  fromResults,
  interval,
  mainCause,
  outcomeName,
  shortDate,
  ROUGH,
  PART_NAMES,
  PARTS,
  TIME_NAMES,
  timeForShare,
  yourScore,
  type Report,
  type Source,
} from './assessment';
import { playComparison } from './PlayComparison';
import { drawChart, type Measure, type Personal } from './DifficultyChart';
import { diagram } from './diagram';
import { button, el, keepFocus, make } from './dom';
import { layouts, worldFingerprint, type Layout } from './layouts';
import { manualKey, manualStats, reached } from './manual';
import { attempts, lastAttempt, latestSimulation, simulations } from './PlaytestStats';
import type { Watch } from './Replays';
import { simulationKey, simulationRunner } from './SimulationRunner';

/** What the views over every level need from the editor. Each of these redraws the view showing. */
export interface ReviewHost {
  world: () => AuthoredWorld;
  selected: () => number;
  select: (stage: number) => void;
  /** Opens the selected level's bricks (Level in the design menu). */
  edit: () => void;
  test: (stage: number) => void;
  /** Opens the dialog that looks for a variation of a level with another difficulty. */
  remodel: (stage: number) => void;
  setTime: (seconds: number) => void;
  setPicks: (picks: number) => void;
  setLevelDrop: (drop: LevelDrop, on: boolean) => void;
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

/** Your results at a level, scored against `reports` on the world from `source`. */
export function personal(
  file: AuthoredWorld,
  stage: number,
  seconds: number,
  reports: Report[],
  source: Source | undefined,
): Personal | undefined {
  const rows = attempts(manualKey(file, stage));
  if (!rows.length) return undefined;
  const yours = { ...manualStats(rows, seconds), runs: rows.length };
  return { ...yours, score: source && yourScore(reports, source.runs, stage, yours) };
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

  /** Reads the world, results and attempts again. */
  function update(): void {
    const file = host.world();
    if (file.key !== shown) baselineChoice = undefined;
    shown = file.key;
    cards = layouts(file);
    ({ source, reports } = worldReports(file, cards));
    you = cards.map(({ seconds }, i) => personal(file, i, seconds, reports, source));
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
    button('manual-run').disabled = !!playProblems(file);
    keepFocus(() => {
      drawTable();
      show();
    });
  }

  function draw(): void {
    if (el('difficulty-board').hidden || !reports.length) return;
    const data = { reports, source, baseline, you, measure, selected: host.selected() };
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

  /** The change in clear rate from the baseline, muted when chance alone could explain it. */
  function clearChange(stage: number): HTMLElement | '' {
    const now = reports[stage].row;
    const before = baseline?.rows[stage];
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

  /** How far your result is from the simulation's, in your colour. Nothing without both, on the same version of the level. */
  function versus(mine: number | undefined, simulated: number, stale: boolean, title: string): HTMLElement | '' {
    if (mine === undefined || stale) return '';
    const mark = make('small', 'mine versus', signed(+(mine - simulated).toFixed(1), 1));
    mark.title = title;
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
    const last = lastAttempt(host.world().key);
    const end = last && reached(last, reports.length);
    body.replaceChildren(
      ...reports.map(({ stage, layout, row, stale, flags }) => {
        const open = make('button', 'review-open', make('span', 'layout-number', String(stage + 1).padStart(2, '0')));
        open.append(layout.level.name);
        if (last && end?.stage === stage) {
          const mark = make('span', 'reached', end.finished ? '⚑ Finished' : '⚑ Reached');
          mark.title = `How far your last manual run got, ${shortDate(last.recordedAt!)}. Its last result: level ${last.stage + 1}, ${outcomeName(last.outcome).toLowerCase()} at ${clock(last.seconds)}.`;
          open.append(mark);
        }
        open.dataset.focus = `row-${stage}`;
        open.addEventListener('click', () => host.select(stage));
        const line = make('tr', stale ? 'stale' : '', make('th', '', open));
        line.querySelector('th')!.scope = 'row';
        line.addEventListener('click', (event) => {
          if (!(event.target as Element).closest('button')) host.select(stage);
        });
        const cell = (...content: (Node | string)[]) => line.append(make('td', '', ...content));
        const mine = you[stage];
        if (row) {
          const before = stale || !changed[stage] ? undefined : baseline?.rows[stage]?.score;
          const change = before === undefined ? 0 : +(row.score - before).toFixed(1);
          cell(
            make('b', '', row.score.toFixed(1)),
            versus(
              mine?.score === undefined ? undefined : +mine.score.toFixed(1),
              row.score,
              stale,
              `You ${mine?.score?.toFixed(1)}, simulation ${row.score.toFixed(1)}, from your clears and times in place of its. Above 0: harder for you.`,
            ),
            change ? make('small', 'change', signed(change, 1)) : '',
          );
          const [from, to] = interval(row.clears, runs);
          cell(make('b', '', percent(clearRate(row.clears, runs))), clearChange(stage));
          line.lastElementChild!.setAttribute('title', `Most likely between ${percent(from)} and ${percent(to)}`);
          cell(
            make('b', '', row.time.toFixed(1)),
            make('small', '', `of ${layout.seconds} s`),
            versus(
              mine && +mine.time.toFixed(1),
              row.time,
              stale,
              `Your median ${mine?.time.toFixed(1)} s, simulation ${row.time.toFixed(1)} s. Above 0: you are slower.`,
            ),
          );
        } else {
          cell('–');
          cell('–');
          cell(make('small', '', `Goal ${layout.seconds} s`));
        }
        const play = row?.play?.all;
        if (play) {
          const cause = mainCause(play);
          cell(make('b', '', cause.name), make('small', '', ` ${cause.detail}`));
          line.lastElementChild!.setAttribute(
            'title',
            `${cause.hint}${cause.detail.endsWith('%') ? ` ${cause.detail} of the time played.` : ''}`,
          );
          cell(percent(play.wasted / (play.shots || 1)));
          line.lastElementChild!.setAttribute(
            'title',
            `${play.wasted.toFixed(0)} of ${play.shots.toFixed(0)} shots an attempt`,
          );
          cell(`${play.gap.toFixed(0)} s`);
          cell(play.losses.toFixed(1));
        } else for (let i = 0; i < 4; i++) cell('–');
        cell(
          mine ? make('b', 'mine', mine.score?.toFixed(1) ?? '') : '–',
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
    const { hp, speed, seconds, introduced } = layout;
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
      tuning(layout, report),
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
      section('Clear rate', clears(row, source.runs));
      section('Failures', failures(row, source.runs));
    }
    section('You', ...mine(stage, seconds));
  }

  function compared(stage: number, row: Report['row']): HTMLElement {
    const file = host.world();
    return playComparison(file, attempts(manualKey(file, stage)), row, source?.runs ?? 0);
  }

  /** The average attempt's time on the clock, split by what it was spent on. */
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

  /** The clear rate with the range it most likely lies in and, where there is a hazard, what it would be without. */
  function clears(row: NonNullable<Report['row']>, runs: number): HTMLElement {
    const table = make('table', 'players');
    const line = (name: string, cleared: number) => {
      const [from, to] = interval(cleared, runs);
      const range = make('small', '', `${percent(from)}–${percent(to)}`);
      range.title = 'Where the true clear rate most likely lies, given this many attempts (95%)';
      const rate = make('b', '', percent(clearRate(cleared, runs)));
      table.append(make('tr', '', make('th', '', name), make('td', '', rate, ' ', range)));
    };
    const { hazard } = host.world();
    line(hazard ? 'As it plays' : 'Attempts cleared', row.clears);
    if (hazard && row.hazard !== undefined)
      line(hazard === 'wisps' ? 'Without wisps' : 'Without the hazard', Math.round(row.clears + row.hazard * runs));
    return table;
  }

  function failures(row: NonNullable<Report['row']>, runs: number): HTMLElement {
    const failed = runs - row.clears;
    const box = make('div', 'failures');
    const ends = row.outcomes;
    let text = failed ? `${failed} of ${runs} attempts fail` : `All ${runs} attempts clear`;
    if (failed && ends)
      text += `: ${ends.clock} on the clock, ${ends.lives} out of lives. Typically ${ends.left} brick${ends.left === 1 ? '' : 's'} left.`;
    else text += '.';
    box.append(make('p', '', text));
    const watch = make('button', '', failed ? 'Watch failures' : 'Watch attempts');
    watch.addEventListener('click', () => {
      host.watch({ simulated: true, failed: failed > 0 });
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
        watch.addEventListener('click', () => host.watch({ recording: replayId }));
        item.append(watch);
      }
      list.append(item);
    }
    const score = you[stage]?.score;
    const summary = `${score === undefined ? '' : `${score.toFixed(1)} · `}${stats.clears} of ${rows.length} cleared · median ${clock(stats.time)}`;
    const text = make('p', '', summary);
    text.title =
      score === undefined
        ? 'Simulate this level to score your attempts on the same scale.'
        : 'On the simulation’s scale: this level’s score with your clears and times in place of the simulated player’s.';
    return [text, list];
  }

  /** The settings that change a level's difficulty without touching its bricks. */
  function tuning({ level, stage, seconds, drops, levelDrops }: Layout, { row, stale }: Report): HTMLElement {
    const time = make('input');
    time.id = 'review-time';
    time.value = clock(seconds);
    time.maxLength = 5;
    time.autocomplete = 'off';
    const pickups = make('select');
    pickups.id = 'review-drops';
    for (let n = 0; n <= DROP.maxPerLevel; n++) pickups.add(new Option(String(n), String(n)));
    pickups.value = String(drops);
    const own = (drop: LevelDrop) => {
      const box = make('input');
      box.id = `review-${drop}`;
      box.type = 'checkbox';
      box.checked = levelDrops.includes(drop);
      box.addEventListener('change', () => host.setLevelDrop(drop, box.checked));
      return box;
    };
    const note = make('p', 'hint');
    const usable = row?.outcomes && source && !stale ? row : undefined;
    const shares = (): string => {
      if (!usable) return 'Run the simulation to see how a new time goal would change the clear rate.';
      const at = [0.5, 0.75, 0.9].flatMap((share) => {
        const t = timeForShare(usable, source!.runs, share);
        return t === null ? [] : [`${percent(share)} by ${clock(Math.ceil(t))}`];
      });
      return at.length
        ? `The simulated player clears: ${at.join(' · ')}`
        : 'Fewer than half the simulated attempts clear within this goal.';
    };
    note.textContent = shares();
    const names = simulatedPicks(level, stage).map((kind) => POWERUPS[kind].name);
    const picked = make('p', 'hint', `The simulated player picks ${names.join(' + ') || 'nothing'}.`);
    picked.title = 'Set by simulationPicks in the world file; otherwise Barrier, Magnet, Multiball, in that order.';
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
      host.setPicks(Number(pickups.value));
    });
    const rows = make(
      'div',
      'control-rows',
      make('label', '', 'Time goal', time),
      make('label', '', 'Power-up picks', pickups),
      make('label', '', 'Extra Life', own('extraLife')),
      make('label', '', 'Slow', own('slow')),
    );
    return make('div', 'tuning', rows, picked, note);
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
  baselines.onchange = () => {
    baselineChoice = baselines.value;
    update();
  };
  button('replays').onclick = () => host.watch({});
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
