import { REFRAKT, SIM } from '../gameplay/config';
import { COMBO_LOSS, COMBO_PAYOUT, COMBO_START, LIFE_LOST, REFRAKT_START, WORMHOLE_STRIKE } from '../gameplay/moments';
import { POWERUPS } from '../gameplay/powerups/powerUps';
import type { LossCause, PowerUpKind } from '../gameplay/types';
import type { Campaign } from '../content/campaign';
import type { MusicTrackId } from '../content/musicTracks';
import { StateMachine } from '../engine/core/StateMachine';
import { FixedStepper, frameTime, TimeFx, type FrameTime } from '../engine/core/Time';
import type { World } from '../gameplay/World';
import { PaddleDriver } from '../gameplay/PaddleDriver';
import type { MusicMode } from './audio/tracks/trackKit';
import type { LaunchOptions } from './launchOptions';
import type { LossSummary, PopupStyle, ResultSummary, ScreenId, UiAction } from './UI';
import { bestScore, bestTime, levelKey, withScore, withTime, type Records } from './records';
import { buildRewards, RewardTimeline, type RewardCue, type RewardSummary, type RewardView } from './rewards';

export type GameState =
  'menu' | 'loadout' | 'playing' | 'paused' | 'lifelost' | 'transition' | 'rewards' | 'gameover' | 'victory';

/** What the flow needs from the 3D view (Game adapts GameView and its camera rig to this). */
export interface FlowView {
  /** How strongly effects play: subdued in the menu's attract mode, full in a run. */
  intensity: number;
  /** Set while the power-up console stands where the paddle and ball wait: they are not drawn. */
  stowed: boolean;
  /** Advances the view by this frame's clocks; `alpha` interpolates between simulation steps. */
  update(time: FrameTime, alpha: number): void;
  /** The field X under a pointer position (normalised device coordinates), or null off the play plane. */
  pointerToFieldX(ndcX: number, ndcY: number): number | null;
  /** Where a field point appears on screen (normalised device coordinates), for popups. */
  project(x: number, y: number): { x: number; y: number };
  /** Where in the field the combo's callouts sit. */
  readonly comboCalloutAt: { readonly x: number; readonly y: number };
  /** The clear's confetti over the scene. */
  celebrate(): void;
}

/** What the flow needs from the HUD and menus (UI fits this as it is). */
export interface FlowUi {
  showScreen(id: ScreenId | null): void;
  setHudVisible(visible: boolean): void;
  /** A new run starts: nothing the last one left on the HUD (callouts, bonuses in flight, its score) carries over. */
  resetRun(): void;
  setMenuBest(best: number): void;
  openLoadout(preselect: readonly PowerUpKind[], picks: number, left: (kind: PowerUpKind) => number): void;
  /** A title over the scene, up among the bricks, or `centred` in the middle of the screen. */
  banner(title: string, subtitle?: string, seconds?: number, centred?: boolean): void;
  popup(text: string, ndcX: number, ndcY: number, color: number, style?: PopupStyle): void;
  comboHeld(): void;
  /**
   * Show the combo and its multiplier where play is clear of the paddle.
   */
  comboStarted(multiplier: number, ndcX: number, ndcY: number): void;
  /** Its last seconds: `left` of them, counted down in the middle of the screen. */
  comboCountdown(left: number): void;
  comboCompleted(bonus: number, ndcX: number, ndcY: number): void;
  lifeLost(missedPoints: number): void;
  setResult(screen: 'gameover' | 'victory', result: ResultSummary): void;
  /** The game holds on a lost life: shows why, the lives left and, if the time ran out, the ways to go on. */
  showLifeLost(loss: LossSummary): void;
  /** Opens the rewards screen for a cleared level; renderRewards then draws each frame of its count. */
  showRewards(summary: RewardSummary): void;
  renderRewards(view: RewardView): void;
  setLevel(index: number): void;
  update(dt: number, world: World, best: number): void;
}

