import * as THREE from 'three';
import { recordAttempts } from './recordAttempts';
import { AudioDirector } from './audio/AudioDirector';
import { AudioEngine } from '../engine/audio/AudioEngine';
import { Music } from './audio/Music';
import { CORE_SAMPLES, SAMPLE_URLS, WISP_SAMPLES, worldSamples, worldSounds } from './audio/samples';
import type { Campaign } from '../content/campaign';
import { Storage, type Settings } from './Storage';
import { Input } from '../engine/input/Input';
import { GameView } from './GameView';
import { BackdropCache } from './backdrops';
import { Renderer } from '../engine/render/Renderer';
import { POWERUPS } from '../gameplay/powerups/powerUps';
import { POWERUP_KINDS, type PowerUpKind } from '../gameplay/types';
import { World } from '../gameplay/World';
import { RecordingWorld } from '../gameplay/Replay';
import type { LaunchOptions } from './launchOptions';
import { workWhenIdle } from '../engine/lateWork';
import { layoutStage } from '../engine/Stage';
import { UI } from './UI';
import { GameFlow } from './GameFlow';
import type { FlowAudio, FlowView } from './flowPorts';
import { WispDebugPanel } from './debug/WispDebugPanel';
import { PerfReadout } from './debug/PerfReadout';

/** The longest the game waits for its shaders and callouts (prewarmCallouts) before starting anyway (see Game.ready). */
const PREWARM_CAP_MS = 5000;

/**
 * Composition root. Builds the browser-facing pieces (renderer and 3D view, sound, HUD and menus, input),
 * plugs them into the game's flow (GameFlow: states, timing, steering, gameplay events), and owns the frame
 * loop, settings and window events. Gameplay rules live in World; presentation lives in GameView.
 */
export class Game {
  private readonly world: World;
  private readonly flow: GameFlow;
  /** Debug mode's performance readout (app/debug/PerfReadout.ts); null otherwise. */
  private readonly perf: PerfReadout | null;
  /** The power-up `?debugPower` keeps running, if any. */
  private readonly debugPower: PowerUpKind | undefined;
  private readonly renderer: Renderer;
  private readonly view: GameView;
  private readonly audio = new AudioEngine();
  private readonly music = new Music(this.audio);
  private readonly director: AudioDirector;
  private readonly ui: UI;
  private readonly input: Input;
  private readonly settings: Settings = Storage.loadSettings();
  private readonly stage: HTMLElement;
  private readonly uiRoot: HTMLElement;

  private lastTime = 0;
  private running = false;
  /**
   * Settles once the scene's shaders are built (GameView.prewarm), so play starts without building any. Capped,
   * so a driver that never reports them ready only costs the first frames a hitch.
   */
  readonly ready: Promise<void>;

  /** @param callouts The callouts' warm-up (prewarmCallouts), started before the worlds loaded. */
  constructor(
    canvas: HTMLCanvasElement,
    uiRoot: HTMLElement,
    campaign: Campaign,
    options: LaunchOptions,
    callouts: Promise<void>,
  ) {
    if (options.editorPreview?.manualRun && !options.autopilot && window.parent !== window) {
      const recorder = new RecordingWorld(campaign);
      this.world = recorder;
      recordAttempts(recorder, (attempt) =>
        window.parent.postMessage({ type: 'refrakt-attempt', attempt, recording: recorder.recording }, location.origin),
      );
    } else this.world = new World(campaign);
    if (import.meta.env.MODE === 'calibration' && !options.autopilot && !options.editorPreview && !options.debug) {
      void import('../../tools/difficulty/observe').then(({ observe }) => observe(this.world));
    }
    this.stage = canvas.parentElement ?? document.body;
    this.uiRoot = uiRoot;
    this.renderer = new Renderer(canvas);
    // Each world's uploaded background is decoded when one of its levels first shows (see BackdropCache).
    const backdrops = new BackdropCache((worldIndex) => this.world.campaign.worlds[worldIndex]?.background);
    this.view = new GameView(this.world, this.renderer.gl, backdrops, {
      debugArena: options.debugArena,
      debugLights: options.debugLights,
      // The ambience plays its own sound, quiet on the menu's demo like the rest (AudioDirector.enabled).
      audio: this.audio,
      ambienceSound: () => this.director.enabled,
    });
    this.renderer.attach(this.view.scene, this.view.rig.camera);
    this.audio.addSamples(SAMPLE_URLS);
    this.audio.want(CORE_SAMPLES);
    // Each world's hazard sounds load when one of its levels does (the menu demo's too); its ambience loads its own.
    // Every other world's recordings are let go then, so moving between worlds never piles up decoded audio.
    this.world.events.on('levelLoaded', ({ index }) => {
      const entry = campaign.worldAt(index);
      const keep = worldSounds(entry);
      // Forced on for debugging in a world without them, wisps keep their sounds too.
      if (this.world.wisps.isForced) keep.push(...WISP_SAMPLES);
      this.audio.retain(keep);
      this.audio.want(worldSamples(entry));
    });
    this.director = new AudioDirector(this.audio, this.world.events, this.music);

    this.ui = new UI(
      uiRoot,
      this.settings,
      campaign,
      {
        onAction: (action) => this.flow.onUiAction(action),
        onSettingsChanged: () => this.applySettings(true),
        onClick: () => {
          this.audio.unlock();
          this.director.uiClick();
        },
        onLoadoutConfirm: (kinds) => this.flow.confirmLoadout(kinds),
        onNewGame: (name) => this.flow.newCampaign(name),
        onLoadGame: (id) => this.flow.loadGame(id),
        onDeleteGame: (id) => this.flow.deleteGame(id),
        onScoreFlight: (moment) => this.director.scoreFlight(moment),
      },
      options.autopilot || options.editorPreview !== null,
    );
    this.input = new Input(canvas, {
      onGesture: () => this.audio.unlock(),
      onPause: () => {
        if (!this.ui.back()) this.flow.togglePause();
      },
      onMute: () => this.audio.toggleMute(),
    });

    this.flow = new GameFlow(this.world, campaign, options, {
      view: this.flowView(),
      ui: this.ui,
      audio: this.flowAudio(),
      input: this.input,
      store: Storage,
    });
    this.applySettings(false);
    this.debugPower = POWERUP_KINDS.find((k) => POWERUPS[k].modifiers && POWERUPS[k].name === options.debugPower);
    this.perf = options.debug ? new PerfReadout(this.ui, this.renderer) : null;
    if (options.debugWisps)
      new WispDebugPanel(this.world.wisps, {
        showFields: (on) => {
          this.view.showWispFields = on;
        },
        // Forced on in a world without them, they still need their sounds.
        wantSounds: () => this.audio.want(WISP_SAMPLES),
      });

    window.addEventListener('resize', this.onResize);
    window.addEventListener('blur', () => this.flow.autoPause());
    document.addEventListener('visibilitychange', () => {
      // A hidden tab pauses the game and goes silent (ambience loops included); shown again, sound resumes.
      if (document.hidden) this.flow.autoPause();
      this.audio.setSuspended(document.hidden);
    });
    this.renderer.onContextLost = () => this.flow.autoPause();
    this.renderer.onContextRestored = () => {
      this.view.contextRestored();
      this.onResize();
    };
    this.onResize();
    this.audio.prepare();
    // Show the menu title while the first frame is prepared. Editor previews skip the menu.
    if (!options.editorPreview) this.uiRoot.classList.add('starting');
    const built = this.view.prewarm((scene, camera) => this.renderer.compile(scene, camera));
    const drawn = Promise.all([built, callouts]);
    this.ready = Promise.race([drawn, new Promise((resolve) => setTimeout(resolve, PREWARM_CAP_MS))]).then(() => {});
  }

