import type { AuthoredWorld } from '../../src/content/authoredWorlds';
import type { Recording } from '../../src/gameplay/Replay';
import { averagePlay, timePlayed, TIMES, type Play } from '../../tools/difficulty/play';
import { capital, clearRate, closestSkill, SKILLS, TIME_NAMES } from './assessment';
import { make } from './dom';
import type { Measurement } from './layouts';
import type { attempts } from './PlaytestStats';
import type { ReplayReply, Request } from './simulation.worker';

type Attempts = ReturnType<typeof attempts>;
/** What happened in each recording read so far, by its id: null for one that cannot be read. */
const known = new Map<string, Promise<Play | null>>();
/** Recordings are played through one after another. */
let queue: Promise<unknown> = Promise.resolve();

async function read(file: AuthoredWorld, id: string): Promise<Play | null> {
  const response = await fetch('/__playtest-replay?id=' + encodeURIComponent(id));
  if (!response.ok) return null;
  const tape = (await response.json()) as Recording;
  const worker = new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<Play | null>((resolve) => {
      worker.onerror = () => resolve(null);
      worker.onmessage = ({ data }: MessageEvent<ReplayReply>) => resolve('error' in data ? null : data.trace.play);
      worker.postMessage({ file, tape } satisfies Request);
    });
  } finally {
    worker.terminate();
  }
}
function play(file: AuthoredWorld, id: string): Promise<Play | null> {
  let result = known.get(id);
  if (!result) {
    result = queue
      .then(() => read(file, id))
      .catch(() => null)
      .then((found) => {
        // An attempt just made may still be on its way to the disk: look again next time.
        if (!found) known.delete(id);
        return found;
      });
    queue = result;
    known.set(id, result);
  }
  return result;
}

const percent = (n: number): string => `${Math.round(100 * n)}%`;
const signed = (n: number): string => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}`;

/**
 * Your recorded attempts at a level beside the simulated player who plays it most like you, and which of your seconds
 * make the difference. Fills itself in once the recordings have been played through.
 */
export function playComparison(
  file: AuthoredWorld,
  rows: Attempts,
  row: Measurement | undefined,
  runs: number,
): HTMLElement {
  const box = make('div', 'comparison');
  const say = (text: string) => box.replaceChildren(make('p', '', text));
  const recorded = rows.filter((attempt) => attempt.replayId).slice(-20);
  if (!recorded.length)
    say(
      rows.length
        ? 'Your attempts here were made before recordings were kept. Play a Manual run to compare how you play.'
        : 'Play a Manual run to compare how you play with the simulation.',
    );
  else if (!row?.play || !row.comparisons) say('Run the simulation to compare your recorded attempts with it.');
  else {
    say('Reading your recordings…');
    const { play: simulated, comparisons } = row;
    const draft = structuredClone({ ...file, backgroundImage: undefined });
    void Promise.all(recorded.map((attempt) => play(draft, attempt.replayId!))).then((plays) => {
      const usable = plays.flatMap((p) => p ?? []);
      if (!usable.length) {
        say('Your recordings of this level could not be read.');
        return;
      }
      const you = averagePlay(usable);
      const skill = closestSkill(you, simulated);
      const them = simulated[skill];
      const cleared = recorded.filter((attempt, i) => plays[i] && attempt.outcome === 'clear').length;

      const table = make('table', 'players');
      const line = (name: string, yours: string, theirs: string, title = '') => {
        const tr = make('tr', '', make('th', '', name), make('td', '', make('b', '', yours)), make('td', '', theirs));
        tr.title = title;
        table.append(tr);
      };
      table.append(make('tr', '', make('th', '', ''), make('th', '', 'You'), make('th', '', capital(skill))));
      line(
        'Clear rate',
        percent(cleared / usable.length),
        percent(clearRate(comparisons.fresh[skill].clears, runs / SKILLS.length)),
      );
      line(
        'Time played',
        `${timePlayed(you).toFixed(0)} s`,
        `${timePlayed(them).toFixed(0)} s`,
        'On the level’s clock',
      );
      line(
        'Wasted shots',
        percent(you.wasted / (you.shots || 1)),
        percent(them.wasted / (them.shots || 1)),
        'Serves and returns that hit no breakable brick',
      );
      line('Longest gap', `${you.gap.toFixed(1)} s`, `${them.gap.toFixed(1)} s`, 'Without hitting a breakable brick');
      line(
        'Low rebounds',
        you.rebounds.toFixed(1),
        them.rebounds.toFixed(1),
        'Falling balls a low wall sent back up before the paddle could play them',
      );
      line(
        'Lives lost',
        you.losses.toFixed(1),
        them.losses.toFixed(1),
        'The clock stops until the next serve, so these cost no time themselves',
      );

      const gaps = TIMES.map((name) => ({ name, seconds: you.times[name] - them.times[name] }));
      const total = timePlayed(you) - timePlayed(them);
      const most = Math.max(...gaps.map((g) => Math.abs(g.seconds)), 5);
      const main = [...gaps].sort((a, b) => (b.seconds - a.seconds) * (total < 0 ? -1 : 1))[0];
      const bars = gaps.map(({ name, seconds }) => {
        const bar = make('i', seconds > 0 ? 'more' : 'less');
        bar.style.width = `${(50 * Math.abs(seconds)) / most}%`;
        const part = make(
          'div',
          'part',
          make('span', '', TIME_NAMES[name].name),
          make('span', 'bar centred', bar),
          make('b', '', signed(seconds)),
          make('small', '', 's'),
        );
        part.title = TIME_NAMES[name].hint;
        return part;
      });
      const lives = you.losses - them.losses;
      const time =
        Math.abs(total) < 2
          ? `You take as long as the ${skill} player.`
          : `You play ${Math.abs(total).toFixed(0)} s ${total > 0 ? 'longer' : 'less'} than the ${skill} player, mostly on ${TIME_NAMES[main.name].name.toLowerCase()} (${signed(main.seconds)} s).`;
      // Running out of lives ends an attempt early, so less time is not a quicker one.
      const verdict =
        Math.abs(lives) < 0.75
          ? time
          : lives > 0
            ? `The difference is lives: you lose ${lives.toFixed(1)} more an attempt than the ${skill} player.${total < -2 ? ' Your attempts end sooner, which is why the times below are shorter.' : ''}`
            : `You lose ${(-lives).toFixed(1)} fewer lives an attempt than the ${skill} player. ${time}`;
      box.replaceChildren(
        make('p', '', `Closest to how you play here: ${capital(skill)}.`),
        table,
        make('p', 'verdict', verdict),
        ...bars,
      );
      if (usable.length < 5)
        box.append(
          make(
            'p',
            'hint',
            `From ${usable.length} recorded attempt${usable.length === 1 ? '' : 's'}: a rough picture until you have about 5.`,
          ),
        );
    });
  }
  return box;
}