/** What the flow needs from sound (Game adapts AudioDirector and Music to this). */
export interface FlowAudio {
  /** Gameplay sound effects on (a run) or off (the menu's attract mode). */
  setEffectsEnabled(on: boolean): void;
  setPaused(paused: boolean): void;
  setMusicTrack(track: MusicTrackId): void;
  setMusicMode(mode: MusicMode): void;
  setMusicIntensity(intensity: number): void;
  /** The clear's fanfare. */
  levelClear(): void;
  /** A moment in the rewards count (a row landing, the total slamming in). */
  rewardCue(cue: RewardCue): void;
}

/** What the flow needs from keyboard, mouse and touch (Input fits this as it is). */
export interface FlowInput {
  readonly axis: number;
  readonly pointerActive: boolean;
  readonly pointerX: number;
  readonly pointerY: number;
  /** True once per launch press (click, Space). */
  consumeAction(): boolean;
  /** Forgets held keys and pending presses. */
  reset(): void;
}

/** Where the player's records are kept (Storage fits this as it is). */
export interface FlowStore {
  loadRecords(): Records;
  saveRecords(records: Records): void;
}

export interface FlowPorts {
  readonly view: FlowView;
  readonly ui: FlowUi;
  readonly audio: FlowAudio;
  readonly input: FlowInput;
  readonly store: FlowStore;
  /** Seeds for new runs and the menu demo; random by default (tests pass a fixed one). */
  readonly seed?: () => number;
}

/** Seconds the clear's banner holds over the scene before the rewards screen opens. */
const TRANSITION_TIME = 1.5;
/** The combo's gold, as its slots and callouts have it. */
const COMBO_GOLD = 0xffd25a;
/** Seconds the autopilot leaves a finished rewards count, or the time-up choices, up before moving on. */
const AUTOPILOT_WAIT = 1.2;

/** The level a run starts on when the launch options name one (?level, or the editor's test play), else null. */
function startLevelFromOptions(options: LaunchOptions, campaign: Campaign): number | null {
  if (options.editorPreview) {
    // The previewed world is the whole campaign (see main.ts).
    const { stage } = options.editorPreview;
    return stage >= 0 && stage < campaign.levelCount ? stage : 0;
  }
  const level = options.level;
  return level !== null && level >= 1 && level <= campaign.levelCount ? level - 1 : null;
}

function randomSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
}

/**
 * The game's flow: the high-level states (menu with its attract-mode demo, power-up picker, playing, paused,
 * level transition, game over, victory), the fixed-step timing with hit-stop and slow motion, the player's
 * steering, and how gameplay events turn into banners, popups, music and state changes. It drives the World
 * and talks to the view, HUD, sound, input and storage only through the small interfaces above, so it runs
 * without a browser (tests use fakes; Game plugs in the real ones and owns the frame loop).
 */
export class GameFlow {
  private readonly fsm = new StateMachine<GameState>();
  private readonly stepper = new FixedStepper(SIM.step, SIM.maxStepsPerFrame);
  private readonly timeFx = new TimeFx();
  /** Who moves the paddle (the player or the autopilot), and each step's input from it (gameplay/PaddleDriver.ts). */
  private readonly paddle: PaddleDriver;
  private readonly view: FlowView;
  private readonly ui: FlowUi;
  private readonly audio: FlowAudio;
  private readonly input: FlowInput;
  private readonly store: FlowStore;
  private readonly seed: () => number;