  start(): void {
    this.flow.start();
    this.uiRoot.classList.remove('starting');
    this.running = true;
    this.lastTime = performance.now();
    requestAnimationFrame(this.frame);
    workWhenIdle(this.view.lateWork);
  }

  /** GameView and its camera rig, as the flow sees them. */
  private flowView(): FlowView {
    const view = this.view;
    const ndc = new THREE.Vector3();
    return {
      get intensity() {
        return view.intensity;
      },
      set intensity(value: number) {
        view.intensity = value;
      },
      set stowed(value: boolean) {
        view.stowed = value;
      },
      update: (time, alpha) => view.update(time, alpha),
      pointerToFieldX: (ndcX, ndcY) => view.rig.pointerToFieldX(ndcX, ndcY),
      project: (x, y) => {
        view.rig.project(x, y, ndc);
        return { x: ndc.x, y: ndc.y };
      },
      get comboCalloutAt() {
        return view.comboCalloutAt;
      },
      celebrate: () => view.celebrate(),
    };
  }

  /** The audio director (sound effects) and music, as the flow sees them. */
  private flowAudio(): FlowAudio {
    const { director, music } = this;
    return {
      setEffectsEnabled: (on) => {
        director.enabled = on;
      },
      setPaused: (paused) => director.setPaused(paused),
      setMusicTrack: (track) => {
        music.track = track;
      },
      setMusicMode: (mode) => {
        music.mode = mode;
      },
      setMusicIntensity: (intensity) => music.setIntensity(intensity),
      levelClear: () => director.levelClear(),
      rewardCue: (cue) => director.rewardCue(cue),
    };
  }

  // --------------------------------------------------------------- main loop

  private readonly frame = (now: number): void => {
    if (!this.running) return;
    // The game's own CPU time starts here, not at `now`: the frame's start, before input handlers and other work.
    const start = performance.now();
    requestAnimationFrame(this.frame);
    const interval = now - this.lastTime;
    const realDt = Math.min(0.1, Math.max(0, interval / 1000));
    this.lastTime = now;
    try {
      this.music.update();
      this.keepDebugPower();
      this.flow.update(realDt);
      this.director.frame(this.world);
      const refrakt = this.view.refraktScreen;
      this.renderer.setRefrakt(refrakt.screenGlow, refrakt.hue);
      this.renderer.setColorSplit(refrakt.chroma);
      this.renderer.setDim(this.view.lossDim);
      if (this.renderer.render(realDt)) this.onResize();
      this.perf?.frame(interval, performance.now() - start);
    } catch (err) {
      this.running = false;
      console.error(err);
      this.ui.showFatal(err instanceof Error ? err.message : String(err));
    }
  };

  /** `?debugPower`: starts the named lasting power-up again whenever it is not running. */
  private keepDebugPower(): void {
    const { world, debugPower } = this;
    if (debugPower === undefined || world.demo || world.phase !== 'live' || world.hasEffect(debugPower)) return;
    world.powerUps.start(debugPower);
  }

  // ----------------------------------------------------------------- settings

  private applySettings(persist: boolean): void {
    const s = this.settings;
    this.audio.setVolumes(s.musicVolume, s.sfxVolume, s.ambienceVolume);
    this.view.rig.shakeScale = s.screenShake ? 1 : 0;
    this.renderer.setQuality(s.quality);
    this.onResize();
    if (persist) Storage.saveSettings(s);
  }

  private readonly onResize = (): void => {
    const layout = layoutStage(this.stage, this.uiRoot);
    this.input.refreshBounds();
    this.renderer.resize(layout.width, layout.height);
    this.view.resize(layout.aspect, this.renderer.bufferHeight);
  };
}
