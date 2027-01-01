import { build } from 'vite';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fitProfile } from './fit.mjs';

const origin = 'http://localhost:4173';
const endpoint = '/session/' + randomUUID();
const profilePath = '.tmp/intermediate.json';
const current = JSON.parse(
  await readFile(profilePath, 'utf8').catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return '{}';
  }),
);
const result = await build({
  configFile: false,
  mode: 'calibration',
  base: './',
  publicDir: false,
  logLevel: 'error',
  build: { write: false, target: 'es2022', assetsDir: 'calibration-assets' },
});
await mkdir('dist/calibration-assets', { recursive: true });
await mkdir('.tmp', { recursive: true });
let html;
for (const item of result.output) {
  if (item.fileName === 'index.html') html = item.source;
  else if (item.fileName.startsWith('calibration-assets/'))
    await writeFile('dist/' + item.fileName, item.type === 'asset' ? item.source : item.code);
}
if (!html) throw new Error('Missing calibration page');
let finished;
async function receive(req, res) {
  if (req.headers.origin !== origin || req.method !== 'POST' || req.url !== endpoint) {
    res.writeHead(403).end();
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Content-Type', 'application/json');
  try {
    let text = '';
    for await (const chunk of req) {
      text += chunk;
      if (text.length > 8192) throw Error('Payload too large');
    }
    if (finished) {
      res.end(JSON.stringify(finished));
      return;
    }
    const { stage, returns, misses, clears, elapsed, delays, done } = JSON.parse(text);
    if (
      ![stage, returns, misses, clears, elapsed].every((v) => Number.isFinite(v) && v >= 0) ||
      typeof done !== 'boolean' ||
      !Array.isArray(delays) ||
      delays.length > 400 ||
      !delays.every((v) => Number.isInteger(v) && v >= 75 && v <= 650)
    )
      throw Error('Invalid sample');
    const sample = { stage, returns, misses, clears, elapsed: Math.round(elapsed), delays, done };
    const fit = fitProfile(delays, current);
    await writeFile('.tmp/medium-session.json', JSON.stringify({ ...sample, fit }));
    if (done) {
      if (fit.ready)
        await writeFile(
          profilePath,
          JSON.stringify({ delayMs: fit.delayMs, jitterMs: fit.jitterMs, samples: delays.length, median: fit.median }),
        );
      finished = {
        ready: fit.ready,
        message: fit.ready
          ? 'Intermediate · ' + fit.delayMs + ' ± ' + fit.jitterMs + ' ms saved locally'
          : 'Too few stable reactions · Profile unchanged',
      };
      console.log(finished.message);
      setTimeout(() => server.close(), 10000).unref();
    }
    res.end(JSON.stringify(finished ?? { ready: fit.ready }));
  } catch (error) {
    console.error(error.message);
    res.writeHead(400).end();
  }
}
const server = createServer((req, res) => {
  void receive(req, res);
});
server.listen(4174, '127.0.0.1');
await once(server, 'listening');
await writeFile(
  'dist/calibrate.html',
  html.replace('</head>', '<meta name="calibration" content="http://127.0.0.1:4174' + endpoint + '"></head>'),
);
console.log('Ready at ' + origin + '/calibrate.html?level=16');