  /** Best scores by world and best clear times by level; real runs only (not the autopilot or the editor's test play). */
  private records: Records;
  private alpha = 0;
  /** Nearby brick awards in the same frame share a popup so blasts stay legible. */
  private readonly comboHits: { x: number; y: number; points: number }[] = [];
  /** Seconds (on the HUD's clock) until the combo payout showing has been read and has landed on the score. */
  private payoutLeft = 0;
  /** The clear is announced (once any payout is done), and the seconds left before the rewards open. */
  private clearShown = false;
  private transitionTimer = 0;
  /** Let the final missed combo leave the screen before covering it with the result. */
  private resultDelay = 0;
  /** The cleared level's rewards: made when it clears, counted on the rewards screen. */
  private rewards: RewardSummary | null = null;
  private rewardTimeline: RewardTimeline | null = null;
  /** Seconds the finished count has waited (the autopilot moves on by itself). */
  private rewardsWait = 0;
  /** What took the last life lost. */
  private lossCause: LossCause = 'ball';
  /** Seconds until the life-lost screen may show (a missed combo falls away first); below 0, how long it has shown. */
  private lossDelay = 0;
  private lossShown = false;
  private demoTimer = 0;
  private demoLevel = 0;
  /** World selected on the main menu. */
  private startWorld = 0;
  private runEnd: number;
  /**
   * A state change asked for from inside the simulation (level cleared, game over): applied once the frame's
   * steps have run (see update), so the rest of them never run under a state that has already been left.
   */
  private pendingState: GameState | null = null;
  /** The player's last confirmed power-up loadout this session (pre-selected next time); null before the first. */
  private lastLoadout: readonly PowerUpKind[] | null = null;
  /** The state a pause returns to: a level in play, the transition after one, or the power-up picker before it. */
  private resumeTo: 'playing' | 'transition' | 'loadout' = 'playing';
  /** Going back to `resumeTo`, rather than leaving the pause for something new. */
  private resuming = false;

  constructor(
    private readonly world: World,
    private readonly campaign: Campaign,
    private readonly options: LaunchOptions,
    ports: FlowPorts,
  ) {
    this.view = ports.view;
    this.ui = ports.ui;
    this.audio = ports.audio;
    this.input = ports.input;
    this.store = ports.store;
    this.seed = ports.seed ?? randomSeed;
    this.records = this.store.loadRecords();
    this.runEnd = campaign.runEndLevel(0);
    const { input, view } = this;
    this.paddle = new PaddleDriver(
      world,
      {
        get axis() {
          return input.axis;
        },
        pointerX: () => (input.pointerActive ? view.pointerToFieldX(input.pointerX, input.pointerY) : null),
        consumeAction: () => input.consumeAction(),
      },
      options.autopilot,
    );
    this.world.events.on('lifeLost', () => this.paddle.lifeLost());
    this.bindWorldEvents();
    this.registerStates();
  }

  /** The current state (null until start). */
  get state(): GameState | null {
    return this.fsm.current;
  }

  /** Opens on the menu, or straight into a run for the editor's test play. */
  start(): void {
    this.fsm.transition('menu');
    if (this.options.editorPreview) this.startGame();
  }

  /** Once per display frame: runs the current state for `realDt` seconds, then any state change it asked for. */
  update(realDt: number): void {
    this.fsm.update(realDt);
    this.applyPendingState();
  }

  // ------------------------------------------------------------------ actions

  onUiAction(action: UiAction): void {
    switch (action) {
      case 'play':
      case 'restart':
        this.startGame();
        break;
      case 'resume':
        if (this.fsm.is('paused')) this.resume();
        break;
      case 'pause':
        this.togglePause();
        break;
      case 'restartLevel':
        this.restartLevel();
        break;
      case 'nextBall':
        this.nextBall();
        break;
      case 'menu':
        this.fsm.transition('menu');
        break;
      case 'continue':
        this.continueRewards();
        break;
    }
  }

  /** The player confirmed their picks: only those kinds can drop this level. (None, if the level allows none or every kind has run out.) */
  confirmLoadout(kinds: readonly PowerUpKind[]): void {
    if (!this.fsm.is('loadout')) return;
    this.world.setLoadout(kinds.length ? kinds : null);
    this.lastLoadout = [...kinds];
    // The confirming click or key must not also launch the ball or move the paddle.
    this.input.reset();
    this.paddle.reset();
    this.showLevelBanner();
    this.fsm.transition('playing');
  }

