import { validateWorld, type AuthoredWorld } from '../../src/content/authoredWorlds';
import type { Recording } from '../../src/gameplay/Replay';
import { clock } from '../../src/app/clock';
import type { Attempt } from '../../src/app/recordAttempts';
import type { Condition, Skill } from '../../tools/difficulty/player';
import { outcomeName, shortDate } from './assessment';
import { button, el, make } from './dom';
import { manualKey } from './manual';
import { attempts, latestSimulation } from './PlaytestStats';
import { ReplayPlayer } from './ReplayPlayer';
import { tailSeconds } from './runTrace';
import { showReadout, type ReviewHost } from './DifficultyView';
import { FULL_SEEDS, resultsKey, simulationKey } from './SimulationRunner';
import type { Request, ReplayReply, ReplaySeed } from './simulation.worker';

/** What to show. */
export interface Watch {
  skill?: Skill;
  condition?: Condition;
  /** List only failures, and play the first. */
  failed?: boolean;
  /** One of your own recordings, to play at once. */
  recording?: string;
}
interface Item {
  name: string;
  outcome: Attempt['outcome'];
  seconds: number;
  detail: string;
  /** A simulated attempt, or the id of a recording of yours (undefined: it was not recorded). */
  seed?: ReplaySeed;
  recording?: string;
}
type Show = 'all' | 'failed' | 'cleared';

const middle = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** Names the hazard in a list of players' states, and offers playing without it only where there is one. */
export function hazardOption(states: HTMLSelectElement, file: AuthoredWorld): void {
  const option = states.querySelector<HTMLOptionElement>('[value=noWisps]')!;
  option.hidden = option.disabled = !file.hazard;
  option.textContent = file.hazard === 'wisps' ? 'Fresh, no wisps' : 'Fresh, no hazard';
  if (!file.hazard && states.value === 'noWisps') states.value = 'fresh';
}

/**
 * Replays in the design menu: the attempts at the selected level in the panel, and the chosen one on the board. The
 * attempts listed and the one playing are kept until the level is edited or another is selected.
 */
