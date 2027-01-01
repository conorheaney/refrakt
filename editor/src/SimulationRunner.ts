import { playProblems, type AuthoredWorld } from '../../src/content/authoredWorlds';
import { conditions, type Timing } from '../../tools/difficulty/player';
import { score, type Experiment } from '../../tools/difficulty/score';
import { button, el, input } from './dom';
import { levelFingerprint, worldFingerprint } from './layouts';
import type { Request, Reply } from './simulation.worker';
import { latestSimulation, saveStats } from './PlaytestStats';

export type Results = { key: string; label: string; runs: number; rows: ReturnType<typeof score>; timing?: Timing };
let personal: Timing | undefined;

// The scoring range depends on the entire world. Even untouched cards must revert after a draft edit.
export function simulationRunner(file: AuthoredWorld, display: (results?: Results) => void) {
  const key = JSON.stringify([
    file.key,
    worldFingerprint(file),
    file.levels.map((l) => levelFingerprint(l, l.timeLimit ?? 0)),
  ]);
  const run = button('run-simulation');
  const reset = button('reset-simulation');
  const rounds = el<HTMLSelectElement>('simulation-rounds');
  const timing = el<HTMLSelectElement>('simulation-timing');
  const picker = input('simulation-file');
  const progress = el<HTMLProgressElement>('simulation-progress');
  const status = el('simulation-status');
  const dialog = el<HTMLDialogElement>('layout-dialog');
  const problem = playProblems(file);
  const workers: Worker[] = [];
  const storageKey = 'refrakt.simulation.' + file.key;
  let last: Results | undefined = latestSimulation(storageKey);

  function idle(message?: string) {
    for (const worker of workers) worker.terminate();
    workers.length = 0;
    run.textContent = 'Run simulation';
    run.disabled = !!problem;
    button('manual-run').disabled = !!problem;
    rounds.disabled = timing.disabled = false;
    progress.hidden = true;
    const result = last?.key === key ? last : undefined;
    reset.hidden = !result;
    display(result);
    status.textContent = message || problem || result?.label || 'All levels · Includes unsaved edits';
  }
  dialog.onclose = () => idle();
  reset.onclick = () => {
    last = undefined;
    saveStats(storageKey, { reset: true });
    idle();
  };
  timing.onchange = () => {
    if (timing.value !== 'load') return;
    timing.value = personal ? 'personal' : 'standard';
    picker.value = '';
    picker.click();
  };
  picker.onchange = () => {
    const selected = picker.files?.[0];
    if (!selected) return;
    const reader = new FileReader();
    timing.disabled = run.disabled = true;
    const fail = () => idle('Choose a valid intermediate.json timing profile.');
    reader.onerror = fail;
    reader.onload = () => {
      if (!dialog.open || dialog.onclose !== closeHandler) return;
      try {
        if (typeof reader.result !== 'string') return fail();
        const { delayMs, jitterMs = 0 } = JSON.parse(reader.result);
        if (
          !Number.isInteger(delayMs) ||
          delayMs < 100 ||
          delayMs > 450 ||
          !Number.isInteger(jitterMs) ||
          jitterMs < 0 ||
          jitterMs > Math.min(delayMs - 75, 650 - delayMs)
        )
          return fail();
        personal = { delayMs, jitterMs };
        timing.querySelector('[value=personal]')?.remove();
        timing.add(new Option('Personal · ' + delayMs + ' ± ' + jitterMs + ' ms', 'personal'), 1);
        timing.value = 'personal';
        idle();
      } catch {
        fail();
      }
    };
    if (selected.size > 8192) return fail();
    reader.readAsText(selected);
  };
  const closeHandler = dialog.onclose;
  run.onclick = () => {
    if (workers.length) {
      idle('Cancelled · Previous results kept');
      return;
    }
    const seeds = Number(rounds.value);
    const profile = timing.value === 'personal' ? personal : undefined;
    const batches = {} as Experiment['batches'];
    const tasks = conditions.filter((c) => c !== 'noWisps' || file.hazard);
    let remaining = tasks.length;
    rounds.disabled = timing.disabled = true;
    reset.hidden = true;
    run.textContent = 'Cancel';
    button('manual-run').disabled = true;
    progress.hidden = false;
    progress.value = 0;
    progress.max = tasks.length * file.levels.length;
    status.textContent = 'Starting simulation…';
    try {
      for (const condition of tasks) {
        const worker = new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' });
        workers.push(worker);
        worker.onerror = () => {
          if (workers.includes(worker)) idle('Simulation failed to start. Try reloading the editor.');
        };
        worker.onmessage = ({ data }: MessageEvent<Reply>) => {
          if (!workers.includes(worker)) return;
          if ('error' in data) {
            idle(data.error);
            return;
          }
          if ('progress' in data) {
            progress.value++;
            status.textContent =
              Math.floor(progress.position * 100) + '% · ' + (progress.value * seeds * 3).toLocaleString() + ' trials';
            return;
          }
          batches[condition] = data.batch;
          if (--remaining) return;
          if (!file.hazard) batches.noWisps = batches.fresh;
          try {
            const rows = score({ file, rounds: seeds, batches });
            const average = rows.reduce((sum, row) => sum + row.score, 0) / rows.length;
            const source = profile ? profile.delayMs + ' ± ' + profile.jitterMs + ' ms' : 'Standard';
            last = {
              key,
              rows,
              runs: seeds * 3,
              timing: profile,
              label: 'World ' + average.toFixed(1) + '/10 · ' + source + ' · ' + seeds + ' seeds',
            };
            input('layout-stats').checked = true;
            saveStats(storageKey, { ...last, world: file.world.name, levels: file.levels.map((l) => l.name) });
            idle();
          } catch (error) {
            idle(String(error));
          }
        };
        worker.postMessage({
          file: { ...file, backgroundImage: undefined },
          condition,
          rounds: seeds,
          timing: profile,
        } satisfies Request);
      }
    } catch (error) {
      idle(String(error));
    }
  };
  idle();
}
