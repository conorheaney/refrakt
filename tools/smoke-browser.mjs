// Shared plumbing for the headless browser smoke tests (editor/browser-smoke.mjs, tools/game-smoke.mjs): installed
// Chrome or Edge with an isolated profile, driven over the DevTools protocol, and a static server for a build.
// Windows only; no npm dependencies beyond Vite.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Serves files from `dist` (`index.html` for a folder); returns 404 for anything outside it or missing. */
export function staticHandler(dist) {
  return async (req, res) => {
    try {
      let url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (url.endsWith('/')) url += 'index.html';
      const target = path.resolve(dist, '.' + url);
      if (!target.startsWith(dist + path.sep)) throw new Error('Invalid path');
      res.setHeader('Content-Type', MIME[path.extname(target)] ?? 'application/octet-stream');
      res.end(await readFile(target));
    } catch {
      res.writeHead(404);
      res.end();
    }
  };
}

/** Starts an HTTP server on a free local port; returns it and its origin. */
export async function serve(handler) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

/**
 * Opens headless Chrome (or Edge) with a fresh profile under `artifacts` and connects to its page. Uncaught page
 * errors collect in `errors`; JavaScript dialogs (confirm) are accepted.
 */
export async function openBrowser(artifacts, { width = 1440, height = 1100 } = {}) {
  const profile = path.join(artifacts, 'profile');
  await mkdir(profile, { recursive: true });
  const browserPath = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].find(existsSync);
  if (!browserPath) throw new Error('Install Chrome or Edge to run this optional smoke test.');
  const browser = spawn(
    browserPath,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      `--window-size=${width},${height}`,
      'about:blank',
    ],
    { windowsHide: true, stdio: 'ignore' },
  );
  let ws;
  const pending = new Map();
  const errors = [];
  let id = 0;

  async function until(fn, label, timeout = 30000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try {
        if (await fn()) return;
      } catch {
        /* wait for navigation/resource */
      }
      await sleep(200);
    }
    throw new Error(`Timed out: ${label}`);
  }
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const key = ++id;
      const timeout = setTimeout(() => {
        pending.delete(key);
        reject(new Error(`CDP timeout: ${method}`));
      }, 30000);
      pending.set(key, {
        resolve: (value) => {
          clearTimeout(timeout);
          resolve(value);
        },
        reject,
      });
      ws.send(JSON.stringify({ id: key, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails)
      throw new Error(result.exceptionDetails.text + ': ' + result.exceptionDetails.exception?.description);
    return result.result.value;
  }
  async function upload(selector, file) {
    const { root: doc } = await send('DOM.getDocument');
    const { nodeId } = await send('DOM.querySelector', { nodeId: doc.nodeId, selector });
    await send('DOM.setFileInputFiles', { nodeId, files: [file] });
  }
  /** A key press, as the game's keyboard handling sees it (`code` like 'KeyP', 'Space', 'Escape'). */
  async function press(code, key = code) {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, code, key });
  }
  async function screenshot(file, options = {}) {
    const { data } = await send('Page.captureScreenshot', { format: 'png', ...options });
    await writeFile(file, Buffer.from(data, 'base64'));
  }
  async function close() {
    if (ws?.readyState === WebSocket.OPEN) {
      try {
        await send('Browser.close');
      } catch {
        /* browser may close before replying */
      }
      ws.close();
    }
    if (browser.exitCode === null) browser.kill();
  }

  try {
    await until(() => existsSync(path.join(profile, 'DevToolsActivePort')), 'browser startup');
    const port = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0];
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    ws = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));
    ws.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.id) {
        const entry = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) entry?.reject(new Error(message.error.message));
        else entry?.resolve(message.result);
      } else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
      else if (message.method === 'Page.javascriptDialogOpening')
        void send('Page.handleJavaScriptDialog', { accept: true });
    });
    await send('Page.enable');
    await send('Runtime.enable');
  } catch (error) {
    await close();
    throw error;
  }
  return { send, evaluate, until, upload, press, screenshot, close, errors };
}
