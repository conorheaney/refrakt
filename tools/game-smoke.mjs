// Optional Windows browser smoke test of the game itself (npm run smoke runs it after the editor's): builds the game
// into its own folder under .tmp/ (dist/ is never touched), serves it with the shipped worlds, and plays it in
// headless Chrome or Edge (tools/smoke-browser.mjs). Covers the menus, settings, every world's first level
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
  const startLinks = await booted();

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

  // Every shipped world: pick it, choose power-ups, start level 1, and see the clock run.
  const worlds = await evaluate(
    `[...document.querySelectorAll('[data-ref="worldPick"] button')].map((b) => b.textContent)`,
  );
  assert.ok(worlds.length >= 7, `shipped worlds in the picker: ${worlds.join(', ')}`);
  for (const [i, name] of worlds.entries()) {
    await evaluate(`document.querySelector('[data-ref="worldPick"] [data-world-index="${i}"]').click()`);
    await click('[data-action="play"]');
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
    await click('[data-action="menu"]');
    await showing('menu');
  }
  await noNewShaders(startLinks, "the menus and every world's first level");

  // The attract-mode AI plays a real run and scores.
  await send('Page.navigate', { url: `${origin}/?autopilot&level=1` });
  const autopilotLinks = await booted();
  await click('[data-action="play"]');
  await showing(null);
  await until(async () => Number((await ref('score')).replace(/\D/g, '')) > 0, 'autopilot scores', 90000);
  await screenshot(path.join(artifacts, 'autopilot.png'));
  await noNewShaders(autopilotLinks, 'the autopilot run');

  assert.equal(errors.length, 0, JSON.stringify(errors));
  console.log(
    `PASS: game menus, settings, all ${worlds.length} worlds' first level (power-ups, start, clock, pause, resume, quit), autopilot scoring, no shaders built in play. Screenshots: ${artifacts}`,
  );
} finally {
  await close();
  server.closeAllConnections();
  server.close();
}
