import type { Attempt } from '../../src/app/recordAttempts';
import type { AuthoredWorld } from '../../src/content/authoredWorlds';
import { timeLimitOf } from '../../src/content/levels';
import { levelFingerprint, worldFingerprint } from './layouts';
import { el, input } from './dom';
import { attempts, saveStats } from './PlaytestStats';

export function manualKey(file: AuthoredWorld, stage: number) {
  const level = file.levels[stage];
  return [
    'refrakt.manual',
    file.key,
    worldFingerprint(file),
    stage,
    levelFingerprint(level, timeLimitOf(level, stage, file.levels.length)),
  ].join('.');
}

export function manualStats(rows: Attempt[], limit: number) {
  const times = rows.map((r) => (r.outcome === 'clear' ? r.seconds : limit)).sort((a, b) => a - b);
  const clears = rows.filter((r) => r.outcome === 'clear').length;
  const mid = Math.floor(rows.length / 2);
  const time = (times[mid] + times[rows.length - 1 - mid]) / 2;
  // Normalise the simulator's two directly observable terms (failure and clock pressure).
  const score = 3 + (6 * (30 * (1 - clears / rows.length) + (25 * time) / limit)) / 55;
  return { time, clears, score };
}

export function displayManual(file: AuthoredWorld) {
  el('layout-list')
    .querySelectorAll<HTMLElement>('.manual-results')
    .forEach((line, i) => {
      const rows = attempts(manualKey(file, i));
      if (!rows.length) return;
      const { time, clears, score } = manualStats(rows, timeLimitOf(file.levels[i], i, file.levels.length));
      line.textContent =
        'You · ' + score.toFixed(1) + '/10 · ' + time.toFixed(1) + ' s · ' + clears + '/' + rows.length + ' clears';
      const last = rows[rows.length - 1];
      line.title =
        'Personal estimate from failures and median clock use. Last attempt · ' +
        last.outcome +
        ' · ' +
        last.seconds.toFixed(1) +
        ' s · ' +
        last.returns +
        ' returns · ' +
        last.losses +
        ' balls lost';
    });
}

export function collectManual(file: AuthoredWorld) {
  const frame = el<HTMLIFrameElement>('game-preview');
  const receive = (event: MessageEvent) => {
    if (
      event.origin !== location.origin ||
      event.source !== frame.contentWindow ||
      event.data?.type !== 'refrakt-attempt'
    )
      return;
    const attempt: Attempt = event.data.attempt;
    if (!attempt || !Number.isInteger(attempt.stage) || !file.levels[attempt.stage]) return;
    const id = manualKey(file, attempt.stage);
    const recording = event.data.recording;
    const replayId = recording ? crypto.randomUUID() : undefined;
    if (replayId) {
      void fetch('/__playtest-replay?id=' + replayId, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(recording),
      })
        .then((response) => {
          if (!response.ok) throw Error('Replay save failed');
        })
        .catch(() => {
          el('layout-error').textContent = 'Replay unavailable. The attempt was still counted.';
          el('layout-error').hidden = false;
        });
    }
    const level = file.levels[attempt.stage];
    const timeLimit = timeLimitOf(level, attempt.stage, file.levels.length);
    const rows = [...attempts(id), attempt].slice(-100);
    const stats = manualStats(rows, timeLimit);
    saveStats(id, {
      ...attempt,
      replayId,
      world: file.world.name,
      level: level.name,
      timeLimit,
      summary: {
        attempts: rows.length,
        clears: stats.clears,
        time: +stats.time.toFixed(1),
        score: +stats.score.toFixed(1),
      },
    });
    input('layout-stats').checked = true;
    displayManual(file);
  };
  window.addEventListener('message', receive);
  el('preview').addEventListener('close', () => window.removeEventListener('message', receive), { once: true });
}