export function replaysView(host: ReviewHost) {
  const source = el<HTMLSelectElement>('replay-source');
  const condition = el<HTMLSelectElement>('replay-condition');
  const list = el('replay-list');
  const summary = el('replay-summary');
  const filters = el('replay-filter').querySelectorAll('button');
  const player = new ReplayPlayer();
  const checked = new Map<string, Item[]>();
  /** The world and level whose attempts are listed, and what they were listed for. */
  let file = host.world();
  let at = 0;
  let listedFor: string | undefined;
  let items: Item[] = [];
  let current = -1;
  let show: Show = 'all';
  let scan: Worker | undefined;
  let choice = 0;
  /** Play the first attempt listed, or this recording, as soon as it is known. */
  let playFirst = false;
  let recording: string | undefined;

  /** The world as these attempts are played: without its hazard for the no-hazard players. */
  const played = (): AuthoredWorld =>
    isManual() || condition.value !== 'noWisps'
      ? file
      : { ...file, hazard: undefined, hazards: undefined, hazardCues: undefined };
  const isManual = () => source.value === 'manual';
  const shown = (item: Item) => show === 'all' || (item.outcome === 'clear') === (show === 'cleared');

  function stopScan(): void {
    scan?.terminate();
    scan = undefined;
  }

  function drawList(): void {
    const focused = list.contains(document.activeElement);
    list.replaceChildren(
      ...items.flatMap((item, i) => {
        if (!shown(item)) return [];
        const open = make(
          'button',
          '',
          make('span', '', item.name),
          make('span', item.outcome === 'clear' ? 'outcome clear' : 'outcome', outcomeName(item.outcome)),
          make('small', '', item.detail),
          make('small', '', clock(item.seconds)),
        );
        open.disabled = !item.seed && !item.recording;
        if (open.disabled) open.title = 'This attempt was made before recordings were kept';
        if (i === current) open.setAttribute('aria-current', 'true');
        open.addEventListener('click', () => void pick(i, true));
        return [open];
      }),
    );
    const now = list.querySelector<HTMLElement>('[aria-current]');
    now?.scrollIntoView({ block: 'nearest' });
    if (focused) now?.focus();
    const watchable = items.filter((item) => shown(item) && (item.seed || item.recording)).length;
    button('replay-prev').disabled = button('replay-next').disabled = watchable < 2;
  }

  function summarise(): void {
    const failures = items.filter((item) => item.outcome !== 'clear').length;
    const counts = { all: items.length, failed: failures, cleared: items.length - failures };
    filters.forEach((b) => {
      const key = b.dataset.show as Show;
      b.textContent = `${key[0].toUpperCase() + key.slice(1)} ${counts[key]}`;
      b.setAttribute('aria-pressed', String(key === show));
    });
    if (!items.length) {
      summary.textContent = isManual()
        ? 'No attempts on this version of the level. Manual run, in Difficulty, records them.'
        : '';
      return;
    }
    const tails = items.flatMap((item) => (item.seed ? (tailSeconds(item.seed.trace) ?? []) : []));
    summary.textContent =
      (failures ? `${failures} of ${items.length} failed.` : `All ${items.length} cleared.`) +
      (tails.length ? ` The last 3 bricks typically take ${middle(tails).toFixed(1)} s.` : '');
    if (items.length && !items.some(shown)) summary.textContent += ` None ${show}.`;
  }

  function listed(): void {
    summarise();
    // Open on a failure: that is what there is to learn from.
    const usable = items
      .map((item, i) => (shown(item) && (item.seed || item.recording) ? i : -1))
      .filter((i) => i >= 0);
    const wanted = items.findIndex((item) => item.recording && item.recording === recording);
    const first = wanted >= 0 ? wanted : (usable.find((i) => items[i].outcome !== 'clear') ?? usable[0] ?? -1);
    const play = wanted >= 0 || playFirst;
    recording = undefined;
    playFirst = false;
    if (first < 0) {
      current = -1;
      player.clear(items.length ? 'No attempt here to watch' : 'No attempts yet');
      drawList();
    } else void pick(first, play);
  }

  async function pick(i: number, play: boolean): Promise<void> {
    const item = items[i];
    const request = ++choice;
    current = i;
    drawList();
    try {
      const draft = validateWorld(played());
      const world = resultsKey(draft) + (draft.backgroundImage ?? '');
      if (item.seed) {
        player.show(draft, world, item.seed.tape, item.seed.trace, play);
        return;
      }
      const response = await fetch('/__playtest-replay?id=' + encodeURIComponent(item.recording!));
      if (request !== choice) return;
      if (!response.ok) throw Error('Recording unavailable');
      const tape = (await response.json()) as Recording;
      if (request !== choice) return;
      if (tape.stage !== at) throw Error('Recording does not match the level');
      player.show(draft, world, tape, undefined, play);
      // What happened in it takes a moment to work out: the timeline fills in when it is done.
      stopScan();
      scan = simulate({ file: { ...draft, backgroundImage: undefined }, tape }, (reply) => {
        stopScan();
        if (!('error' in reply)) player.explain(reply.tape, reply.trace);
      });
    } catch (error) {
      if (request === choice) player.clear(error instanceof Error ? error.message : String(error));
    }
  }
  function step(by: number): void {
    const usable = items.map((_, i) => i).filter((i) => shown(items[i]) && (items[i].seed || items[i].recording));
    if (usable.length < 2) return;
    const at = usable.indexOf(current);
    void pick(usable[(at + by + usable.length) % usable.length], true);
  }

  function simulate(request: Request, receive: (reply: ReplayReply) => void): Worker {
    const worker = new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' });
    worker.onerror = () => {
      if (worker === scan) receive({ error: 'Could not generate replays. Choose the level again to retry.' });
    };
    worker.onmessage = ({ data }: MessageEvent<ReplayReply>) => {
      if (worker === scan) receive(data);
    };
    worker.postMessage(request);
    return worker;
  }

  /** What the list depends on: the level and world settings as they are now, and your attempts at them if it shows those. */
  function wanted(): string {
    const key = manualKey(host.world(), host.selected());
    const yours = isManual() ? attempts(key) : [];
    return [key, source.value, condition.value, yours.length, yours.at(-1)?.recordedAt].join('/');
  }

  /** Lists the attempts at the selected level by the chosen player. Simulated ones are played out here first. */
  function choose(): void {
    choice++;
    stopScan();
    items = [];
    current = -1;
    file = host.world();
    at = host.selected();
    listedFor = wanted();
    el('replay-state').hidden = isManual();
    if (isManual()) {
      items = attempts(manualKey(file, at))
        .reverse()
        .map((a, i, all) => ({
          name: a.recordedAt ? shortDate(a.recordedAt) : `Attempt ${all.length - i}`,
          outcome: a.outcome,
          seconds: a.seconds,
          detail: `${a.returns} returns`,
          recording: a.replayId,
        }));
      listed();
      return;
    }
    const waiting = (text: string): void => {
      summarise();
      drawList();
      summary.textContent = text;
    };
    if (!file.levels[at].rows.some((row) => /[^.S]/.test(row))) {
      player.clear('');
      waiting('Add breakable bricks first.');
      return;
    }
    const skill = source.value as Skill;
    const control = condition.value as Condition;
    const results = latestSimulation(simulationKey(file));
    const rounds = results ? results.runs / 3 : FULL_SEEDS;
    const key = [listedFor, rounds, JSON.stringify(results?.timing)].join('/');
    const known = checked.get(key);
    if (known) {
      items = known;
      listed();
      return;
    }
    player.clear('Simulating this level…');
    waiting(`Playing ${rounds} attempts…`);
    const found: Item[] = [];
    scan = simulate(
      {
        file: { ...played(), backgroundImage: undefined },
        condition: control,
        rounds,
        timing: results?.timing,
        selection: { stage: at, skill },
      },
      (reply) => {
        if ('error' in reply) {
          stopScan();
          waiting(reply.error);
          return;
        }
        const { outcome, seconds, left } = reply.trace;
        found.push({
          name: `Seed ${found.length + 1}`,
          outcome,
          seconds,
          detail: outcome === 'clear' ? '' : `${left} left`,
          seed: reply,
        });
        summary.textContent = `Playing attempts · ${found.length}/${rounds}`;
        if (found.length < rounds) return;
        stopScan();
        // Keep at most two selections in memory, even when browsing an entire world.
        if (checked.size >= 2) checked.delete(checked.keys().next().value!);
        checked.set(key, found);
        items = found;
        listed();
      },
    );
  }

  source.onchange = condition.onchange = choose;
  button('replay-prev').onclick = () => step(-1);
  button('replay-next').onclick = () => step(1);
  filters.forEach((b) => {
    b.onclick = () => {
      show = b.dataset.show as Show;
      summarise();
      drawList();
    };
  });
  window.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement;
    if (el('replays-board').hidden || document.body.classList.contains('hud-hidden')) return;
    if (event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
    const seeking = target.id === 'replay-seek';
    if (target.matches('input,select') && !seeking) return;
    // Space plays and pauses even on the list and the transport, as in any player; the editor's other buttons keep it.
    const other = target.closest('button,a,summary') && !target.closest('#replay-list,#replays-board');
    // The arrows move a focused seek bar, as they always do.
    const act = {
      ' ': other ? undefined : () => player.toggle(),
      arrowleft: seeking ? undefined : () => button('replay-back').click(),
      arrowright: seeking ? undefined : () => button('replay-forward').click(),
      n: () => step(1),
      p: () => step(-1),
      m: () => player.nextMoment(),
    }[event.key.toLowerCase()];
    if (!act) return;
    event.preventDefault();
    act();
  });

  return {
    /** After an edit, a manual attempt, or another level or world: lists the attempts again if they are others now. */
    refresh(): void {
      hazardOption(condition, host.world());
      showReadout('replays-difficulty', host.world(), host.selected());
      if (wanted() !== listedFor) choose();
    },
    /** Sets what to list when the view next shows. */
    watch(watch: Watch): void {
      if (watch.recording) source.value = 'manual';
      else if (watch.skill) source.value = watch.skill;
      if (watch.condition) condition.value = watch.condition;
      show = watch.failed ? 'failed' : 'all';
      playFirst = !!watch.failed;
      recording = watch.recording;
      listedFor = undefined;
    },
    /** While the game is tested or the panels are hidden. */
    pause: () => player.pause(),
    /** Another view was chosen: nothing plays or simulates unseen. */
    leave(): void {
      // A list still being worked out starts again on return.
      if (scan) listedFor = undefined;
      choice++;
      stopScan();
      player.rest();
    },
  };
}
