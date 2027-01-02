import type { AuthoredWorld } from '../../src/content/authoredWorlds';
import { clock } from '../../src/app/clock';
import type { Timing } from '../../tools/difficulty/player';
import { scaleOf } from '../../tools/difficulty/score';
import type { Batch } from '../../tools/difficulty/simulate';
import { clearRate, components, fromResults } from './assessment';
import { diagram } from './diagram';
import { button, el, input, make } from './dom';
import { layouts, worldFingerprint, type Measurement } from './layouts';
import { latestSimulation, type SavedResults } from './PlaytestStats';
import { defaultTarget, NEAR, remodel, REMODEL_SEEDS, withRows, type Job, type Trial, hpRange } from './remodel';
import { saveRemodelled, simulationKey } from './SimulationRunner';
import type { Reply, Request } from './simulation.worker';

interface RemodelHost {
  world: () => AuthoredWorld;
  /** Puts a remodelled level's bricks in the world, as an edit that can be undone. */
  apply: (stage: number, rows: string[]) => void;
  /** The level's results were kept: the views show them. */
  measured: () => void;
  status: (message: string, error?: boolean) => void;
}

/** Workers that each take the next job as they come free. */
function workerPool(file: AuthoredWorld, stage: number, timing: Timing | undefined, fail: (message: string) => void) {
  const queue: { job: Job; done: (runs: Batch[number]) => void }[] = [];
  const idle: Worker[] = [];
  const busy = new Map<Worker, (runs: Batch[number]) => void>();
  const size = Math.min(8, Math.max(1, Math.floor((navigator.hardwareConcurrency || 4) / 2)));
  const workers = Array.from({ length: size }, () => {
    const worker = new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' });
    worker.onerror = () => fail('Simulation failed to start. Try reloading the editor.');
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if ('error' in data) return fail(data.error);
      const done = busy.get(worker)!;
      busy.delete(worker);
      idle.push(worker);
      next();
      done(data.batch[0]);
    };
    idle.push(worker);
    return worker;
  });
  function next(): void {
    while (idle.length && queue.length) {
      const worker = idle.pop()!;
      const { job, done } = queue.shift()!;
      const { rows, condition, rounds, first } = job;
      busy.set(worker, done);
      const request = { file: withRows(file, stage, rows), condition, rounds, first, stages: [stage], timing };
      worker.postMessage(request satisfies Request);
    }
  }
  return {
    simulate: (job: Job): Promise<Batch[number]> =>
      new Promise((done) => {
        queue.push({ job, done });
        next();
      }),
    close: () => workers.forEach((worker) => worker.terminate()),
  };
}

/**
 * The Remodel dialog: looks for a variation of one level that scores what is asked, and shows it beside the level as
 * it is. Nothing changes until the new layout is used.
 */
