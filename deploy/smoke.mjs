import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const output = path.join(import.meta.dirname, 'dist');
const scratch = path.join(output, 'smoke');
await mkdir(scratch, { recursive: true });
const profile = await mkdtemp(path.join(scratch, 'profile-'));
const executable = path.join(output, 'Refrakt-win32-x64', 'Refrakt.exe');
const child = spawn(
  executable,
  [`--user-data-dir=${profile}`, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1'],
  { stdio: 'ignore', windowsHide: true },
);
let spawnError;
child.on('error', (error) => {
  spawnError = error;
});
let socket;

async function until(label, check) {
  const end = Date.now() + 30000;
  while (Date.now() < end) {
    if (spawnError) throw spawnError;
    if (child.exitCode !== null) throw new Error(`Refrakt exited with code ${child.exitCode}.`);
    const value = await check();
    if (value) return value;
    await pause(100);
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

try {
  const port = await until('Electron to start', async () => {
    try {
      return (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0];
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  });
  const address = await until('the game window', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    const pages = await response.json();
    return pages.find((page) => page.url === 'refrakt://game/')?.webSocketDebuggerUrl;
  });
  socket = new WebSocket(address);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let next = 0;
  const requests = new Map();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    const request = requests.get(message.id);
    if (!request) return;
    requests.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  });
  async function evaluate(expression) {
    const id = ++next;
    const result = await new Promise((resolve, reject) => {
      requests.set(id, { resolve, reject });
      socket.send(
        JSON.stringify({
          id,
          method: 'Runtime.evaluate',
          params: { expression, awaitPromise: true, returnByValue: true },
        }),
      );
    });
    if (result.exceptionDetails) throw new Error(result.result.description ?? 'Electron renderer evaluation failed.');
    return result.result.value;
  }

  await until('the game menu', () =>
    evaluate(`document.querySelector('[data-screen="menu"]')?.classList.contains('visible') ?? false`),
  );
  const count = await evaluate(
    `fetch('./worlds/index.json').then((response) => response.json()).then((files) => files.length)`,
  );
  assert.ok(count > 0);
  await evaluate(`document.querySelector('[data-nav="newgame"]').click();
    const field = document.querySelector('[data-ref="playerName"]');
    field.value = 'Smoke';
    field.dispatchEvent(new Event('input'));
    document.querySelector('[data-nav="start"]').click()`);
  await until('power-up loadout', () =>
    evaluate(`document.querySelector('[data-screen="loadout"]').classList.contains('visible')`),
  );
  await evaluate(`for (const card of [...document.querySelectorAll('[data-ref="loadoutGrid"] .pick')].slice(0, 3)) {
    if (card.getAttribute('aria-pressed') !== 'true') card.click();
  } document.querySelector('[data-ref="loadoutStart"]').click()`);
  await until('the active game HUD', () =>
    evaluate(`document.querySelector('[data-ref="hud"]').classList.contains('visible')`),
  );
  assert.equal(await evaluate(`typeof require`), 'undefined');
  assert.equal(
    await evaluate(`localStorage.setItem('desktop-smoke', 'ok'); localStorage.getItem('desktop-smoke')`),
    'ok',
  );
  const library = await evaluate(`fetch('/__world-files').then((response) => response.json())`);
  assert.equal(library.worlds.length, count);
  assert.deepEqual(library.warnings, []);
  const saveResult = await evaluate(`(async () => {
    const list = await fetch('/__world-files').then((response) => response.json());
    const copy = { ...list.worlds[0].world, key: 'desktop-smoke', world: { name: 'Desktop Smoke' } };
    const response = await fetch('/__world-files', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: null, revision: null, world: copy }),
    });
    return { status: response.status, result: await response.json() };
  })()`);
  assert.equal(saveResult.status, 200, JSON.stringify(saveResult));
  assert.equal(saveResult.result.complete, true);
  await evaluate(`location.href = '/editor/index.html'; true`);
  await until('the world editor', () => evaluate(`document.querySelectorAll('#level-select option').length > 0`));
  console.log(
    `Packaged Refrakt passed startup, all ${count} shipped worlds, level start, local storage, and editor save and load.`,
  );
} finally {
  socket?.close();
  child.kill();
}
