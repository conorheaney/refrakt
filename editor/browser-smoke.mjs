// Optional Windows browser smoke test: node editor/browser-smoke.mjs (npm run smoke). It builds the game into its own
// folder under .tmp/, so the project's dist/ is never touched.
// Uses installed Chrome/Edge and an isolated profile (tools/smoke-browser.mjs); no additional npm dependencies.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build, createServer as createViteServer } from 'vite';
import { createWorldStore, worldFileMiddleware } from '../tools/world-store.mjs';
import { openBrowser, serve, sleep, staticHandler } from '../tools/smoke-browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifacts = path.join(root, '.tmp', `editor-smoke-${Date.now()}`);
const dist = path.join(artifacts, 'dist');
await build({ root, logLevel: 'warn', build: { outDir: dist, emptyOutDir: true } });
const validator = await createViteServer({
  root,
  configFile: false,
  // Only loads the validator: no file watcher (watching .tmp/ alone cost ~20 s).
  server: { middlewareMode: true, ws: false, watch: null },
  appType: 'custom',
});
const { validateWorld, unfinishedLevels } = await validator.ssrLoadModule('/src/content/authoredWorlds.ts');
await validator.close();
const store = createWorldStore(artifacts, validateWorld, (world) => unfinishedLevels(world).length === 0);
const diskApi = worldFileMiddleware(store);
// A separate world folder prevents smoke saves from touching the real campaigns.
await mkdir(path.join(artifacts, 'public/worlds'), { recursive: true });
await writeFile(path.join(artifacts, 'public/worlds/index.json'), '[]\n');
const serveStatic = staticHandler(dist);
const { server, origin } = await serve((req, res) => {
  void diskApi(req, res, () => {
    void serveStatic(req, res);
  });
});
const { send, evaluate, until, upload, close, errors } = await openBrowser(artifacts);
try {
  await send('Page.navigate', { url: `${origin}/editor/` });
  await until(() => evaluate('document.querySelectorAll(".cell").length === 156'), 'editor loaded');
  assert.equal(await evaluate('document.querySelectorAll("#level-select option").length'), 15);
  await evaluate(`document.querySelector('#world-name').value='Browser smoke world'; document.querySelector('#world-name').dispatchEvent(new Event('change'));
    document.querySelector('#save').click();`);
  await until(
    () => evaluate('document.querySelector("#status").textContent.includes("Draft saved")'),
    'draft disk save',
  );
  // Layouts works on drafts: selecting a level there, and going on to edit it, leaves the world unchanged.
  const design = (view) =>
    evaluate(
      `{const intent=document.querySelector('#intent');intent.value='${view}';intent.dispatchEvent(new Event('change'));}`,
    );
  await until(() => evaluate('document.querySelector("#level-difficulty").textContent !== ""'), 'statistics');
  await design('layouts');
  await until(() => evaluate('document.querySelectorAll(".layout-card").length === 15'), 'layout cards');
  assert.equal(await evaluate('document.querySelectorAll(".layout-actions [data-do=test]:disabled").length'), 15);
  await design('difficulty');
  assert.equal(await evaluate('document.querySelector("#run-simulation").disabled'), true);
  await design('layouts');
  await evaluate('document.querySelectorAll(".layout-edit")[5].click()');
  assert.equal(await evaluate('document.querySelector("#level-select").value'), '5');
  assert.match(await evaluate('document.querySelector("#dirty").textContent'), /^Saved/);
  assert.equal(await evaluate('document.querySelector("#layouts-select").value'), '5');
  await evaluate('document.querySelector("#layouts-edit").click()');
  assert.equal(await evaluate('document.querySelector("#intent").value'), 'level');
  assert.equal(await evaluate('document.querySelector("#layouts-board").hidden'), true);
  await evaluate('document.querySelector("#fill").click()');
  await design('layouts');
  assert.equal(await evaluate('document.querySelectorAll("#layout-list .layout-brick").length'), 13);
  assert.equal(await evaluate('document.querySelector(".layout-edit[aria-current] time").textContent'), '1:30');
  assert.equal(await evaluate('document.querySelectorAll(".layout-actions [data-do=test]:enabled").length'), 1);
  await design('level');
  await evaluate('document.querySelector("#undo").click()');
  await evaluate(`for(let i=0;i<15;i++){const s=document.querySelector('#level-select');s.value=String(i);s.dispatchEvent(new Event('change'));document.querySelector('#fill').click();}
    document.querySelector('#clear').click(); document.querySelector('#undo').click();`);
  assert.equal(
    await evaluate(`Array.from(document.querySelectorAll('.cell')).filter(cell => cell.dataset.symbol === '1').length`),
    13,
  );
  const imageData = await evaluate(
    `(() => {const c=document.createElement('canvas');c.width=1600;c.height=900;const x=c.getContext('2d');x.fillStyle='#246e7b';x.fillRect(0,0,1600,900);x.fillStyle='#9ee6df';x.beginPath();x.arc(1200,240,160,0,Math.PI*2);x.fill();return c.toDataURL('image/png').split(',')[1];})()`,
  );
  const imagePath = path.join(artifacts, 'background.png');
  await writeFile(imagePath, Buffer.from(imageData, 'base64'));
  await upload('#background-file', imagePath);
  await until(() => evaluate('!document.querySelector("#remove-background").hidden'), 'image upload');
  await evaluate('document.querySelector("#save").click()');
  await until(
    () => evaluate('document.querySelector("#status").textContent.includes("World saved for play")'),
    'complete disk save',
  );
  const saved = (await store.list()).worlds[0].world;
  assert.ok(saved.backgroundImage.startsWith('data:image/jpeg;base64,'));
  assert.equal(await evaluate('localStorage.getItem("refrakt.authored-worlds")'), null);
  const backup = path.join(artifacts, 'world.json');
  await writeFile(backup, JSON.stringify(saved));
  const stored = {
    key: 'refrakt.manual.demo.123.0.456',
    value: { stage: 0, seconds: 20, outcome: 'clear', losses: 0, returns: 4 },
  };
  await store.stats([stored]);
  // An attempt kept by the browser, as older editors did, stays out of the file: that is the only place for them.
  // Mark the old page: Page.reload returns before it is torn down, and its library would pass the check below.
  await evaluate(
    `localStorage.setItem('refrakt.manual.demo.123.0.456',JSON.stringify([{stage:0,seconds:25,outcome:'clear',losses:0,returns:9}]));window.__beforeReload = true`,
  );
  await send('Page.reload');
  await until(
    () => evaluate('!window.__beforeReload && document.querySelectorAll("#library option").length === 2'),
    'saved library reload',
  );
  await until(
    () => evaluate('document.querySelector("#stats-storage").textContent.startsWith("Saved")'),
    'stats read from the file',
  );
  assert.deepEqual((await store.stats()).records, [stored], 'no attempts taken from the browser');
  await evaluate('const s=document.querySelector("#library");s.selectedIndex=1;s.dispatchEvent(new Event("change"))');
  assert.equal(await evaluate('document.querySelector("#world-name").value'), 'Browser smoke world');
  // Scarabs (shared path tool): draw a nest (entry point then one path point, finished by clicking the last point
  // again), deselect and reselect it, Shift-click to add a point to its path, save.
  await evaluate(
    // Scarabs as the world's hazard (World settings), then Hazard in the design menu shows their nests.
    `const h=document.querySelector("#hazard");h.value="scarabs";h.dispatchEvent(new Event("change"));
     const i=document.querySelector("#intent");i.value="hazard";i.dispatchEvent(new Event("change"));
     document.querySelector("#scarab-add-nest").click();`,
  );
  const box = await evaluate(
    '(() => { const r = document.querySelector("#areas").getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()',
  );
  const at = (fx, fy) => ({ x: box[0] + box[2] * fx, y: box[1] + box[3] * fy });
  const click = async (p, modifiers = 0) => {
    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: p.x,
      y: p.y,
      button: 'left',
      buttons: 1,
      clickCount: 1,
      modifiers,
    });
    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: p.x,
      y: p.y,
      button: 'left',
      buttons: 0,
      clickCount: 1,
      modifiers,
    });
  };
  const count = (selector) => evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
  await click(at(0.55, 0.75));
  await click(at(0.61, 0.8));
  await click(at(0.61, 0.8));
  await until(
    async () => (await count('#scarab-layer .path.open.selected .path-handle')) === 2,
    'scarab nest drawn (entry and one path point), selected',
  );
  await click(at(0.6, 0.3));
  await until(async () => (await count('#scarab-layer .path.selected')) === 0, 'click on empty space deselects');
  const entry = await evaluate(
    '(() => { const r = document.querySelector("#scarab-layer .path-handle.anchor").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()',
  );
  await click(entry);
  await until(async () => (await count('#scarab-layer .path.open.selected')) === 1, 'click on a nest selects it');
  await click(at(0.42, 0.85), 8);
  await until(
    async () => (await count('#scarab-layer .path.open.selected .path-handle')) === 3,
    'shift-click adds a point to the end of the path',
  );
  await evaluate('document.querySelector("#save").click()');
  await until(async () => {
    const world = (await store.list()).worlds[0].world;
    const nest = world.hazards?.find((h) => h.kind === 'scarabs');
    return nest?.path?.length === 2;
  }, 'scarab nest and its path saved');
  // Lighting: add a light, drag it, turn it up, save; the world file has it where it was dropped.
  await evaluate(
    `{const i=document.querySelector("#intent");i.value="lighting";i.dispatchEvent(new Event("change"));
     document.querySelector("#light-add").click();}`,
  );
  await until(async () => (await count('#light-layer .light-handle.chosen')) === 1, 'light added and chosen');
  const dot = await evaluate(
    '(() => { const r = document.querySelector("#light-layer .light-dot").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()',
  );
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: dot.x,
    y: dot.y,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  for (let step = 1; step <= 5; step++)
    await send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: dot.x + step * 30,
      y: dot.y + step * 20,
      button: 'left',
      buttons: 1,
    });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: dot.x + 150,
    y: dot.y + 100,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  await evaluate(
    `{const b=document.querySelector('#light-settings [data-key="brightness"]');b.value="250";b.dispatchEvent(new Event("input"));b.dispatchEvent(new Event("change"));
     document.querySelector("#save").click();}`,
  );
  await until(async () => {
    const light = (await store.list()).worlds[0].world.lighting?.lights?.[0];
    return light?.brightness === 250 && light.x > 0 && light.y < 4;
  }, 'placed light moved, brightened and saved');
  await evaluate(`{const i=document.querySelector("#intent");i.value="hazard";i.dispatchEvent(new Event("change"));}`);
  const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await writeFile(path.join(artifacts, 'editor.png'), Buffer.from(screenshot.data, 'base64'));
  await evaluate('document.querySelector("#test").click()');
  await until(
    () =>
      evaluate(
        `document.querySelector('#game-preview').contentDocument?.querySelector('[data-screen="loadout"]')?.classList.contains('visible')`,
      ),
    'real game playtest',
    60000,
  );
  assert.equal(
    await evaluate(
      `['worldName', 'levelNum'].map((ref) => document.querySelector('#game-preview').contentDocument.querySelector('[data-ref="' + ref + '"]').textContent).join(' ')`,
    ),
    'Browser smoke world 1',
  );
  await evaluate(
    `const d=document.querySelector('#game-preview').contentDocument;for(let i=0;i<3;i++)d.querySelectorAll('[data-ref="loadoutGrid"] .pick')[i].click();d.querySelector('[data-ref="loadoutStart"]').click();`,
  );
  await sleep(1500);
  const play = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(path.join(artifacts, 'playtest.png'), Buffer.from(play.data, 'base64'));
  await evaluate('document.querySelector("#close-preview").click()');
  await until(() => evaluate('document.querySelector("#game-preview").src === "about:blank"'), 'playtest cleanup');
  // Testing from Layouts returns to the same cards, with the original level still selected for editing.
  await design('layouts');
  await evaluate("document.querySelectorAll('.layout-actions [data-do=test]')[14].click()");
  await until(
    () =>
      evaluate(
        `document.querySelector('#game-preview').contentDocument?.querySelector('[data-ref="levelNum"]')?.textContent === '15'`,
      ),
    'test a different level from the viewer',
    60000,
  );
  await evaluate('document.querySelector("#close-preview").click()');
  await until(
    () => evaluate('document.querySelector("#game-preview").src === "about:blank"'),
    'viewer playtest cleanup',
  );
  assert.equal(await evaluate('document.querySelector("#layouts-board").hidden'), false);
  assert.equal(await evaluate('document.querySelector("#level-select").value'), '0');
  await writeFile(
    path.join(artifacts, 'layouts.png'),
    Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'),
  );
  await design('difficulty');
  const timing = path.join(artifacts, 'timing.json');
  await writeFile(timing, JSON.stringify({ delayMs: 200, jitterMs: 75 }));
  await upload('#simulation-file', timing);
  await until(() => evaluate('document.querySelector("#simulation-timing").value === "personal"'), 'loaded timing');
  await evaluate('document.querySelector("#run-simulation").click()');
  await until(
    () => evaluate('document.querySelector("#simulation-status").textContent.includes("200 ± 75 ms")'),
    'quick simulation',
    60000,
  );
  await design('layouts');
  assert.equal(
    await evaluate(
      'Array.from(document.querySelectorAll(".layout-results")).every(r=>/^Difficulty [3-9]\\.\\d · \\d+% clear$/.test(r.textContent))',
    ),
    true,
  );
  // Tuning a level in the Difficulty view: only it is simulated again, and it is compared with the baseline. A real one
  // takes a Full run, so the quick one stands in for it.
  await until(async () => (await store.stats()).records.length === 2, 'stored simulation');
  const quick = (await store.stats()).records[1];
  assert.equal(quick.value.slot, 'latest');
  await store.stats([
    { ...quick, value: { ...quick.value, slot: 'baseline', recordedAt: '2020-01-01T00:00:00.000Z' } },
  ]);
  await design('difficulty');
  assert.equal(await count('#review-table tbody tr'), 15);
  assert.equal(await count('#review-chart .chart-line'), 1);
  assert.equal(
    await evaluate(
      "Array.from(document.querySelectorAll('#review-table tbody tr')).every(r=>/^(Danger|Wasted shots|Low rebounds|Slow finish|Brick count) /.test(r.cells[4].textContent)&&/^\\d+%$/.test(r.cells[5].textContent))",
    ),
    true,
  );
  // Remodel: a variation of the level, fully simulated, beside the level as it is. Closing it changes nothing.
  const beforeRemodel = (await store.stats()).records.length;
  await evaluate('document.querySelector("#difficulty-tools [data-remodel]").click()');
  assert.equal(await evaluate('document.querySelector("#remodel-dialog").open'), true);
  assert.ok((await evaluate('Number(document.querySelector("#remodel-target").value)')) >= 3);
  assert.ok((await count('#remodel-old-grid .layout-brick')) > 0);
  await evaluate('document.querySelector("#remodel-run").click()');
  await until(
    () => evaluate('document.querySelector("#remodel-status").textContent.includes("over 200 attempts")'),
    'remodelled level',
    120000,
  );
  assert.ok((await count('#remodel-new-grid .layout-brick')) > 0);
  assert.equal(await evaluate('document.querySelector("#remodel-use").disabled'), false);
  await evaluate('document.querySelector("#remodel-dialog .dialog-head button").click()');
  assert.equal((await store.stats()).records.length, beforeRemodel);
  await evaluate(
    `{const time=document.querySelector('#review-time');time.value='0:50';time.dispatchEvent(new Event('change'));}`,
  );
  assert.equal(await evaluate('document.querySelector("#run-simulation").textContent'), 'Update level 1');
  assert.equal(await count('#review-table tr.stale'), 1);
  await evaluate('document.querySelector("#run-simulation").click()');
  await until(
    () => evaluate('document.querySelector("#run-simulation").textContent === "Run simulation"'),
    'one level simulated again',
    60000,
  );
  assert.equal(await count('#review-table tr.stale'), 0);
  // The save brings back the records on disk, with the baseline; the run replaced the quick one.
  await until(async () => {
    await design('difficulty');
    return (await count('#review-chart .chart-before')) === 1;
  }, 'comparison with the baseline');
  const both = (await store.stats()).records.filter((r) => r.value.rows).map((r) => r.value);
  assert.deepEqual(both.map((v) => v.slot).sort(), ['baseline', 'latest']);
  for (const part of ['clears', 'time', 'hazard', 'play'])
    assert.deepEqual(both[0].rows[5][part], both[1].rows[5][part]);
  await writeFile(
    path.join(artifacts, 'difficulty.png'),
    Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'),
  );
  // Replay labels must come from the browser recordings, even when the report already lists failed seeds.
  await evaluate(`{
    const Original=window.Worker;
    window.checkedReplays=[];
    window.Worker=class extends Original{
      constructor(...args){super(...args);this.addEventListener('message',({data})=>{
        if(data.tape)window.checkedReplays.push(data.trace.outcome==='clear');
      })}
    };
    document.querySelector('#replays').click();
  }`);
  await until(
    () => evaluate("window.checkedReplays.length===10 && document.querySelectorAll('#replay-list button').length===10"),
    'browser replay labels',
  );
  assert.deepEqual(
    await evaluate("Array.from(document.querySelectorAll('#replay-list .outcome'),o=>o.textContent==='Cleared')"),
    await evaluate('window.checkedReplays'),
  );
  await evaluate("document.querySelector('#replay-filter [data-show=failed]').click()");
  assert.equal(
    await count('#replay-list button'),
    await evaluate('window.checkedReplays.filter((clear)=>!clear).length'),
  );
  // Watch one, then jump into it: the real game shows the recording there.
  await evaluate("document.querySelector('#replay-filter [data-show=all]').click()");
  await evaluate("document.querySelector('#replay-list button').click()");
  const position = () => evaluate("Number(document.querySelector('#replay-seek').value)");
  await until(
    async () => (await evaluate("document.querySelector('#replay-message').hidden")) && (await position()) > 0,
    'replay playing',
    60000,
  );
  await evaluate("document.querySelector('#replay-play').click()");
  await evaluate(
    "{const bar=document.querySelector('#replay-seek');bar.value='1200';bar.dispatchEvent(new Event('input'));}",
  );
  await sleep(1500);
  assert.equal(await position(), 1200);
  assert.equal(await count('#replay-track .track-line'), 1);
  await writeFile(
    path.join(artifacts, 'replay.png'),
    Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'),
  );
  // Leaving stops the game; its attempt and place are kept for coming back.
  await design('difficulty');
  assert.equal(await evaluate("document.querySelector('#replay-game').getAttribute('src')"), 'about:blank');
  await design('replays');
  assert.equal(await position(), 1200);
  assert.equal(await count('#replay-list button'), 10);
  await design('difficulty');
  await evaluate('document.querySelector("#run-simulation").click();document.querySelector("#run-simulation").click()');
  assert.match(await evaluate('document.querySelector("#simulation-status").textContent'), /^Cancelled/);
  await design('layouts');
  assert.equal(await evaluate('document.querySelector(".layout-results").textContent.includes("% clear")'), true);
  assert.equal(await evaluate('document.querySelector("#reset-simulation").textContent'), 'Back to baseline');
  await evaluate('document.querySelector("#reset-simulation").click()');
  assert.equal(await evaluate('document.querySelector(".layout-results").textContent.includes("% clear")'), true);
  await evaluate('document.querySelector("#reset-simulation").click()');
  // Redrawn by the reset itself, while the board shows.
  assert.equal(await evaluate('document.querySelector(".layout-results").textContent'), '');
  await until(async () => !(await store.stats()).records.some((r) => r.value.rows), 'reset');
  const kept = (await store.stats()).records;
  assert.equal(kept[0].value.returns, 4);
  assert.ok(kept.slice(1).every((r) => r.value.reset));
  await evaluate('document.querySelector("#manual-run").click()');
  await until(
    () =>
      evaluate(
        `document.querySelector('#game-preview').contentDocument?.querySelector('[data-ref="levelNum"]')?.textContent === '1'`,
      ),
    'manual world starts on level one',
    60000,
  );
  assert.equal(await evaluate('document.querySelector("#preview").classList.contains("manual")'), true);
  // Deliver an attempt through the actual preview window, without relying on random ball motion.
  await evaluate(`document.querySelector('#game-preview').contentWindow.eval(
    "parent.postMessage({type:'refrakt-attempt',attempt:{stage:0,seconds:30,outcome:'clear',losses:0,returns:12}},location.origin)")`);
  await until(async () => (await store.stats()).records.length === kept.length + 1, 'manual attempt saved to disk');
  const manual = (await store.stats()).records.at(-1).value;
  assert.equal(manual.summary.clears, 1);
  assert.equal(manual.returns, 12);
  await evaluate('document.querySelector("#close-preview").click()');
  await until(() => evaluate('document.querySelector("#game-preview").src === "about:blank"'), 'end manual run');
  assert.equal(await evaluate('document.querySelector(".manual-results").textContent.includes("1/1 clears")'), true);
  // It cleared level 1, so it reached level 2.
  await design('difficulty');
  assert.equal(
    await evaluate(
      "document.querySelector('#review-table .reached').closest('tr').querySelector('.layout-number').textContent",
    ),
    '02',
  );
  await design('level');
  await upload('#import-file', backup);
  await until(
    () => evaluate('document.querySelector("#status").textContent.includes("imported as a new copy")'),
    'import',
  );
  await evaluate('document.querySelector("#save").click()');
  await until(async () => (await store.list()).worlds.length === 2, 'imported copy saved to disk');
  assert.equal(JSON.parse(await store.readGameFile('index.json')).length, 2);
  await send('Page.navigate', { url: `${origin}/` });
  // The game plays world files only: the two saved here (the smoke folder has no others), from the first. The menu opens
  // over anything already started: wait for it.
  await until(
    () =>
      evaluate(
        `location.pathname === '/' && document.querySelector('[data-screen="menu"]').classList.contains('visible')`,
      ),
    'main screen',
    60000,
  );
  await evaluate(
    `document.querySelector('[data-nav="newgame"]').click();
    const name = document.querySelector('[data-ref="playerName"]');
    name.value = 'Smoke';
    name.dispatchEvent(new Event('input'));
    document.querySelector('[data-nav="start"]').click();`,
  );
  await until(
    () => evaluate(`document.querySelector('[data-screen="loadout"]').classList.contains('visible')`),
    'saved-world run',
  );
  assert.equal(
    await evaluate(
      `['worldName', 'levelNum'].map((ref) => document.querySelector('[data-ref="' + ref + '"]').textContent).join(' ')`,
    ),
    'Browser smoke world 1',
  );
  assert.equal(errors.length, 0, JSON.stringify(errors));
  console.log(
    `PASS: painting, undo, upload, draft/ready save, reload, scarab nest and path editing, placed light editing, export-format import, original-game playtest, new campaign. Screenshots: ${artifacts}`,
  );
} finally {
  await close();
  server.closeAllConnections();
  server.close();
}
