import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seedWorlds } from './worlds.mjs';

const roots = [];
after(async () => {
  const parent = path.resolve('.tmp') + path.sep;
  for (const root of roots) {
    assert.ok(root.startsWith(parent) && path.basename(root).startsWith('desktop-worlds-test-'));
    await rm(root, { recursive: true, force: true });
  }
});

/** A build's shipped worlds (filename → text, in index order) and an empty profile. */
async function setup() {
  await mkdir('.tmp', { recursive: true });
  const root = await mkdtemp(path.resolve('.tmp/desktop-worlds-test-'));
  roots.push(root);
  const bundled = path.join(root, 'bundled');
  const profile = path.join(root, 'profile');
  const worlds = path.join(profile, 'public', 'worlds');
  /** Ships these worlds as the next build would. */
  const ship = async (files) => {
    await rm(bundled, { recursive: true, force: true });
    await mkdir(bundled, { recursive: true });
    for (const [filename, text] of Object.entries(files)) await writeFile(path.join(bundled, filename), text);
    await writeFile(path.join(bundled, 'index.json'), JSON.stringify(Object.keys(files)));
  };
  const launch = (when = new Date('2026-12-03T10:00:00Z')) => seedWorlds(bundled, profile, when);
  const read = (filename) => readFile(path.join(worlds, filename), 'utf8');
  const edit = (filename, text) => writeFile(path.join(worlds, filename), text);
  const index = async () => JSON.parse(await read('index.json'));
  const backups = async () => readdir(path.join(profile, 'world-backups')).catch(() => []);
  return { profile, worlds, ship, launch, read, edit, index, backups };
}

void test('a first launch installs every shipped world, in order', async () => {
  const { ship, launch, read, index, backups } = await setup();
  await ship({ 'a.json': 'A1', 'b.json': 'B1' });
  assert.deepEqual(await launch(), { added: ['a.json', 'b.json'], updated: [], backedUp: [] });
  assert.equal(await read('a.json'), 'A1');
  assert.deepEqual(await index(), ['a.json', 'b.json']);
  assert.deepEqual(await backups(), []);
  // Launching again changes nothing.
  assert.deepEqual(await launch(), { added: [], updated: [], backedUp: [] });
});

void test('a new build updates the worlds it changed and adds new ones, keeping the player’s order and worlds', async () => {
  const { ship, launch, read, edit, index } = await setup();
  await ship({ 'a.json': 'A1', 'b.json': 'B1' });
  await launch();
  // The player made a world of their own and moved b first.
  await edit('mine.json', 'MINE');
  await edit('index.json', JSON.stringify(['b.json', 'mine.json', 'a.json']));
  await ship({ 'a.json': 'A2', 'b.json': 'B1', 'c.json': 'C1' });
  assert.deepEqual(await launch(), { added: ['c.json'], updated: ['a.json'], backedUp: [] });
  assert.equal(await read('a.json'), 'A2');
  assert.equal(await read('b.json'), 'B1');
  assert.equal(await read('mine.json'), 'MINE');
  assert.deepEqual(await index(), ['b.json', 'mine.json', 'a.json', 'c.json']);
});

void test('an edited world stays until its shipped version changes, then is backed up and replaced', async () => {
  const { profile, ship, launch, read, edit, backups } = await setup();
  await ship({ 'a.json': 'A1', 'b.json': 'B1' });
  await launch();
  await edit('a.json', 'A1 edited');
  // A build that leaves a alone keeps the player's edit.
  await ship({ 'a.json': 'A1', 'b.json': 'B2' });
  assert.deepEqual(await launch(), { added: [], updated: ['b.json'], backedUp: [] });
  assert.equal(await read('a.json'), 'A1 edited');
  // A build that changes a installs it, the edit backed up first.
  await ship({ 'a.json': 'A2', 'b.json': 'B2' });
  assert.deepEqual(await launch(), { added: [], updated: ['a.json'], backedUp: ['a.json'] });
  assert.equal(await read('a.json'), 'A2');
  const [backup] = await backups();
  assert.match(backup, /^a--2026-12-03T10-00-00-000Z--before-update\.json$/);
  assert.equal(await readFile(path.join(profile, 'world-backups', backup), 'utf8'), 'A1 edited');
});

void test('a profile from a build before this one: unchanged copies are kept as they are, others backed up', async () => {
  const { profile, worlds, ship, launch, read, index, backups } = await setup();
  // Seeded the old way: the files and index, no record.
  await mkdir(worlds, { recursive: true });
  await writeFile(path.join(worlds, 'a.json'), 'A1');
  await writeFile(path.join(worlds, 'b.json'), 'B1');
  await writeFile(path.join(worlds, 'index.json'), JSON.stringify(['a.json', 'b.json']));
  await ship({ 'a.json': 'A1', 'b.json': 'B2' });
  assert.deepEqual(await launch(), { added: [], updated: ['b.json'], backedUp: ['b.json'] });
  assert.equal(await read('b.json'), 'B2');
  assert.deepEqual(await index(), ['a.json', 'b.json']);
  assert.equal((await backups()).length, 1);
  // From now on it is recorded like any other.
  const record = JSON.parse(await readFile(path.join(profile, 'seeded.json'), 'utf8'));
  assert.deepEqual(Object.keys(record), ['a.json', 'b.json']);
});

void test('a shipped world the player removed from their list is not added back', async () => {
  const { ship, launch, edit, index } = await setup();
  await ship({ 'a.json': 'A1', 'b.json': 'B1' });
  await launch();
  await edit('index.json', JSON.stringify(['a.json']));
  await ship({ 'a.json': 'A1', 'b.json': 'B2' });
  await launch();
  assert.deepEqual(await index(), ['a.json']);
});