export function remodelDialog(host: RemodelHost): { open: (stage: number) => void } {
  const dialog = el<HTMLDialogElement>('remodel-dialog');
  const run = button('remodel-run');
  const use = button('remodel-use');
  const target = input('remodel-target');
  const progress = el<HTMLProgressElement>('remodel-progress');
  const message = el('remodel-status');
  let stage = 0;
  let base: SavedResults | undefined;
  let found: Trial | undefined;
  /** The search under way; a stopped one's late results are ignored. */
  let search: { close: () => void } | undefined;

  function show(side: 'old' | 'new', file: AuthoredWorld, row: Measurement | undefined, runs: number, note = ''): void {
    const layout = layouts(file)[stage];
    const grid = el(`remodel-${side}-grid`);
    grid.replaceChildren();
    diagram(grid, layout);
    if (side === 'new') {
      const before = host.world().levels[stage].rows;
      layout.level.rows.forEach((symbols, r) =>
        Array.from(symbols).forEach((symbol, c) => {
          if ((before[r]?.[c] ?? '.') === symbol) return;
          const mark = make('span', 'layout-changed');
          mark.style.gridArea = `${r + 1} / ${c + 1}`;
          grid.append(mark);
        }),
      );
    }
    el(`remodel-${side}-score`).textContent = row ? row.score.toFixed(1) : '–';
    el(`remodel-${side}-facts`).textContent = [
      row && `${Math.round(100 * clearRate(row.clears, runs))}% clear · median ${clock(row.time)}`,
      `${layout.cells.length} bricks · ${layout.hp} HP`,
      note,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  function clearNew(text: string): void {
    found = undefined;
    use.disabled = true;
    el('remodel-new-grid').replaceChildren(make('p', 'remodel-empty', text));
    el('remodel-new-score').textContent = '–';
    el('remodel-new-facts').textContent = '';
  }
  function showFound(): void {
    if (!found) return;
    show('new', withRows(host.world(), stage, found.rows), found.measurement, found.seeds);
  }
  function stop(text: string): void {
    search?.close();
    search = undefined;
    progress.hidden = true;
    target.disabled = false;
    run.textContent = found ? 'Remodel again' : 'Remodel';
    use.disabled = !found;
    message.textContent = text;
  }

  async function start(): Promise<void> {
    const wanted = Number(target.value);
    if (!base || !target.value || !(wanted >= 3 && wanted <= 9)) {
      message.textContent = 'Type a target from 3 to 9.';
      return;
    }
    const file = { ...host.world(), backgroundImage: undefined };
    const cards = layouts(file);
    const hp = hpRange(
      cards.map((card) => card.hp),
      stage,
    );
    clearNew('Looking for a layout…');
    run.textContent = 'Cancel';
    target.disabled = true;
    progress.hidden = false;
    progress.removeAttribute('value');
    message.textContent = 'Starting simulation…';
    const fail = (text: string) => stop(text);
    try {
      const pool = workerPool(file, stage, base.timing, fail);
      search = pool;
      const best = await remodel({
        file,
        stage,
        target: wanted,
        scale: scaleOf(base.rows.map((row, i) => components(row, cards[i], base!.runs))),
        score: base.rows[stage].score,
        hp,
        simulate: pool.simulate,
        progress: (attempts, nearest) => {
          if (search !== pool) return;
          if (nearest !== found) {
            found = nearest;
            showFound();
          }
          message.textContent =
            `${attempts.toLocaleString()} attempts` +
            (found ? ` · nearest so far ${found.measurement.score.toFixed(1)}` : ' · trying variations');
        },
      });
      if (search !== pool) return;
      found = best;
      showFound();
      if (!best) return stop('No variation of this level could be made. Edit its bricks, then try again.');
      const close = Math.abs(best.score - wanted) <= NEAR;
      const score = best.measurement.score.toFixed(1);
      stop(
        close
          ? `Scores ${score} over ${REMODEL_SEEDS} attempts, for a target of ${wanted.toFixed(1)}.`
          : `The nearest found scores ${score} over ${REMODEL_SEEDS} attempts. Use it and remodel again to get closer. It can have ${hp.min}–${hp.max} HP, to fit between the levels beside it.`,
      );
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  }

  run.addEventListener('click', () => {
    if (search) stop(found ? 'Stopped. This is the nearest found.' : 'Stopped.');
    else void start();
  });
  use.addEventListener('click', () => {
    if (!found || !base) return;
    const { rows, measurement } = found;
    host.apply(stage, [...rows]);
    // Its attempts are the ones a Full run would make, so that run's results stay up to date.
    if (base.runs === REMODEL_SEEDS) saveRemodelled(host.world(), stage, measurement, base);
    host.measured();
    dialog.close();
    host.status(`Level ${stage + 1} remodelled: difficulty ${measurement.score.toFixed(1)}. Undo is available.`);
  });
  dialog.addEventListener('close', () => stop(''));

  return {
    open(level) {
      stage = level;
      const file = host.world();
      const { name } = file.levels[stage];
      el('remodel-title').textContent = `Remodel level ${stage + 1} · ${name}`;
      const last = latestSimulation(simulationKey(file));
      const source = last && fromResults(last);
      const current = source?.settings === worldFingerprint(file) && source.rows.length === file.levels.length;
      const cards = layouts(file);
      base = current && cards[stage].hp > 0 ? last : undefined;
      const row = base?.rows[stage];
      const stale = !!base && !source!.matches(cards[stage]);
      show('old', file, row, base?.runs ?? 0, stale ? 'edited since it was simulated' : '');
      clearNew('The new layout will show here.');
      stop('');
      run.disabled = target.disabled = !base;
      target.value = base
        ? defaultTarget(
            base.rows.map(({ score }) => score),
            stage,
          ).toFixed(1)
        : '';
      const near = [stage - 1, stage + 1].flatMap((i) =>
        base?.rows[i] ? [`level ${i + 1} is ${base.rows[i].score.toFixed(1)}`] : [],
      );
      el('remodel-hint').textContent = near.length ? `For comparison, ${near.join(' and ')}.` : '';
      message.textContent = base
        ? `Tries variations of this level, then simulates the closest ${REMODEL_SEEDS} times. It can take a minute or two.`
        : cards[stage].hp > 0
          ? 'Scores are relative to the rest of the world: run the simulation in Difficulty first.'
          : 'This level needs bricks first.';
      dialog.showModal();
    },
  };
}
