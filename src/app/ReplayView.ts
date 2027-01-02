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
/** Steps between view updates while jumping through a recording: a quarter of a second. */
const SEEK_STEP = 30;

/** Separate entry point. No GameFlow, live input, audio, record writes or campaign navigation. */
export function replayView(canvas: HTMLCanvasElement, root: HTMLElement) {
  const tell = (value: object) => window.parent.postMessage({ type: 'replay', run, ...value }, location.origin);
  let speed = 1,
    playing = true;
  let loaded = false;
  /** Asked for by the editor, done on the next frame: another recording of the same world, and a step to jump to. */
  let next: Recording | undefined;
  let seek: number | undefined;
  /** The editor's number for the recording showing, so it can tell old progress from new. */
  let run = 0;
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || event.origin !== location.origin || event.data?.type !== 'replay') return;
    if (event.data.playback && !loaded) {
      loaded = true;
      void start(event.data.playback).catch(() => tell({ error: 'Unable to load recording' }));
    }
    if (typeof event.data.playing === 'boolean') playing = event.data.playing;
    if (event.data.tape) {
      next = event.data.tape;
      // A jump still waiting was within the recording before.
      seek = undefined;
    }
    if (Number.isInteger(event.data.run)) run = event.data.run;
    if (Number.isInteger(event.data.seek)) seek = event.data.seek;
    if ([0.25, 0.5, 1, 2, 4].includes(event.data.speed)) speed = event.data.speed;
  });
  tell({ ready: true });
  async function start({ file, tape: first }: Playback) {
    let tape = first;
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
      onNewGame: noop,
      onLoadGame: noop,
      onDeleteGame: noop,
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
    /** Plays on to `tick` unseen, from the start if it is behind. The views follow in coarse steps, to settle there. */
    function jump(tick: number) {
      const target = Math.max(0, Math.min(tape.ticks, tick));
      if (target < world.tick) begin();
      while (world.tick < target) {
        const from = world.tick;
        const until = Math.min(target, from + SEEK_STEP);
        while (world.tick < until) world.advance();
        const elapsed = (until - from) * SIM.step;
        view.update(frameTime(elapsed, elapsed), 1);
        ui.update(elapsed, world, world.score);
      }
    }
    begin();
    await view.prewarm((scene, camera) => renderer.compile(scene, camera));
    let last = performance.now(),
      pending = 0,
      done = false;
    const frame = (now: number) => {
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
      last = now;
      let moved = false;
      try {
        if (next) {
          tape = next;
          next = undefined;
          begin();
          moved = true;
        }
        if (seek !== undefined) {
          jump(seek);
          seek = undefined;
          moved = true;
        }
      } catch {
        next = seek = undefined;
        tell({ error: 'Unable to load recording' });
      }
      if (moved) {
        done = false;
        pending = 0;
      }
      // A jump shows where it landed even while paused.
      if (!moved && (done || !playing || document.hidden)) {
        requestAnimationFrame(frame);
        return;
      }
      const before = world.tick;
      if (playing && !moved) pending += dt * speed;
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
      if (moved || done || before === 0 || Math.floor(before / 12) !== Math.floor(world.tick / 12))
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
