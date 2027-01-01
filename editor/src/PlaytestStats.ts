import type { Attempt } from '../../src/app/recordAttempts';
import type { Results } from './SimulationRunner';
import { button, download, el } from './dom';

type Metadata = {
  replayId?: string;
  recordedAt?: string;
  id?: string;
  world?: string;
  level?: string;
  levels?: string[];
  timeLimit?: number;
  summary?: { score: number; time: number; clears: number; attempts: number };
};
/** Where a world's simulation is kept: each run replaces the one before in its slot. */
export type Slot = 'baseline' | 'latest';
type Reset = { reset: true; slot?: Slot };
type Entry = { key: string; value: (Attempt | Results | Reset) & Metadata };
const manual = 'refrakt.manual.';
const endpoint = '/__playtest-stats';
const records = new Map<string, Entry>();
let pending: Entry[] = [];
let queue = Promise.resolve();

function remember(entry: Entry) {
  const identity = JSON.stringify(entry);
  if (records.has(identity)) return;
  records.set(identity, entry);
  pending.push(entry);
}

function sync() {
  const status = el('stats-storage');
  queue = queue
    .then(async () => {
      status.textContent = 'Syncing stats…';
      if (
        !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) &&
        ['http:', 'https:'].includes(location.protocol)
      )
        throw Error('Local editor required');
      // Keep requests under the shared disk API's two-megabyte limit.
      do {
        const batch = pending.slice(0, 20);
        const body = JSON.stringify(batch);
        const response = await fetch(
          endpoint,
          batch.length
            ? {
                method: 'POST',
                // Lets an attempt be saved as the page closes. Browsers refuse it for more than 64 KB, as a simulation is.
                keepalive: body.length < 30000,
                headers: { 'Content-Type': 'application/json' },
                body,
              }
            : { cache: 'no-store', signal: AbortSignal.timeout(10000) },
        );
        if (!response.ok) throw Error('Disk unavailable');
        const archive = await response.json();
        if (archive?.version !== 1 || !Array.isArray(archive.records)) throw Error('Unknown statistics format');
        pending.splice(0, batch.length);
        records.clear();
        for (const row of [...archive.records, ...pending]) records.set(JSON.stringify(row), row);
      } while (pending.length);
      status.textContent = records.size ? 'Saved · stats/playtests.json' : 'Autosave · stats/playtests.json';
    })
    .catch(() => {
      status.textContent = 'Not saved to stats/playtests.json · Download a copy before closing';
    });
  return queue;
}

export function startStats() {
  button('download-stats').onclick = () => {
    const archive = { version: 1, records: [...records.values()] };
    download(new Blob([JSON.stringify(archive, null, 2) + '\n'], { type: 'application/json' }), 'playtests.json');
    if (pending.length) void sync();
  };
  return sync();
}

function values(key: string) {
  return Array.from(records.values())
    .filter((r) => r.key === key)
    .map((r) => r.value);
}
export function attempts(key: string) {
  return values(key)
    .filter((v): v is Attempt & Metadata => 'outcome' in v)
    .slice(-100);
}
export type SavedResults = Results & Metadata;

/**
 * The world's simulations, newest first: its baseline, and the latest run if one was made since. Those they replaced
 * may still be among the records until the next sync (tools/world-store.mjs drops them by the same rules).
 */
export function simulations(key: string): SavedResults[] {
  const all = values(key).filter((v): v is (Results | Reset) & Metadata => 'rows' in v || 'reset' in v);
  const time = (v?: Metadata): string => v?.recordedAt ?? '';
  const newest = (of: (v: (typeof all)[number]) => boolean) =>
    all.filter(of).reduce<(typeof all)[number] | undefined>((a, b) => (a && time(a) > time(b) ? a : b), undefined);
  const cleared = time(newest((v) => 'reset' in v && !v.slot));
  const baseline = newest((v) => v.slot === 'baseline');
  const latest = newest((v) => v.slot === 'latest' || ('rows' in v && !v.slot));
  const kept = (v: typeof latest, after: string): SavedResults[] =>
    v && 'rows' in v && (!after || time(v) > after) ? [v] : [];
  const since = time(baseline) > cleared ? time(baseline) : cleared;
  return [...kept(latest, since), ...kept(baseline, cleared)];
}
export function latestSimulation(key: string): SavedResults | undefined {
  return simulations(key)[0];
}

/** The newest attempt of yours at any level of a world, on whatever version of it. */
export function lastAttempt(world: string): (Attempt & Metadata) | undefined {
  let last: (Attempt & Metadata) | undefined;
  for (const { key, value } of records.values())
    if (key.startsWith(`${manual}${world}.`) && 'outcome' in value && value.recordedAt)
      if (!last || value.recordedAt >= last.recordedAt!) last = value;
  return last;
}

/** Whether some records are not in the file yet: closing the editor would lose them. */
export function statsUnsaved(): boolean {
  return pending.length > 0;
}

export function saveStats(key: string, value: Entry['value']) {
  remember({ key, value: { ...value, id: crypto.randomUUID(), recordedAt: new Date().toISOString() } });
  void sync();
}
