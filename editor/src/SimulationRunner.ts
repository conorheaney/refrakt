import { playProblems, type AuthoredWorld } from '../../src/content/authoredWorlds';
import type { Timing } from '../../tools/difficulty/player';
import { measure, rate, type Experiment } from '../../tools/difficulty/score';
import { components, measurementOf, parseKey } from './assessment';
import { button, el, input } from './dom';
import { layouts, simulatedFingerprint, worldFingerprint, type Measurement } from './layouts';
import type { Request, Reply } from './simulation.worker';
import { latestSimulation, saveStats, simulations, type Slot } from './PlaytestStats';

/** The seeds of a Full run, which makes the world's baseline. index.html offers the same number. */
export const FULL_SEEDS = 200;
export type Results = {
  key: string;
  label: string;
  runs: number;
  rows: Measurement[];
  timing?: Timing;
  slot?: Slot;
};
let personal: Timing | undefined;

export const simulationKey = (file: AuthoredWorld): string => 'refrakt.simulation.' + file.key;

/** What a simulation measured: a level's results stand for as long as its own part, and the world's, are unchanged. */
export function resultsKey(file: AuthoredWorld): string {
  return JSON.stringify([file.key, worldFingerprint(file), file.levels.map((l, i) => simulatedFingerprint(l, i))]);
}

/**
 * The levels to simulate so `last` covers the world as it is now, or null when it cannot be brought up to date level
 * by level (the world's settings, the seeds or the timing differ). Every attempt starts afresh on its own level, so the
 * other levels' attempts would come out the same again.
 */
export function outdatedLevels(
  file: AuthoredWorld,
  last: Results | undefined,
  runs: number,
  timing: Timing | undefined,
): number[] | null {
  const key = last && parseKey(last.key);
  if (
    !key ||
    last.runs !== runs ||
    JSON.stringify(last.timing) !== JSON.stringify(timing) ||
    key.settings !== worldFingerprint(file) ||
    key.levels.length !== file.levels.length ||
    last.rows.some((row) => row.blocked === undefined || row.hazard === undefined || !row.play)
  )
    return null;
  return file.levels.flatMap((l, i) => (simulatedFingerprint(l, i) === key.levels[i] ? [] : [i]));
}

/** Puts newly simulated levels among the earlier ones and rates the whole world again: scores are relative to it. */
export function mergeResults(file: AuthoredWorld, experiment: Experiment, stages: number[], earlier: Measurement[]) {
  const rows = [...earlier];
  measure(experiment, stages).forEach((m, i) => {
    rows[stages[i]] = measurementOf(m);
  });
  return rateRows(file, rows, experiment.rounds);
}

function rateRows(file: AuthoredWorld, rows: Measurement[], runs: number): Measurement[] {
  const cards = layouts(file);
  const rated = rate(rows.map((row, i) => components(row, cards[i], runs)));
  return rows.map((row, i) => ({ ...row, score: rated[i].score }));
}

const labelOf = (rows: Measurement[], seeds: number, timing?: Timing): string => {
  const average = rows.reduce((sum, row) => sum + row.score, 0) / rows.length;
  const source = timing ? `${timing.delayMs} ± ${timing.jitterMs} ms` : 'Standard';
  return `World ${average.toFixed(1)}/10 · ${source} · ${seeds} seeds`;
};

/** Keeps what a remodel measured of a level's new layout (in `file`) beside the world's other results. */
export function saveRemodelled(file: AuthoredWorld, stage: number, measured: Measurement, base: Results): void {
  const key = parseKey(base.key)!;
  const levels = key.levels.map((old, i) => (i === stage ? simulatedFingerprint(file.levels[i], i) : old));
  const rows = rateRows(
    file,
    base.rows.map((row, i) => (i === stage ? measured : row)),
    base.runs,
  );
  saveStats(simulationKey(file), {
    key: JSON.stringify([file.key, key.settings, levels]),
    rows,
    runs: base.runs,
    timing: base.timing,
    slot: 'latest',
    label: labelOf(rows, base.runs, base.timing),
    world: file.world.name,
    levels: file.levels.map((l) => l.name),
  });
}

/**
 * The Difficulty panel's simulation controls. A Full run of every level is the world's baseline and replaces the one
 * before; any other run is kept beside it, until the next. Attempts run in workers on a copy of the world taken as they
 * start: it can be edited, and other views used, meanwhile. `changed` is called when results arrive or
 * are reset, and `report` with what came of a run. Call `refresh` after an edit to the world or opening another.
 */
