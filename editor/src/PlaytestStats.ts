import type { Attempt } from '../../src/app/recordAttempts';
import type { Results } from './SimulationRunner';
import { button, download, el } from './dom';

type Metadata = {
  source?: 'cli';
  replayId?: string;
  recordedAt?: string;
  id?: string;
  legacyIndex?: number;
  world?: string;
  level?: string;
  levels?: string[];
  timeLimit?: number;
  summary?: { score: number; time: number; clears: number; attempts: number };
};
type Entry = { key: string; value: (Attempt | Results | { reset: true }) & Metadata };
const manual = 'refrakt.manual.';
const simulation = 'refrakt.simulation.';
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

// Old attempts lacked timestamps. Preserve identical attempts at distinct positions on repeated migration.
function readBrowser() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(manual) && !key.startsWith(simulation)) continue;
      try {
        const value = JSON.parse(localStorage.getItem(key) ?? 'null');
        if (key.startsWith(manual) && Array.isArray(value)) {
          value.forEach((v, i) =>
            remember({ key, value: v.id || v.legacyIndex !== undefined ? v : { ...v, legacyIndex: i } }),
          );
        } else if (key.startsWith(simulation) && value) remember({ key, value });
      } catch {
        /* Ignore an unreadable browser record. */
      }
    }
  } catch {
    /* Disk storage works even when browser storage is disabled. */
  }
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
        const response = await fetch(
          endpoint,
          batch.length
            ? {
                method: 'POST',
                keepalive: batch.length === 1,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(batch),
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
      status.textContent = 'File sync failed · Download a copy';
    });
  return queue;
}

export function startStats() {
  readBrowser();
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
export function latestSimulation(key: string) {
  const last = values(key)
    .filter((v) => v.source !== 'cli')
    .at(-1);
  return last && 'rows' in last ? last : undefined;
}

export function saveStats(key: string, value: Entry['value']) {
  remember({ key, value: { ...value, id: crypto.randomUUID(), recordedAt: new Date().toISOString() } });
  try {
    const cache = key.startsWith(manual) ? attempts(key) : values(key).at(-1);
    localStorage.setItem(key, JSON.stringify(cache));
  } catch {
    /* Disk and download still work. */
  }
  void sync();
}