  /** The next run and menu demo start in the selected world. */
  selectWorld(index: number): void {
    if (index === this.startWorld || index < 0 || index >= this.campaign.worlds.length) return;
    this.startWorld = index;
    if (!this.fsm.is('menu')) return;
    this.demoLevel = this.campaign.firstLevel(index);
    this.demoTimer = 0;
    this.ui.setMenuBest(this.bestIn(this.demoLevel));
    this.audio.setMusicTrack(this.campaign.musicTrackOf(this.demoLevel));
    this.world.loadLevel(this.demoLevel);
  }

  togglePause(): void {
    if (this.pausable || this.fsm.is('loadout')) this.fsm.transition('paused');
    else if (this.fsm.is('paused')) this.resume();
  }

  /** The window lost focus, the tab was hidden or the graphics context was lost: pause a level in play. (The picker waits anyway.) */
  autoPause(): void {
    if (this.pausable) this.fsm.transition('paused');
  }

  /** A level in play, or the transition after one (its countdown waits while paused). */
  private get pausable(): boolean {
    return this.fsm.is('playing') || this.fsm.is('transition');
  }

  // --------------------------------------------------------------- simulation

  /** Advances the simulation by real time (after time effects) and refreshes the view. */
  private simulate(realDt: number): void {
    const simDt = this.timeFx.apply(realDt);
    this.paddle.frame(this.timeFx.frozen, simDt, this.stepper.pending);
    this.alpha = this.stepper.advance(simDt, this.tick);
    if (this.world.comboActive) {
      for (const hit of this.comboHits) this.popup(`+${hit.points}`, hit.x, hit.y, COMBO_GOLD, 'combo');
    }
    this.comboHits.length = 0;
    // During a hit-stop the effects keep moving on real time; only the game itself holds still.
    this.view.update(frameTime(realDt, simDt, this.timeFx.frozen), this.alpha);
  }

  private readonly tick = (step: number): void => {
    this.world.step(step, this.paddle.input(step));
    this.paddle.afterStep();
  };

  /** Switches to `state` once the frame's simulation steps are done (see pendingState). */
  private requestState(state: GameState): void {
    this.pendingState = state;
  }

  private applyPendingState(): void {
    const state = this.pendingState;
    if (state === null) return;
    this.pendingState = null;
    this.fsm.transition(state);
  }

  // ------------------------------------------------------------------ states