export function simulationRunner(
  read: () => AuthoredWorld,
  changed: () => void,
  report: (message: string, error?: boolean) => void,
) {
  const run = button('run-simulation');
  const all = button('run-all');
  const reset = button('reset-simulation');
  const rounds = el<HTMLSelectElement>('simulation-rounds');
  const timing = el<HTMLSelectElement>('simulation-timing');
  const picker = input('simulation-file');
  const progress = el<HTMLProgressElement>('simulation-progress');
  const status = el('simulation-status');
  const workers: Worker[] = [];
  const latest = () => latestSimulation(simulationKey(read()));
  /** The world these controls were last set for. */
  let shown: string | undefined;
  const profile = () => (timing.value === 'personal' ? personal : undefined);

  function usePersonal(value: Timing) {
    personal = value;
    timing.querySelector('[value=personal]')?.remove();
    timing.add(new Option(`${value.delayMs} ± ${value.jitterMs} ms`, 'personal'), 1);
    timing.value = 'personal';
  }
  /** Another world was opened: its run is over, and its own last run's settings carry on, so edits need only an update. */
  function follow() {
    shown = read().key;
    for (const worker of workers) worker.terminate();
    workers.length = 0;
    const opened = latest();
    if (!opened) return;
    const seeds = String(opened.runs);
    if (Array.from(rounds.options).some((o) => o.value === seeds)) rounds.value = seeds;
    if (opened.timing) usePersonal(opened.timing);
    else timing.value = 'standard';
  }

  /** The newest results that editing some levels has left otherwise up to date, and those levels. */
  function basis(file: AuthoredWorld) {
    for (const results of simulations(simulationKey(file))) {
      const outdated = outdatedLevels(file, results, Number(rounds.value), profile());
      if (outdated) return { results, outdated };
    }
    return undefined;
  }

  function refresh(message?: string) {
    const file = read();
    if (file.key !== shown) follow();
    if (workers.length) return;
    const problem = playProblems(file);
    const last = latest();
    const outdated = basis(file)?.outdated;
    const full = Number(rounds.value) === FULL_SEEDS;
    const some = !!outdated?.length && outdated.length < file.levels.length;
    run.textContent = some
      ? outdated.length === 1
        ? `Update level ${outdated[0] + 1}`
        : `Update ${outdated.length} levels`
      : full
        ? 'Run baseline'
        : 'Run simulation';
    run.title = some
      ? 'Simulate only the levels edited since the last run, then rate the whole world again'
      : full
        ? 'Simulate every level, including unsaved edits. This replaces the world’s baseline.'
        : 'Simulate every level, including unsaved edits';
    all.hidden = !some;
    all.textContent = full ? 'Run baseline' : 'Run all';
    all.title = full ? 'Simulate every level again. This replaces the world’s baseline.' : 'Simulate every level again';
    run.disabled = all.disabled = !!problem;
    rounds.disabled = timing.disabled = false;
    progress.hidden = true;
    reset.hidden = !last;
    const back = simulations(simulationKey(file)).length > 1;
    reset.textContent = back ? 'Back to baseline' : 'Reset';
    reset.title = back ? 'Drop the latest run and show the baseline again' : 'Clear this world’s simulation';
    status.textContent =
      message ||
      problem ||
      (last
        ? `${last.slot === 'baseline' ? 'Baseline' : 'Last run'}: ${last.label}.`
        : 'Simulates every level, including unsaved edits.');
  }
  function stop(message?: string) {
    for (const worker of workers) worker.terminate();
    workers.length = 0;
    refresh(message);
    changed();
  }
  function fail(message: string) {
    stop(message);
    report(message, true);
  }
  reset.onclick = () => {
    const key = simulationKey(read());
    saveStats(key, simulations(key).length > 1 ? { reset: true, slot: 'latest' } : { reset: true });
    stop();
  };
  rounds.onchange = () => refresh();
  timing.onchange = () => {
    if (timing.value === 'load') {
      timing.value = personal ? 'personal' : 'standard';
      picker.value = '';
      picker.click();
    }
    refresh();
  };
  picker.onchange = () => {
    const selected = picker.files?.[0];
    if (!selected) return;
    const reader = new FileReader();
    const world = read().key;
    timing.disabled = run.disabled = all.disabled = true;
    const reject = () => refresh('Choose a valid intermediate.json timing profile.');
    reader.onerror = reject;
    reader.onload = () => {
      if (read().key !== world) return refresh();
      try {
        if (typeof reader.result !== 'string') return reject();
        const { delayMs, jitterMs = 0 } = JSON.parse(reader.result);
        if (
          !Number.isInteger(delayMs) ||
          delayMs < 100 ||
          delayMs > 450 ||
          !Number.isInteger(jitterMs) ||
          jitterMs < 0 ||
          jitterMs > Math.min(delayMs - 75, 650 - delayMs)
        )
          return reject();
        usePersonal({ delayMs, jitterMs });
        refresh();
      } catch {
        reject();
      }
    };
    if (selected.size > 8192) return reject();
    reader.readAsText(selected);
  };

  function start(everything: boolean) {
    const file = structuredClone({ ...read(), backgroundImage: undefined });
    const key = resultsKey(file);
    const seeds = Number(rounds.value);
    const personalTiming = profile();
    const base = everything ? undefined : basis(file);
    const some = !!base?.outdated.length;
    const stages = some ? base!.outdated : file.levels.map((_, i) => i);
    const earlier = some ? base!.results.rows : [];
    const slot: Slot = seeds === FULL_SEEDS && stages.length === file.levels.length ? 'baseline' : 'latest';
    const batches = {} as Experiment['batches'];
    const tasks = file.hazard ? (['fresh', 'noWisps'] as const) : (['fresh'] as const);
    // A level's attempts do not depend on the other levels', so each goes to whichever worker is free. The last levels
    // take longest: they go first.
    const units = stages.flatMap((stage, at) => tasks.map((condition) => ({ stage, at, condition }))).reverse();
    let remaining = units.length;
    for (const condition of tasks) batches[condition] = [];
    rounds.disabled = timing.disabled = true;
    reset.hidden = all.hidden = true;
    run.textContent = 'Cancel';
    run.title = '';
    progress.hidden = false;
    progress.value = 0;
    progress.max = units.length;
    status.textContent = 'Starting simulation…';
    try {
      const size = Math.min(units.length, 8, Math.max(1, Math.floor((navigator.hardwareConcurrency || 4) / 2)));
      for (let n = 0; n < size; n++) {
        const worker = new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' });
        workers.push(worker);
        let unit: (typeof units)[number] | undefined;
        const next = () => {
          unit = units.shift();
          if (!unit) return;
          const { condition, stage } = unit;
          worker.postMessage({
            file,
            condition,
            rounds: seeds,
            stages: [stage],
            timing: personalTiming,
          } satisfies Request);
        };
        worker.onerror = () => {
          if (workers.includes(worker)) fail('Simulation failed to start. Try reloading the editor.');
        };
        worker.onmessage = ({ data }: MessageEvent<Reply>) => {
          if (!workers.includes(worker)) return;
          if ('error' in data) {
            fail(data.error);
            return;
          }
          batches[unit!.condition][unit!.at] = data.batch[0];
          progress.value++;
          status.textContent = `${Math.floor(progress.position * 100)}% · ${(progress.value * seeds).toLocaleString()} attempts`;
          next();
          if (--remaining) return;
          if (!file.hazard) batches.noWisps = batches.fresh;
          try {
            const rows = mergeResults(file, { file, rounds: seeds, batches }, stages, earlier);
            saveStats(simulationKey(file), {
              key,
              rows,
              runs: seeds,
              timing: personalTiming,
              slot,
              label: labelOf(rows, seeds, personalTiming),
              world: file.world.name,
              levels: file.levels.map((l) => l.name),
            });
            stop();
            report(
              slot === 'baseline'
                ? `Simulated every level of ${file.world.name}: this is its baseline now.`
                : stages.length === file.levels.length
                  ? `Simulated every level of ${file.world.name}.`
                  : `Simulated ${stages.length === 1 ? `level ${stages[0] + 1}` : `${stages.length} levels`} of ${file.world.name} again.`,
            );
          } catch (error) {
            fail(String(error));
          }
        };
        next();
      }
    } catch (error) {
      fail(String(error));
    }
  }
  run.onclick = () => {
    if (workers.length) stop('Cancelled · Previous results kept');
    else start(false);
  };
  all.onclick = () => start(true);
  return { refresh };
}
