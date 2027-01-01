import { app, BrowserWindow, dialog, net, protocol } from 'electron';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createWorldStore, isPlayable, validateWorld } from './world-data.mjs';
import { seedWorlds } from './worlds.mjs';

const scheme = 'refrakt';
const host = 'game';
const start = `${scheme}://${host}/`;
const assets = path.join(import.meta.dirname, 'web');

protocol.registerSchemesAsPrivileged([
  { scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

/** The player's world library, brought up to date with this build's shipped worlds (worlds.mjs). */
async function openWorldStore() {
  const profile = path.join(app.getPath('userData'), 'world-library');
  const { added, updated, backedUp } = await seedWorlds(path.join(assets, 'worlds'), profile);
  if (added.length || updated.length)
    console.log(
      `Worlds added: ${added.join(', ') || 'none'}; updated: ${updated.join(', ') || 'none'}` +
        (backedUp.length ? `; edited copies backed up to world-backups: ${backedUp.join(', ')}` : ''),
    );
  return createWorldStore(profile, validateWorld, isPlayable, { kind: 'app' });
}

function isLocal(url) {
  const parsed = new URL(url);
  return parsed.protocol === `${scheme}:` && parsed.host === host && !parsed.username && !parsed.password;
}

function json(value, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
}

function serve(store) {
  protocol.handle(scheme, async (request) => {
    try {
      if (!isLocal(request.url)) return new Response(null, { status: 404 });
      const pathname = decodeURIComponent(new URL(request.url).pathname);
      const stats = pathname === '/__playtest-stats';
      if (pathname === '/__playtest-replay') {
        const id = new URL(request.url).searchParams.get('id');
        if (request.method === 'GET') return json(await store.replay(id));
        if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
        const body = await request.text();
        if (Buffer.byteLength(body) > 16 * 1024 * 1024) return json({ error: 'Recording too large.' }, 413);
        return json(await store.replay(id, JSON.parse(body)));
      }
      if (stats || pathname === '/__world-files') {
        if (request.method === 'GET') return json(stats ? await store.stats() : await store.list());
        if (request.method === 'POST') {
          const body = await request.text();
          if (Buffer.byteLength(body) > 2 * 1024 * 1024) return json({ error: 'World file exceeds 2 MB.' }, 413);
          return json(stats ? await store.stats(JSON.parse(body)) : await store.save(JSON.parse(body)));
        }
        return json({ error: 'Method not allowed.' }, 405);
      }
      if (request.method !== 'GET') return new Response(null, { status: 405 });
      if (pathname.startsWith('/worlds/')) {
        // As stored: the game validates every world it loads.
        return new Response(await store.readGameFile(pathname.slice('/worlds/'.length)), {
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }

      const page = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
      const file = path.resolve(assets, `.${page}`);
      const relative = path.relative(assets, file);
      if (
        path.isAbsolute(relative) ||
        relative === '..' ||
        relative.startsWith(`..${path.sep}`) ||
        /[\\:\0]/.test(page)
      ) {
        return new Response(null, { status: 404 });
      }
      const found = await stat(file).catch((error) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (!found?.isFile()) return new Response(null, { status: 404 });
      return await net.fetch(pathToFileURL(file).href);
    } catch (error) {
      return json(
        { error: error.status ? error.message : 'The requested resource could not be loaded.' },
        error.status ?? 400,
      );
    }
  });
}

async function launch() {
  serve(await openWorldStore());
  const window = new BrowserWindow({
    title: 'Refrakt',
    width: 1366,
    height: 820,
    minWidth: 800,
    minHeight: 500,
    backgroundColor: '#100d1b',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  window.removeMenu();
  window.webContents.on('before-input-event', (event, input) => {
    if (input.key !== 'F11') return;
    event.preventDefault();
    if (input.type === 'keyDown' && !input.isAutoRepeat) window.setFullScreen(!window.isFullScreen());
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (!isLocal(url)) event.preventDefault();
  });
  await window.loadURL(start);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows();
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app
    .whenReady()
    .then(launch)
    .catch((error) => {
      dialog.showErrorBox('Refrakt could not start', error.message);
      app.exit(1);
    });
}