  private registerStates(): void {
    const { fsm, world, ui, view, audio } = this;

    fsm.register('menu', {
      enter: () => {
        view.stowed = false;
        world.demo = true;
        audio.setEffectsEnabled(false);
        view.intensity = 0.3;
        this.timeFx.reset();
        this.stepper.reset();
        this.demoLevel = this.campaign.firstLevel(this.startWorld);
        this.demoTimer = 0;
        world.setLoadout(null); // attract mode drops every kind
        world.newGame(this.seed(), this.demoLevel);
        audio.setMusicTrack(this.campaign.musicTrackOf(this.demoLevel));
        audio.setMusicMode('menu');
        audio.setMusicIntensity(0.12);
        ui.setHudVisible(false);
        ui.setMenuBest(this.bestIn(this.demoLevel));
        ui.showScreen('menu');
      },
      update: (dt) => {
        this.simulate(dt);
        if (world.phase === 'cleared') {
          this.demoTimer += dt;
          if (this.demoTimer > 2.2) {
            this.demoTimer = 0;
            // Cycle through the picked world's levels.
            const first = this.campaign.firstLevel(this.startWorld);
            this.demoLevel = this.demoLevel + 1 < this.campaign.runEndLevel(first) ? this.demoLevel + 1 : first;
            world.loadLevel(this.demoLevel);
          }
        }
      },
    });

    // Power-up picker shown before every level, below the level itself, so the picks can suit it. It is already loaded
    // but the simulation is not stepped, so no time passes, nothing moves and nothing can drop.
    fsm.register('loadout', {
      enter: () => {
        ui.setHudVisible(true);
        audio.setMusicIntensity(0.15);
        view.stowed = true;
        // Back from a pause, the picks made so far still stand.
        if (this.resuming) ui.showScreen('loadout');
        else ui.openLoadout(this.lastLoadout ?? [], world.picks, (kind) => world.powerUps.dropsLeft(kind));
      },
      update: (dt) => {
        // The scene lives on around the held game: the bricks arrive, and its rain or snow keeps falling.
        view.update(frameTime(dt, 0, true), this.alpha);
        this.updateHud(dt);
      },
    });

    fsm.register('playing', {
      enter: () => {
        view.stowed = false;
        ui.showScreen(null);
        ui.setHudVisible(true);
      },
      update: (dt) => {
        this.simulate(dt);
        this.updateHud(dt);
        audio.setMusicIntensity(this.musicIntensity());
      },
    });

    fsm.register('paused', {
      enter: (previous) => {
        this.resumeTo = previous === 'transition' || previous === 'loadout' ? previous : 'playing';
        ui.showScreen('pause');
        audio.setMusicIntensity(0.1);
        audio.setPaused(true);
      },
      exit: () => audio.setPaused(false),
      update: (dt) => view.update(frameTime(dt, 0), this.alpha),
    });

    // A life was lost with more to spare. The loss plays out until the screen is dark, then the game holds there on the
    // reason: for a moment after a lost ball (or until a press), until the player chooses how to go on if the time ran
    // out. The light and the next ball come back after it.
    fsm.register('lifelost', {
      enter: () => {
        this.lossShown = false;
        audio.setMusicIntensity(0.1);
      },
      exit: () => audio.setPaused(false),
      update: (dt) => {
        const held = world.respawnRemaining <= LIFE_LOST.hold;
        // Held, only the effects run on, so the last sparks settle.
        if (held) view.update(frameTime(dt, 0, true), this.alpha);
        else this.simulate(dt);
        this.updateHud(dt);
        this.lossDelay -= dt;
        // The last brick can still go (a burning fuse) while the loss plays out: the level is cleared instead.
        if (!held || world.phase !== 'respawn' || this.lossDelay > 0) return;
        if (!this.lossShown) {
          this.lossShown = true;
          this.lossDelay = 0;
          ui.showLifeLost({
            cause: this.lossCause,
            lives: world.lives,
            canContinue: world.canContinue,
            extraTime: world.extraTime,
            score: world.score,
            levelPoints: world.levelPoints,
          });
          if (this.lossCause === 'time') audio.setPaused(true);
          this.input.consumeAction(); // pressed before the screen was up: not meant for it
        }
        if (this.lossCause === 'ball') {
          if (this.lossDelay <= -LIFE_LOST.ballLostHold || this.input.consumeAction()) fsm.transition('playing');
          return;
        }
        if (!this.options.autopilot || this.lossDelay >= -AUTOPILOT_WAIT) return;
        if (world.canContinue) this.nextBall();
        else this.restartLevel();
      },
    });

    fsm.register('transition', {
      enter: (previous) => {
        if (previous === 'paused') {
          // Back from a pause: the countdown carries on where it stopped.
          ui.showScreen(null);
          audio.setMusicIntensity(0.3);
          return;
        }
        this.clearShown = false;
        if (this.payoutLeft <= 0) this.showClear();
        // (No slow motion here: it ran the whole sim, paddle included, at 30% speed, so the paddle felt
        // stuck after every clear.)
        audio.setMusicIntensity(0.3);
      },
      update: (dt) => {
        this.simulate(dt);
        this.updateHud(dt);
        if (!this.clearShown) {
          // The last brick's combo has the screen to itself until its bonus lands.
          if (this.payoutLeft <= 0) this.showClear();
          return;
        }
        this.transitionTimer -= dt;
        if (this.transitionTimer > 0) return;
        if (this.rewards) fsm.transition('rewards');
        else this.nextLevel();
      },
    });

    // The cleared level's rewards count up over the scene (which keeps playing behind them). A press skips the
    // count, the next one moves on.
    fsm.register('rewards', {
      enter: () => {
        this.input.consumeAction();
        this.rewardTimeline = new RewardTimeline(this.rewards!);
        this.rewardsWait = 0;
        ui.showRewards(this.rewards!);
        audio.setMusicIntensity(0.22);
      },
      exit: () => {
        this.rewards = null;
        this.rewardTimeline = null;
      },
      update: (dt) => {
        // Read before the scene steps: the paddle behind the screen would otherwise take the press as a launch.
        const pressed = this.input.consumeAction();
        this.simulate(dt);
        this.updateHud(dt);
        const timeline = this.rewardTimeline!;
        for (const cue of timeline.advance(dt)) audio.rewardCue(cue);
        ui.renderRewards(timeline.view());
        if (timeline.finished) this.rewardsWait += dt;
        if (pressed || (this.options.autopilot && this.rewardsWait > AUTOPILOT_WAIT)) this.continueRewards();
      },
    });

    const showResult = (screen: 'gameover' | 'victory'): void => {
      ui.setHudVisible(false);
      ui.showScreen(screen);
    };
    const endScreen = (screen: 'gameover' | 'victory') => ({
      enter: (): void => {
        const name = this.campaign.worldDefAt(world.levelIndex).name;
        const newBest = this.recording && world.score > bestScore(this.records, name);
        if (newBest) this.saveRecords(withScore(this.records, name, world.score));
        ui.setResult(screen, {
          score: world.score,
          best: bestScore(this.records, name),
          newBest,
          level: world.levelIndex + 1,
          combos: world.combosCompleted,
          cause: screen === 'gameover' ? this.lossCause : null,
        });
        if (this.resultDelay <= 0) showResult(screen);
        audio.setMusicMode('menu');
        audio.setMusicIntensity(screen === 'victory' ? 0.6 : 0.08);
      },
      update: (dt: number): void => {
        this.simulate(dt);
        if (this.resultDelay <= 0) return;
        this.updateHud(dt);
        this.resultDelay -= dt;
        if (this.resultDelay <= 0) showResult(screen);
      },
    });
    fsm.register('gameover', endScreen('gameover'));
    fsm.register('victory', endScreen('victory'));
  }

