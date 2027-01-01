import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

const filenamePattern = /^(?!index\.json$)[\w-]+\.json$/;
const hash = (text) => createHash('sha256').update(text).digest('hex');
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

/**
 * Drops the simulations that a later one replaced. A world keeps one in each slot: its baseline, and the latest run
 * made since. A reset empties its slot, or both without one, and stays so that a browser's older copy cannot bring the
 * simulation back. The editor reads its own records by the same rules (PlaytestStats.simulations).
 */
function currentSimulations(records) {
  const newest = new Map();
  const time = (record) => record?.value.recordedAt ?? '';
  const isSimulation = (record) => record.key.startsWith('refrakt.simulation.');
  const place = ({ key, value }) => `${key} ${value.slot ?? (value.reset ? 'all' : 'latest')}`;
  for (const record of records)
    if (isSimulation(record) && time(record) >= time(newest.get(place(record)))) newest.set(place(record), record);
  return records.filter((record) => {
    if (!isSimulation(record)) return true;
    if (newest.get(place(record)) !== record) return false;
    const over = [`${record.key} all`, `${record.key} baseline`].map((at) => newest.get(at));
    const replaced = (by) => by && by !== record && time(by) > time(record);
    return !replaced(over[0]) && !(place(record).endsWith(' latest') && replaced(over[1]));
  });
}

/**
 * One serialized store per server. Backups deliberately live outside public/. `place` says where saves go, for the
 * editor to show: { kind: 'project' } for the project's own public/worlds (npm run dev and preview), or
 * { kind: 'app' } for the desktop app's library in the player's profile. Its folder is this store's.
 */
