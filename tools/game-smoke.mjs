// Optional Windows browser smoke test of the game itself (npm run smoke runs it after the editor's): builds the game
// into its own folder under .tmp/ (dist/ is never touched), serves it with the shipped worlds, and plays it in
// headless Chrome or Edge (tools/smoke-browser.mjs). Covers the menus, settings, naming a new player, loading and
// deleting saved games, every world's first level
// (power-up choice, start, HUD clock running), pause and resume, quitting to the menu, and an autopilot run that
// scores. Fails on any uncaught page error, and on any shader built after the game has started: every one is built
// before play (GameView.prewarm), since building one mid-game freezes it for up to half a second.
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { openBrowser, serve, staticHandler } from './smoke-browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifacts = path.join(root, '.tmp', `game-smoke-${Date.now()}`);
const dist = path.join(artifacts, 'dist');
await build({ root, logLevel: 'warn', build: { outDir: dist, emptyOutDir: true } });
const { server, origin } = await serve(staticHandler(dist));
const { send, evaluate, until, press, screenshot, close, errors } = await openBrowser(artifacts, {
  width: 960,
  height: 540,
});

/** The screen showing (menu, loadout, pause, ...), or null in play. */
const screen = () => evaluate(`document.querySelector('[data-screen].visible')?.dataset.screen ?? null`);
const showing = (name) => until(async () => (await screen()) === name, `${name} screen`);
const click = (selector) =>
  evaluate(
    `(() => { const b = document.querySelector('[data-screen].visible ${selector}'); b.click(); return true; })()`,
  );
/** From the pause screen to the menu, through the question it asks. */
const quit = async () => {
  await click('[data-action="menu"]');
  await showing('confirm');
  await click('[data-answer="0"]');
  await showing('menu');
};
/** Shader programs linked since the page loaded (counted by the script installed below). */
const links = () => evaluate('window.__smokeLinks');
/** Waits for the menu after a page load, and returns the links made by then (the game's start). */
const booted = async () => {
  await showing('menu');
  // The first frames link the screen passes (bloom, colour, output), which draw only once a frame renders.
  await new Promise((resolve) => setTimeout(resolve, 1500));
  return links();
};
const noNewShaders = async (since, during) =>
  assert.equal((await links()) - since, 0, `shaders built after the game started, during ${during}`);
const ref = (name) => evaluate(`document.querySelector('[data-ref="${name}"]').textContent`);
/** Waits until the game has run a frame. */
const frames = () =>
  evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
const seconds = async () => {
  const [m, s] = (await ref('levelTime')).split(':').map(Number);
  return m * 60 + s;
};