  private startGame(): void {
    const world = this.world;
    world.demo = false;
    this.audio.setEffectsEnabled(true);
    this.view.intensity = 1;
    this.timeFx.reset();
    this.stepper.reset();
    this.input.consumeAction();
    this.paddle.reset();
    this.pendingState = null;
    const start = startLevelFromOptions(this.options, this.campaign) ?? this.campaign.firstLevel(this.startWorld);
    const preview = this.options.editorPreview;
    this.runEnd = preview && !preview.manualRun ? start + 1 : this.campaign.runEndLevel(start);
    world.newGame(this.seed(), start);
    this.ui.resetRun();
    this.beginLevel();
  }

  /** After the time ran out: the same level again from its power-up picker, the run otherwise as it was. */
  private restartLevel(): void {
    if (!this.holdingTimeUp) return;
    this.timeFx.reset();
    this.stepper.reset();
    this.input.consumeAction();
    this.paddle.reset();
    this.world.restartLevel();
    this.ui.resetRun();
    this.beginLevel();
  }

  /** The time ran out and its screen is up, waiting for the player to choose. */
  private get holdingTimeUp(): boolean {
    return this.fsm.is('lifelost') && this.lossShown && this.lossCause === 'time';
  }

  /** Spends another life to carry on after the time ran out: the light returns with the next ball, and play carries on. */
  private nextBall(): void {
    if (!this.holdingTimeUp || !this.world.continueLevel()) return;
    this.input.consumeAction();
    this.fsm.transition('playing');
  }

  /** A level has just been loaded: open the power-up picker (the QA autopilot skips it and allows every kind). */
  private beginLevel(): void {
    if (this.options.autopilot) {
      this.world.setLoadout(null);
      this.showLevelBanner();
      this.fsm.transition('playing');
    } else {
      this.fsm.transition('loadout');
    }
  }