export function createWorldStore(root, validate, isComplete, place) {
  const directory = path.join(root, 'public', 'worlds');
  const backups = path.join(root, 'world-backups');
  let queue = Promise.resolve();
  function serial(action) {
    const result = queue.then(action);
    queue = result.catch(() => {});
    return result;
  }
  async function noLink(target) {
    try {
      if ((await lstat(target)).isSymbolicLink()) fail('World paths cannot be symbolic links.');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  async function prepare(forSave = false) {
    await noLink(path.join(root, 'public'));
    await noLink(directory);
    await mkdir(directory, { recursive: true });
    if (forSave) {
      await noLink(backups);
      await mkdir(backups, { recursive: true });
    }
  }
  /**
   * A new world's file: its name in lower case with its words joined by hyphens (`frozen-sanctuary.json`), and
   * -2, -3… after it when that is taken (compared ignoring case, as Windows does). No key or id goes in it.
   */
  async function newFilename(name) {
    const base =
      String(name)
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'world';
    const taken = new Set((await readdir(directory)).map((file) => file.toLowerCase()));
    for (let n = 1; ; n++) {
      const filename = n === 1 ? `${base}.json` : `${base}-${n}.json`;
      if (filename !== 'index.json' && !taken.has(filename)) return filename;
    }
  }

  function worldPath(filename) {
    if (typeof filename !== 'string' || !filenamePattern.test(filename)) fail('Invalid world filename.');
    return path.join(directory, filename);
  }
  async function optionalRead(target) {
    await noLink(target);
    try {
      return await readFile(target, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }
  async function atomicWrite(target, text) {
    const temp = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, text, { flag: 'wx' });
      await noLink(target);
      await rename(temp, target);
    } finally {
      await unlink(temp).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
      });
    }
  }
  async function manifest() {
    const raw = await optionalRead(path.join(directory, 'index.json'));
    const files = raw === null ? [] : JSON.parse(raw);
    if (
      !Array.isArray(files) ||
      !files.every((f) => typeof f === 'string' && filenamePattern.test(f)) ||
      new Set(files).size !== files.length
    )
      fail('World index is damaged; repair it before saving.');
    return { raw, files };
  }
  async function entries() {
    const result = [];
    const warnings = [];
    for (const filename of (await readdir(directory)).filter((f) => filenamePattern.test(f)).sort()) {
      try {
        const raw = await optionalRead(worldPath(filename));
        // modified: when it was last saved (ms), so the editor can open the most recent world.
        if (raw !== null)
          result.push({
            filename,
            revision: hash(raw),
            modified: (await lstat(worldPath(filename))).mtimeMs,
            world: validate(JSON.parse(raw)),
          });
      } catch (error) {
        warnings.push(`${filename}: ${error.message}`);
      }
    }
    return { worlds: result, warnings };
  }
  const statsDir = path.join(root, 'stats');
  const statsFile = path.join(statsDir, 'playtests.json');
  function validateRecord(record) {
    const { key, value } = record ?? {};
    if (typeof key !== 'string') fail('Missing statistics key.');
    if (/^refrakt\.manual\.[\w-]{1,100}\.[a-f0-9]+\.\d+\.[a-f0-9]+$/.test(key)) {
      if (
        !['clear', 'timeout', 'lost'].includes(value?.outcome) ||
        ![value.stage, value.returns, value.losses].every((n) => Number.isSafeInteger(n) && n >= 0) ||
        !Number.isFinite(value.seconds) ||
        value.seconds < 0
      )
        fail('Invalid manual attempt.');
    } else if (/^refrakt\.simulation\.[\w-]{1,100}$/.test(key)) {
      if (
        (value?.slot !== undefined && !['baseline', 'latest'].includes(value.slot)) ||
        (value?.reset !== true &&
          (typeof value?.key !== 'string' ||
            typeof value.label !== 'string' ||
            !Number.isInteger(value.runs) ||
            !Array.isArray(value.rows) ||
            !value.rows.length ||
            !value.rows.every(
              (r) => Number.isFinite(r?.score) && Number.isFinite(r.time) && Number.isInteger(r.clears),
            )))
      )
        fail('Invalid simulation.');
    } else fail('Unknown statistics key.');
  }
  return {
    replay: (id, tape) =>
      serial(async () => {
        if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) fail('Invalid replay id.');
        const directory = path.join(statsDir, 'replays');
        await noLink(statsDir);
        await noLink(directory);
        const file = path.join(directory, id + '.json');
        const raw = await optionalRead(file);
        if (tape === undefined) {
          if (!raw) fail('Recording not found.', 404);
          return JSON.parse(raw);
        }
        if (
          tape?.version !== 1 ||
          !Number.isSafeInteger(tape.ticks) ||
          tape.ticks < 1 ||
          !Array.isArray(tape.seeds) ||
          tape.seeds.length !== 3 ||
          !Array.isArray(tape.changes) ||
          !tape.changes.length
        )
          fail('Invalid recording.');
        if (raw) fail('Recording already exists.', 409);
        await mkdir(directory, { recursive: true });
        await atomicWrite(file, JSON.stringify(tape));
        return { id };
      }),
    stats: (incoming = []) =>
      serial(async () => {
        if (!Array.isArray(incoming)) fail('Expected statistics records.');
        incoming.forEach(validateRecord);
        await noLink(statsDir);
        const raw = await optionalRead(statsFile);
        const archive = raw === null ? { version: 1, records: [] } : JSON.parse(raw);
        if (archive?.version !== 1 || !Array.isArray(archive.records)) fail('Unsupported playtest file.');
        archive.records.forEach(validateRecord);
        if (incoming.length) {
          const seen = new Set(archive.records.map((r) => hash(JSON.stringify(r))));
          for (const record of incoming) {
            const id = hash(JSON.stringify(record));
            if (seen.has(id)) continue;
            seen.add(id);
            archive.records.push(record);
          }
          archive.records = currentSimulations(archive.records);
          const text = JSON.stringify(archive, null, 2) + '\n';
          if (text !== raw) {
            await mkdir(statsDir, { recursive: true });
            await atomicWrite(statsFile, text);
          }
        }
        return archive;
      }),
    list: () =>
      serial(async () => {
        await prepare();
        const listed = await entries();
        return place ? { ...listed, place: { kind: place.kind, folder: directory } } : listed;
      }),
    save: (request) =>
      serial(async () => {
        await prepare(true);
        if (!request || typeof request !== 'object') fail('Invalid save request.');
        const world = validate(request.world);
        const isNew = request.filename === null;
        const filename = isNew ? await newFilename(world.world.name) : request.filename;
        const target = worldPath(filename);
        const old = await optionalRead(target);
        if (isNew ? old !== null || request.revision !== null : old === null || request.revision !== hash(old)) {
          fail('This world changed on disk. Export your edits, then reload the world before saving.', 409);
        }
        if (old !== null && validate(JSON.parse(old)).key !== world.key)
          fail('World identity changed. Import it as a new copy instead.');
        const library = await entries();
        if (library.warnings.length) fail('Some world files are damaged; repair them before saving.');
        for (const entry of library.worlds) {
          if (entry.filename === filename) continue;
          if (entry.world.key === world.key) fail('Another file already uses this world key.', 409);
        }
        const index = await manifest();
        const complete = isComplete(world);
        const files = index.files.filter((f) => f !== filename);
        if (complete) {
          const position = index.files.indexOf(filename);
          if (position < 0) files.push(filename);
          else files.splice(position, 0, filename);
        }
        const text = JSON.stringify(world, null, 2) + '\n';
        const stamp = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID();
        const backup = `${filename.slice(0, -5)}--${stamp}.json`;
        // No main-file write happens unless both backups succeeded. First saves back up the incoming world.
        await writeFile(path.join(backups, backup), old ?? text, { flag: 'wx' });
        await writeFile(path.join(backups, `${backup.slice(0, -5)}--index.json`), index.raw ?? '[]\n', { flag: 'wx' });
        await atomicWrite(target, text);
        try {
          await atomicWrite(path.join(directory, 'index.json'), JSON.stringify(files, null, 2) + '\n');
        } catch (error) {
          if (old === null) await unlink(target);
          else await atomicWrite(target, old);
          throw error;
        }
        return { filename, revision: hash(text), backup: `world-backups/${backup}`, complete };
      }),
    readGameFile: (filename) =>
      serial(async () => {
        await prepare();
        const target = filename === 'index.json' ? path.join(directory, filename) : worldPath(filename);
        const raw = await optionalRead(target);
        if (raw === null) fail('World file not found.', 404);
        return raw;
      }),
  };
}

