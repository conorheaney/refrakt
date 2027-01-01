import { validateWorld, type AuthoredWorld } from '../../src/content/authoredWorlds';
import { SIM } from '../../src/gameplay/config';
import type { Playback } from '../../src/app/ReplayView';
import type { Condition, Skill } from '../../tools/difficulty/player';
import { button, el, input } from './dom';
import type { Request, ReplayReply, ReplaySeed } from './simulation.worker';
import { manualKey } from './manual';
import { attempts } from './PlaytestStats';
import type { Results } from './SimulationRunner';

export function openReplays(file: AuthoredWorld, stage: number, results?: Results) {
  const dialog = el<HTMLDialogElement>('replay-dialog');
  const frame = el<HTMLIFrameElement>('replay-game');
  const status = el('replay-status');
  const progress = el<HTMLProgressElement>('replay-progress');
  const select = (name: string) => el<HTMLSelectElement>('replay-' + name);
  const level = select('level'),
    source = select('source'),
    condition = select('condition'),
    seed = select('seed'),
    speed = select('speed');
  const watch = button('replay-start'),
    pause = button('replay-pause'),
    restart = button('replay-restart');
  const rounds = results ? results.runs / 3 : 41;
  const failed = input('replay-failed');
  const filter = el('replay-filter');
  const count = el('replay-count');
  const checked = new Map<string, ReplaySeed[]>();
  let trials: ReplaySeed[] = [];
  let scan: Worker | undefined;
  failed.checked = false;
  const message = (payload: object) =>
    frame.contentWindow?.postMessage({ type: 'replay', ...payload }, location.origin);
  let playing = true;
  let generation = 0;
  let playback: Playback | undefined;
  function reset() {
    generation++;
    playback = undefined;
    frame.src = 'about:blank';
    pause.disabled = restart.disabled = true;
    playing = true;
    pause.textContent = 'Pause';
    progress.value = 0;
    status.textContent = 'Choose an attempt and press Watch';
  }
  level.replaceChildren(...file.levels.map((l, i) => new Option(i + 1 + ' · ' + l.name, String(i))));
  level.value = String(stage);
  condition.replaceChildren(
    ...Array.from(selectOptions())
      .filter((o) => file.hazard || o.value !== 'noWisps')
      .map((o) => new Option(o.text, o.value)),
  );
  function selectOptions() {
    return el<HTMLSelectElement>('simulation-condition').options;
  }
  condition.value = el<HTMLSelectElement>('simulation-condition').value;
  function showSeed() {
    reset();
    seed.dataset.failed = String(!seed.disabled && !trials[Number(seed.value)].cleared);
    watch.disabled = seed.disabled;
    status.textContent = seed.disabled
      ? 'All seeds cleared. Uncheck Failed only to watch a clear.'
      : 'Browser replay · ' + (results?.label ?? 'Standard timing') + ' · ' + seed.selectedOptions[0].text;
  }
  function listSeeds() {
    const previous = seed.value;
    const options = [];
    const failures: number[] = [];
    for (let i = 1; i <= rounds; i++) {
      const missed = !trials[i - 1].cleared;
      if (missed) failures.push(i);
      if (failed.checked && !missed) continue;
      const label = missed ? ' · Failed' : ' · Cleared';
      options.push(new Option('Seed ' + i + label, String(i - 1)));
    }
    seed.replaceChildren(...options);
    seed.disabled = !options.length;
    if (!options.length) seed.add(new Option('No failures', ''));
    else if (options.some((o) => o.value === previous)) seed.value = previous;
    else if (failures.length) seed.value = String(failures[0] - 1);
    failed.disabled = false;
    count.textContent = '(' + failures.length + '/' + rounds + ')';
    showSeed();
  }
  function choose() {
    reset();
    scan?.terminate();
    scan = undefined;
    const manual = source.value.startsWith('manual:');
    seed.hidden = condition.hidden = filter.hidden = manual;
    watch.disabled = !manual && !file.levels[+level.value].rows.some((row) => /[^.S]/.test(row));
    if (manual) return;
    seed.replaceChildren();
    count.textContent = '';
    seed.disabled = failed.disabled = true;
    if (watch.disabled) {
      status.textContent = 'Add breakable bricks first';
      return;
    }
    const stage = Number(level.value),
      skill = source.value as Skill,
      control = condition.value as Condition;
    const key = [stage, skill, control].join('/');
    trials = checked.get(key) ?? [];
    if (trials.length) {
      listSeeds();
      return;
    }
    // Generate once for this selection. Watch uses the resulting input stream directly.
    watch.disabled = true;
    seed.add(new Option('Checking seeds…', ''));
    status.textContent = 'Checking ' + rounds + ' seeds for this level…';
    const worker = new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' });
    scan = worker;
    const finish = (error?: string) => {
      if (worker !== scan) return;
      worker.terminate();
      scan = undefined;
      if (error) {
        seed.replaceChildren(new Option('Unavailable', ''));
        status.textContent = error;
        return;
      }
      // Keep at most two selections in memory, even when browsing an entire world.
      if (checked.size >= 2) checked.delete(checked.keys().next().value!);
      checked.set(key, trials);
      listSeeds();
    };
    worker.onerror = () => finish('Could not generate replays. Reopen Replays to retry.');
    worker.onmessage = ({ data }: MessageEvent<ReplayReply>) => {
      if (worker !== scan) return;
      if ('error' in data) return finish(data.error);
      trials.push(data);
      status.textContent = 'Checking browser replays · ' + trials.length + '/' + rounds;
      if (trials.length === rounds) finish();
    };
    worker.postMessage({
      file: {
        ...file,
        backgroundImage: undefined,
        ...(control === 'noWisps' ? { hazard: undefined, hazards: undefined, hazardCues: undefined } : {}),
      },
      condition: control,
      rounds,
      timing: results?.timing,
      selection: { stage, skill },
    } satisfies Request);
  }
  function sources() {
    const current = source.value;
    const recordings = attempts(manualKey(file, +level.value))
      .filter((a) => a.replayId)
      .reverse();
    source.replaceChildren(
      ...recordings.map(
        (a) =>
          new Option(
            'You · ' + a.outcome + ' · ' + a.seconds.toFixed(1) + 's · ' + new Date(a.recordedAt!).toLocaleString(),
            'manual:' + a.replayId,
          ),
      ),
      new Option('Sim · Beginner', 'beginner'),
      new Option('Sim · Intermediate', 'intermediate'),
      new Option('Sim · Expert', 'expert'),
    );
    const skill = el<HTMLSelectElement>('simulation-skill').value;
    if (current && !current.startsWith('manual:')) source.value = current;
    else if (!recordings.length) source.value = skill === 'all' ? 'intermediate' : skill;
    choose();
  }
  level.onchange = sources;
  source.onchange = condition.onchange = choose;
  seed.onchange = showSeed;
  failed.onchange = listSeeds;
  const receive = (event: MessageEvent) => {
    if (
      event.origin !== location.origin ||
      event.source !== frame.contentWindow ||
      event.data?.type !== 'replay' ||
      !playback
    )
      return;
    const data = event.data;
    if (data.ready) {
      message({ playback, speed: Number(speed.value) });
      return;
    }
    if (data.error) {
      status.textContent = data.error;
      return;
    }
    progress.max = data.total;
    progress.value = data.tick;
    restart.disabled = false;
    pause.disabled = data.done;
    status.textContent =
      (data.done ? data.outcome + ' · ' : '') +
      (data.tick * SIM.step).toFixed(1) +
      ' / ' +
      (data.total * SIM.step).toFixed(1) +
      ' s';
  };
  window.addEventListener('message', receive);
  async function load() {
    reset();
    const current = generation;
    status.textContent = 'Loading replay…';
    try {
      const draft = validateWorld(file);
      const idx = +level.value;
      if (source.value.startsWith('manual:')) {
        const response = await fetch('/__playtest-replay?id=' + encodeURIComponent(source.value.slice(7)));
        if (!response.ok) throw Error('Recording unavailable');
        const tape = await response.json();
        if (current !== generation) return;
        if (tape.stage !== idx) throw Error('Recording does not match the level');
        playback = { file: draft, tape };
      } else {
        const control = condition.value as Condition;
        if (control === 'noWisps') {
          delete draft.hazard;
          delete draft.hazards;
          delete draft.hazardCues;
        }
        playback = { file: draft, tape: trials[+seed.value].tape };
      }
      frame.src = '../?editorReplay=1';
    } catch (error) {
      if (current === generation) status.textContent = String(error);
    }
  }
  watch.onclick = () => void load();
  pause.onclick = () => {
    playing = !playing;
    message({ playing });
    pause.textContent = playing ? 'Pause' : 'Resume';
  };
  restart.onclick = () => {
    playing = true;
    pause.textContent = 'Pause';
    pause.disabled = false;
    message({ restart: true, playing });
  };
  speed.onchange = () => message({ speed: Number(speed.value) });
  button('replay-close').onclick = () => dialog.close();
  dialog.onclose = () => {
    scan?.terminate();
    scan = undefined;
    trials = [];
    checked.clear();
    window.removeEventListener('message', receive);
    reset();
  };
  sources();
  dialog.showModal();
}