try {
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      const link = WebGL2RenderingContext.prototype.linkProgram;
      window.__smokeLinks = 0;
      WebGL2RenderingContext.prototype.linkProgram = function (program) {
        window.__smokeLinks++;
        return link.call(this, program);
      };
    })()`,
  });
  await send('Page.navigate', { url: `${origin}/` });
  await booted();

  // How to play, and back.
  await click('[data-nav="howto"]');
  await showing('howto');
  assert.ok((await evaluate(`document.querySelectorAll('[data-ref="powerLegend"] li').length`)) > 0, 'power legend');
  await click('[data-nav="back"]');
  await showing('menu');

  // Settings: a change is kept when the screen is opened again.
  await click('[data-nav="settings"]');
  await showing('settings');
  await evaluate(
    `(() => { const q = document.querySelector('[data-ref="quality"]'); q.value = 'medium'; q.dispatchEvent(new Event('change', { bubbles: true })); })()`,
  );
  await click('[data-nav="back"]');
  await showing('menu');
  await click('[data-nav="settings"]');
  assert.equal(await evaluate(`document.querySelector('[data-ref="quality"]').value`), 'medium', 'quality kept');
  await click('[data-nav="back"]');
  await showing('menu');

  const worlds = await evaluate(
    `fetch('./worlds/index.json').then((r) => r.json()).then((files) =>
      Promise.all(files.map((file) => fetch('./worlds/' + file).then((r) => r.json()).then((w) => w.world.name))))`,
  );
  assert.ok(worlds.length >= 7, `shipped worlds: ${worlds.join(', ')}`);

  // A first visit: no saves to offer, and a new game needs a name. It opens in the first world, with nothing to save yet.
  const hidden = (name) => evaluate(`document.querySelector('[data-ref="${name}"]').hidden`);
  assert.deepEqual([await hidden('menuContinue'), await hidden('menuLoad')], [true, true], 'no saves on a first visit');
  await click('[data-nav="newgame"]');
  await showing('newgame');
  const canStart = () => evaluate(`!document.querySelector('[data-ref="newGameStart"]').disabled`);
  assert.equal(await canStart(), false, 'a new game waits for a name');
  await send('Input.insertText', { text: 'Ada' }); // the field has the keyboard already
  assert.equal(await canStart(), true, 'named');
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    code: 'Enter',
    key: 'Enter',
    text: '\r',
    windowsVirtualKeyCode: 13,
  });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
  await showing('loadout');
  assert.equal(`${await ref('worldName')} ${await ref('levelNum')}`, `${worlds[0]} 1`);
  await press('Escape');
  await showing('pause');
  const pauseSave = `document.querySelector('[data-screen="pause"] [data-action="save"]')`;
  assert.equal(await evaluate(`${pauseSave}.disabled`), true, 'nothing to save before a level is cleared');
  // Quitting asks first, and Cancel goes back.
  await click('[data-action="menu"]');
  await showing('confirm');
  await new Promise((resolve) => setTimeout(resolve, 600)); // faded in
  await screenshot(path.join(artifacts, 'quit.png'));
  await click('[data-nav="back"]');
  await showing('pause');
  await quit();

  // A save at the start of every shipped world: load it, choose power-ups, start the level, and see the clock run.
  await evaluate(
    `localStorage.setItem('refrakt.saves.v1', ${JSON.stringify(
      JSON.stringify(
        worlds.map((world, i) => {
          const start = { score: i * 1000, lives: 3, combos: 0 };
          return {
            id: `w${i}`,
            player: `P${i}`,
            world,
            stage: 0,
            ...start,
            drops: {},
            worldStart: start,
            savedAt: 100 - i,
          };
        }),
      ),
    )})`,
  );
  await send('Page.navigate', { url: `${origin}/?saves` });
  await until(async () => (await evaluate('location.search')) === '?saves', 'reload');
  const startLinks = await booted();
  assert.equal(await hidden('menuContinue'), false, 'Continue offered');
  for (const [i, name] of worlds.entries()) {
    await click('[data-nav="load"]');
    await showing('load');
    await click(`[data-load="w${i}"]`);
    await showing('loadout');
    // The level is on show behind the picker, named by the HUD.
    assert.equal(`${await ref('worldName')} ${await ref('levelNum')}`, `${name} 1`);
    // Nothing is picked on the first run (Start is off until the level's one is); later runs keep the last picks.
    const start = `document.querySelector('[data-ref="loadoutStart"]')`;
    if (i === 0) {
      assert.equal(await evaluate(`${start}.disabled`), true, 'Start off before the pick');
      await evaluate(
        `document.querySelectorAll('[data-ref="loadoutGrid"] .pick').forEach((b, i) => { if (i < 3) b.click(); })`,
      );
    }
    if (i === 0) {
      // Pausing here and going back keeps the picks.
      await evaluate(`document.querySelector('.pause-btn').click()`);
      await showing('pause');
      await click('[data-action="resume"]');
      await showing('loadout');
    }
    assert.equal(await evaluate(`${start}.disabled`), false, `${name}: Start on with its pick`);
    await click('[data-ref="loadoutStart"]');
    await showing(null);
    assert.equal((await ref('worldName')).toLowerCase(), name.toLowerCase(), 'HUD world name');
    // The level's own time shows once the HUD has drawn a frame of it.
    await frames();
    const goal = await seconds();
    assert.ok(goal > 0, `${name}: time goal on the clock`);
    // The clock waits for the ball.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.equal(await seconds(), goal, `${name}: clock waiting for the launch`);

    // Launched, Pause stops the clock and Resume carries on. (Paused soon: nobody is steering, so the ball is soon lost.)
    await press('Space', ' ');
    await frames(); // for the ball to leave
    await press('KeyP', 'p');
    await showing('pause');
    await new Promise((resolve) => setTimeout(resolve, 2500));
    assert.equal(await seconds(), goal, `${name}: clock stopped while paused`);
    await click('[data-action="resume"]');
    await showing(null);
    await until(async () => (await seconds()) < goal, `${name}: clock running once launched`, 60000);

    // Quit to the menu: from the pause screen. (There is no pausing while a lost ball plays out: ask again.)
    await screenshot(path.join(artifacts, `world-${i + 1}.png`));
    await until(async () => {
      if ((await screen()) === 'pause') return true;
      await press('Escape');
      return false;
    }, `${name}: the pause screen to quit from`);
    await quit();
  }
  await noNewShaders(startLinks, "the menus and every world's first level");

  // Deleting a save asks first, and comes back to the list.
  await click('[data-nav="load"]');
  await click('[data-delete="w0"]');
  await showing('confirm');
  await click('[data-answer="0"]');
  await showing('load');
  assert.equal(await evaluate(`document.querySelectorAll('[data-load]').length`), worlds.length - 1, 'save deleted');

  // The attract-mode AI plays a real run and scores.
  await send('Page.navigate', { url: `${origin}/?autopilot&level=1` });
  const autopilotLinks = await booted();
  await click('[data-nav="newgame"]');
  await showing(null);
  await until(async () => Number((await ref('score')).replace(/\D/g, '')) > 0, 'autopilot scores', 90000);
  await screenshot(path.join(artifacts, 'autopilot.png'));
  await noNewShaders(autopilotLinks, 'the autopilot run');

  assert.equal(errors.length, 0, JSON.stringify(errors));
  console.log(
    `PASS: game menus, settings, new game, saved games, all ${worlds.length} worlds' first level (power-ups, start, clock, pause, resume, quit), autopilot scoring, no shaders built in play. Screenshots: ${artifacts}`,
  );
} finally {
  await close();
  server.closeAllConnections();
  server.close();
}