/** Local, same-origin JSON API. No arbitrary filesystem paths are accepted. */
export function worldFileMiddleware(store) {
  return async (req, res, next) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const stats = pathname === '/__playtest-stats';
    const replay = pathname === '/__playtest-replay';
    const id = replay ? new URL(req.url, 'http://localhost').searchParams.get('id') : null;
    if (!stats && !replay && pathname !== '/__world-files' && !pathname.startsWith('/worlds/')) return next();
    const send = (status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(typeof value === 'string' ? value : JSON.stringify(value));
    };
    try {
      // Static game reads remain available; only the editor's disk API is local-only.
      if (pathname.startsWith('/worlds/')) {
        if (req.method !== 'GET') return send(405, { error: 'Method not allowed.' });
        return send(200, await store.readGameFile(decodeURIComponent(pathname.slice('/worlds/'.length))));
      }
      const host = new URL(`http://${req.headers.host}`).hostname;
      const remote = req.socket.remoteAddress;
      if (
        !['localhost', '127.0.0.1', '[::1]'].includes(host) ||
        !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)
      )
        fail('World editing is only available on this computer.', 403);
      if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)
        fail('Cross-origin access denied.', 403);
      if (replay && req.method === 'GET') return send(200, await store.replay(id));
      if (req.method === 'GET') return send(200, stats ? await store.stats() : await store.list());
      if (req.method !== 'POST') return send(405, { error: 'Method not allowed.' });
      if (!req.headers.origin || !req.headers['content-type']?.startsWith('application/json'))
        fail('Same-origin JSON requests are required.', 403);
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > (replay ? 16 : 2) * 1024 * 1024) fail('File exceeds the upload limit.', 413);
        chunks.push(chunk);
      }
      const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (replay) return send(200, await store.replay(id, data));
      return send(200, stats ? await store.stats(data) : await store.save(data));
    } catch (error) {
      send(error.status ?? 400, { error: error.message });
    }
  };
}