  private showLevelBanner(): void {
    const index = this.world.levelIndex;
    const def = this.campaign.level(index);
    this.ui.banner(this.campaign.stageLabel(index).toUpperCase(), def.name, 1.9);
  }

  /** The clear's moment: its banner, fanfare and confetti. The rewards screen follows. */
  private showClear(): void {
    const index = this.world.levelIndex;
    const title = index + 1 >= this.runEnd ? 'VICTORY' : 'LEVEL CLEAR';
    this.clearShown = true;
    this.transitionTimer = TRANSITION_TIME;
    this.ui.banner(title, this.campaign.level(index).name, TRANSITION_TIME, true);
    this.audio.levelClear();
    this.view.celebrate();
  }

  /** Skips the rewards count, or once it has finished, goes on to the next level (or the victory screen). */
  private continueRewards(): void {
    const timeline = this.rewardTimeline;
    if (!timeline || !this.fsm.is('rewards')) return;
    if (!timeline.finished) {
      for (const cue of timeline.skip()) this.audio.rewardCue(cue);
      this.ui.renderRewards(timeline.view());
      return;
    }
    this.nextLevel();
  }

  private nextLevel(): void {
    const world = this.world;
    if (world.levelIndex + 1 >= this.runEnd) {
      this.fsm.transition('victory');
    } else {
      world.loadLevel(world.levelIndex + 1);
      this.beginLevel();
    }
  }

  private resume(): void {
    this.input.consumeAction();
    this.resuming = true;
    this.fsm.transition(this.resumeTo);
    this.resuming = false;
  }

  // ------------------------------------------------------------ world events

  private bindWorldEvents(): void {
    const { world, ui } = this;
    const ev = world.events;
    ev.on('levelLoaded', ({ index }) => {
      this.resultDelay = 0;
      this.payoutLeft = 0;
      if (world.demo) return;
      ui.setLevel(index);
      this.audio.setMusicTrack(this.campaign.musicTrackOf(index));
      this.audio.setMusicMode('game');
      // The level banner is shown once the power-up picker is confirmed (see showLevelBanner).
    });

    // The clear is announced over the scene (showClear); then the rewards screen counts up where its points came from.
    ev.on('levelCleared', ({ index, parts, time, tally }) => {
      if (world.demo) {
        this.view.celebrate();
        return;
      }
      const name = this.campaign.worldDefAt(index).name;
      const key = levelKey(name, this.campaign.stageOf(index) + 1);
      const before = bestTime(this.records, key);
      const records = withTime(this.records, key, time);
      // A new best is what withTime keeps, so the flag and the stored (rounded) time always agree.
      const newBestTime = this.recording && before !== null && records !== this.records;
      if (this.recording) this.saveRecords(records);
      this.rewards = buildRewards({
        tally,
        parts,
        newBestTime,
        final: index + 1 >= this.runEnd,
      });
      this.requestState('transition');
    });

    ev.on('gameOver', () => {
      if (!world.demo) this.requestState('gameover');
    });

    // Hit-stop freezes only for Refrakt's light show (refraktStarted below) and, briefly, a combo's start: a
    // freeze stops the paddle while the pointer keeps moving (simulate() holds its target for that reason).
    ev.on('comboHeld', () => {
      if (!world.demo) ui.comboHeld();
    });
    // Keep the opening and payout up among the bricks, clear of the ball on its way down.
    ev.on('comboStarted', ({ multiplier }) => {
      if (world.demo) return;
      // A beat for the player to find the ball (BallsView closes its ring in on it), then play eases back in.
      this.timeFx.hitStop(COMBO_START.hold);
      this.timeFx.slowMo(COMBO_START.slowMo.scale, COMBO_START.slowMo.seconds);
      const at = this.comboCalloutAt();
      ui.comboStarted(multiplier, at.x, at.y);
    });
    // What each brick adds to the payout, in gold where it broke.
    ev.on('comboHit', ({ points, x, y }) => {
      if (world.demo) return;
      const near = this.comboHits.find((hit) => Math.abs(hit.x - x) < 3.2 && Math.abs(hit.y - y) < 1.6);
      if (near) near.points += points;
      else this.comboHits.push({ x, y, points });
    });
    ev.on('comboCountdown', ({ left }) => {
      if (!world.demo) ui.comboCountdown(left);
    });
    ev.on('comboCompleted', ({ bonus }) => {
      if (world.demo) return;
      this.timeFx.hitStop(COMBO_PAYOUT.impact, COMBO_PAYOUT.countUp);
      this.payoutLeft = COMBO_PAYOUT.read + COMBO_PAYOUT.flight;
      const at = this.comboCalloutAt();
      ui.comboCompleted(bonus, at.x, at.y);
    });
    ev.on('lifeLost', ({ cause, lives, missedCombo }) => {
      if (world.demo) return;
      this.payoutLeft = 0; // the loss takes its callout off the screen
      this.timeFx.slowMo(LIFE_LOST.slowMo.scale, LIFE_LOST.slowMo.seconds);
      const delay = missedCombo > 0 ? COMBO_LOSS.drop : 0;
      this.lossCause = cause;
      if (lives === 0) this.resultDelay = delay;
      else {
        this.lossDelay = delay;
        this.requestState('lifelost');
      }
      ui.lifeLost(missedCombo);
    });

    ev.on('wormholeAppear', ({ exit }) => {
      if (!world.demo && !exit) this.timeFx.slowMo(WORMHOLE_STRIKE.slowMo.scale, WORMHOLE_STRIKE.slowMo.seconds);
    });

    ev.on('powerUpCollected', ({ kind, x, y }) => {
      if (world.demo) return;
      this.popup(POWERUPS[kind].name, x, y + 1.4, POWERUPS[kind].color);
    });

    ev.on('refraktStarted', () => {
      if (world.demo) return;
      // The moment the prism breaks, everything holds still while its light show plays out; then play eases
      // back in from slow motion.
      this.timeFx.hitStop(REFRAKT.freeze);
      this.timeFx.slowMo(REFRAKT_START.slowMo.scale, REFRAKT_START.slowMo.seconds);
      const { left, right, top } = world.boundary.bounds;
      const at = this.view.project((left + right) / 2, (top + world.shieldY) / 2);
      this.ui.popup('REFRAKT', at.x, at.y, 0xffffff, 'grand');
    });
  }

