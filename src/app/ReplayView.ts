import { authoredEntry, validateWorld, type AuthoredWorld } from '../content/authoredWorlds';
import { Campaign } from '../content/campaign';
import { frameTime } from '../engine/core/Time';
import { Renderer } from '../engine/render/Renderer';
import { layoutStage } from '../engine/Stage';
import { SIM } from '../gameplay/config';
import { ReplayWorld, type Recording } from '../gameplay/Replay';
import { BackdropCache } from './backdrops';
import { GameView } from './GameView';
import { Storage } from './Storage';
import { UI } from './UI';

export type Playback = { file: AuthoredWorld; tape: Recording };
const noop = () => {};

/** Separate entry point. No GameFlow, live input, audio, record writes or campaign navigation. */
export function replayView(canvas: HTMLCanvasElement, root: HTMLElement) {
  const tell = (value: object) => window.parent.postMessage({ type: 'replay', ...value }, location.origin);
  let speed = 1,
    playing = true,
    restart = false;
  let loaded = false;
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || event.origin !== location.origin || event.data?.type !== 'replay') return;
    if (event.data.playback && !loaded) {
      loaded = true;
      void start(event.data.playback).catch(() => tell({ error: 'Unable to load recording' }));
    }
    if (typeof event.data.playing === 'boolean') playing = event.data.playing;
    if (event.data.restart) restart = true;
    if ([0.25, 0.5, 1, 2, 4].includes(event.data.speed)) speed = event.data.speed;
  });
  tell({ ready: true });
  async function start({ file, tape }: Playback) {
    const campaign = new Campaign([authoredEntry(validateWorld(file))]);
    const world = new ReplayWorld(campaign);
    const settings = Storage.loadSettings();
    const renderer = new Renderer(canvas);
    renderer.setQuality(settings.quality);
    const view = new GameView(world, renderer.gl, new BackdropCache((i) => campaign.worlds[i]?.background));
    view.rig.shakeScale = settings.screenShake ? 1 : 0;
    renderer.attach(view.scene, view.rig.camera);
    const ui = new UI(root, settings, campaign, {
      onClick: noop,
      onAction: noop,
      onWorldSelected: noop,
      onLoadoutConfirm: noop,
      onScoreFlight: noop,
      onSettingsChanged: noop,
    });
    ui.showScreen(null);
    ui.setHudVisible(true);
    ui.setLevel(tape.stage);
    const resize = () => {
      const layout = layoutStage(canvas.parentElement!, root);
      renderer.resize(layout.width, layout.height);
      view.resize(layout.aspect, renderer.bufferHeight);
    };
    window.addEventListener('resize', resize);
    resize();
    function begin() {
      world.begin(tape);
      ui.resetRun();
      // The loadout screen normally allows the brick entrance to finish before the first serve.
      view.update(frameTime(1.5, 0, true), 1);
    }
    begin();
    await view.prewarm((scene, camera) => renderer.compile(scene, camera));
    let last = performance.now(),
      pending = 0,
      done = false;
    const frame = (now: number) => {
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
      last = now;
      if (restart) {
        restart = done = false;
        pending = 0;
        begin();
      }
      if (done || !playing || document.hidden) {
        requestAnimationFrame(frame);
        return;
      }
      const before = world.tick;
      pending += dt * speed;
      while (pending >= SIM.step && world.tick < tape.ticks) {
        world.advance();
        pending -= SIM.step;
      }
      const elapsed = (world.tick - before) * SIM.step;
      done = world.tick >= tape.ticks;
      view.update(frameTime(elapsed, elapsed), done ? 1 : pending / SIM.step);
      ui.update(elapsed, world, world.score);
      const fx = view.refraktScreen;
      renderer.setRefrakt(fx.screenGlow, fx.hue);
      renderer.setColorSplit(fx.chroma);
      renderer.setDim(view.lossDim);
      if (renderer.render(dt)) resize();
      if (done || before === 0 || Math.floor(before / 12) !== Math.floor(world.tick / 12))
        tell({
          tick: world.tick,
          total: tape.ticks,
          done,
          outcome: world.phase === 'cleared' ? 'Cleared' : world.timeLeft === 0 ? 'Time up' : 'Game over',
        });
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
}
