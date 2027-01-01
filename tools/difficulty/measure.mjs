import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { createServer } from 'vite';
import { publish } from './publish.mjs';
import { maxJitter } from './fit.mjs';

// Each comparison runs in isolation. Use the same game code as the tests, without a renderer or a dev server.
const server = await createServer({
  mode: 'test',
  configFile: false,
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: 'custom',
});
try {
  if (isMainThread) {
    const rounds = Number(process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? 41);
    if (!Number.isSafeInteger(rounds) || rounds < 1) throw new Error('Expected a positive seed count');
    const file = JSON.parse(await readFile('public/worlds/verdant-hollow.json', 'utf8'));
    if (file.hazard !== 'wisps') throw new Error('Expected the Verdant Hollow wisp hazard');
    const { conditions, profiles } = await server.ssrLoadModule('/tools/difficulty/player.ts');
    let personal;
    const publishing = process.argv.includes('--publish');
    if (!publishing && !process.argv.includes('--defaults')) {
      try {
        const saved = JSON.parse(await readFile('.tmp/intermediate.json', 'utf8'));
        if (!Number.isInteger(saved.delayMs) || saved.delayMs < 100 || saved.delayMs > 450)
          throw new Error('Invalid local Intermediate delay');
        const jitterMs = saved.jitterMs ?? 0;
        if (!Number.isInteger(jitterMs) || jitterMs < 0 || jitterMs > maxJitter(saved.delayMs))
          throw new Error('Invalid local Intermediate variation');
        personal = { delayMs: saved.delayMs, jitterMs };
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    const { delayMs, jitterMs } = personal ?? { delayMs: profiles.intermediate.delayMs, jitterMs: 0 };
    console.log('Intermediate response delay', delayMs, '±', jitterMs, 'ms');
    const batches = await Promise.all(
      conditions.map(
        (condition) =>
          new Promise((resolve, reject) => {
            const worker = new Worker(new URL(import.meta.url), { workerData: { file, condition, rounds, personal } });
            worker.once('message', (batch) => {
              console.log(
                condition,
                batch.map((level) => level.filter((run) => run.clear).length).join(' '),
                'clears out of',
                batch[0].length,
              );
              resolve([condition, batch]);
            });
            worker.once('error', reject);
            worker.once('exit', (code) => {
              if (code !== 0) reject(new Error('Worker exited with code ' + code));
            });
          }),
      ),
    );
    await mkdir('.tmp', { recursive: true });
    const experiment = { file, rounds, delayMs, jitterMs, batches: Object.fromEntries(batches) };
    await writeFile(
      personal ? '.tmp/verdant-personal-runs.json' : '.tmp/verdant-runs.json',
      JSON.stringify(experiment),
    );
    if (publishing) await publish(server, experiment);
  } else {
    const { simulate } = await server.ssrLoadModule('/tools/difficulty/simulate.ts');
    const { file, condition, rounds, personal } = workerData;
    parentPort.postMessage(simulate(file, condition, rounds, undefined, personal));
  }
} finally {
  await server.close();
}
