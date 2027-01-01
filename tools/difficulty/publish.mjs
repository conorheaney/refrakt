import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

export async function publish(server, experiment) {
  const { onlyPlayer, score } = await server.ssrLoadModule('/tools/difficulty/score.ts');
  const { layouts, levelFingerprint, worldFingerprint } = await server.ssrLoadModule('/editor/src/layouts.ts');
  const { STANDARD } = await server.ssrLoadModule('/tools/difficulty/player.ts');
  const { validateWorld } = await server.ssrLoadModule('/src/content/authoredWorlds.ts');
  const { file } = experiment;
  assert.deepEqual(
    file,
    JSON.parse(await readFile('public/worlds/verdant-hollow.json', 'utf8')),
    'World changed since measurement',
  );
  const world = validateWorld(file);
  const results = score(experiment);
  const cards = layouts(world);
  // The page compares every player. The editor rates with one, so its report has to as well.
  const standard = score(onlyPlayer(experiment, STANDARD)).map((row) => ({ ...row, comparisons: undefined }));
  const archivePath = 'editor/src/playtests.json';
  const pagePath = 'reviews/verdant-hollow-playtest.html';
  const archive = JSON.parse(await readFile(archivePath, 'utf8'));
  let old = archive.find((test) => test.world === world.key);
  if (!old) archive.push((old = { world: world.key }));
  old.settings = worldFingerprint(world);
  old.runs = experiment.rounds;
  old.levels = cards.map(({ level, seconds }, i) => ({ layout: levelFingerprint(level, seconds, i), ...standard[i] }));
  const page = await readFile(pagePath, 'utf8');
  const rows = cards.map(({ level, speed, drops, seconds }, i) => ({
    name: level.name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()),
    speed: +speed.toFixed(3),
    ...results[i],
    drops,
    seconds,
    rows: level.rows,
  }));
  const lines = (items) => items.map((item) => JSON.stringify(item).replaceAll('<', '\\u003c')).join(',\n  ');
  const block = /const levels = \[[\s\S]*?\n\];/;
  assert.match(page, block);
  await writeFile(
    pagePath,
    page
      .replace(/const rounds = \d+;/, 'const rounds = ' + experiment.rounds + ';')
      .replace(/300, \d+ and 150 ms/, '300, ' + experiment.delayMs + ' and 150 ms')
      .replace(block, () => 'const levels = [\n  ' + lines(rows) + '\n];'),
  );
  await writeFile(
    archivePath,
    '[\n' +
      archive
        .map(
          (t) =>
            '  {\n    "world": ' +
            JSON.stringify(t.world) +
            ',\n    "settings": ' +
            JSON.stringify(t.settings) +
            ',\n    "runs": ' +
            t.runs +
            ',\n    "levels": [\n      ' +
            t.levels.map((l) => JSON.stringify(l)).join(',\n      ') +
            '\n    ]\n  }',
        )
        .join(',\n') +
      '\n]\n',
  );
}