  /** Where the combo callouts sit on screen. */
  private comboCalloutAt(): { x: number; y: number } {
    const { x, y } = this.view.comboCalloutAt;
    return this.view.project(x, y);
  }

  private popup(text: string, x: number, y: number, color: number, style?: PopupStyle): void {
    const { left, right } = this.world.boundary.bounds;
    const clampedX = Math.max(left + 2, Math.min(right - 2, x));
    const at = this.view.project(clampedX, y);
    this.ui.popup(text, at.x, at.y, color, style);
  }

  // ------------------------------------------------------------------ helpers

  private updateHud(dt: number): void {
    this.payoutLeft = Math.max(0, this.payoutLeft - dt);
    this.ui.update(dt, this.world, Math.max(this.bestIn(this.world.levelIndex), this.world.score));
  }

  /** Real runs set records; the QA autopilot and the editor's test play of a world being made do not. */
  private get recording(): boolean {
    return !this.options.autopilot && !this.options.editorPreview;
  }

  /** The best score of the world a level belongs to. */
  private bestIn(levelIndex: number): number {
    return bestScore(this.records, this.campaign.worldDefAt(levelIndex).name);
  }

  private saveRecords(records: Records): void {
    if (records === this.records) return;
    this.records = records;
    this.store.saveRecords(records);
  }

  private musicIntensity(): number {
    const world = this.world;
    const progress = world.bricksTotal > 0 ? 1 - world.bricksRemaining / world.bricksTotal : 0;
    // A running combo lifts it, more with each brick it breaks.
    const combo = world.comboActive ? 0.12 + Math.min(0.15, world.comboBricks * 0.015) : 0;
    return 0.36 + combo + progress * 0.26;
  }
}
