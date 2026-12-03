import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

const fingerprint = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function optionalRead(file) {
  try {
    return await readFile(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function atomicWrite(file, data) {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, data, { flag: 'wx' });
    await rename(temp, file);
  } finally {
    await unlink(temp).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}

/**
 * Brings the worlds in a player's profile (`profile/public/worlds`, which the game plays and the editor saves into)
 * up to date with the worlds this build ships (`bundled`, with its index.json).
 *
 * `profile/seeded.json` records the fingerprint of each shipped world as it was installed. On every launch, a
 * shipped world whose fingerprint is unchanged since then is left alone, edited or not. A shipped world that is new,
 * or has changed since it was installed, is installed over the player's copy; if they had edited that copy (it no
 * longer matches what was installed, or nothing was recorded, as in builds before this one), it is backed up first
 * to `profile/world-backups`, beside the editor's own backups. Worlds the player made are never touched. New
 * shipped worlds are added to the end of the player's index.json, keeping their order and their own worlds.
 *
 * Returns the filenames installed (`added`: new to this profile, `updated`: replaced) and those backed up first.
 * Each file is written whole and the record last, so a launch cut short is finished by the next one.
 */
export async function seedWorlds(bundled, profile, now = new Date()) {
  const worlds = path.join(profile, 'public', 'worlds');
  const backups = path.join(profile, 'world-backups');
  const recordFile = path.join(profile, 'seeded.json');
  await mkdir(worlds, { recursive: true });
  const recordText = await optionalRead(recordFile);
  const record = recordText ? JSON.parse(recordText.toString('utf8')) : {};
  const known = new Set(Object.keys(record));
  const shipped = JSON.parse(await readFile(path.join(bundled, 'index.json'), 'utf8'));
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const report = { added: [], updated: [], backedUp: [] };

  for (const filename of shipped) {
    const next = await readFile(path.join(bundled, filename));
    const shippedPrint = fingerprint(next);
    // This version is already installed: the player's copy stays as they left it.
    if (record[filename] === shippedPrint) continue;
    const target = path.join(worlds, filename);
    const current = await optionalRead(target);
    if (current !== null) {
      const print = fingerprint(current);
      if (print === shippedPrint) {
        record[filename] = shippedPrint;
        continue;
      }
      if (print !== record[filename]) {
        await mkdir(backups, { recursive: true });
        const backup = `${filename.slice(0, -5)}--${stamp}--before-update.json`;
        await writeFile(path.join(backups, backup), current, { flag: 'wx' });
        report.backedUp.push(filename);
      }
      report.updated.push(filename);
    } else report.added.push(filename);
    await atomicWrite(target, next);
    record[filename] = shippedPrint;
  }

  const indexFile = path.join(worlds, 'index.json');
  const indexText = await optionalRead(indexFile);
  const index = indexText ? JSON.parse(indexText.toString('utf8')) : [];
  const fresh = shipped.filter((filename) => !known.has(filename) && !index.includes(filename));
  if (fresh.length || indexText === null)
    await atomicWrite(indexFile, JSON.stringify([...index, ...fresh], null, 2) + '\n');
  await atomicWrite(recordFile, JSON.stringify(record, null, 2) + '\n');
  return report;
}
