import type { MusicTrackId } from '../content/musicTracks';
import type { FrameTime } from '../engine/core/Time';
import type { PowerUpKind } from '../gameplay/types';
import type { World } from '../gameplay/World';
import type { MusicMode } from './audio/tracks/trackKit';
import type { ProgressUi, SaveStore } from './CampaignProgress';
import type { Records } from './records';
import type { RewardCue, RewardSummary, RewardView } from './rewards';
import type { LossSummary, PopupStyle, ResultSummary, ScreenId } from './UI';

/** What GameFlow needs from the rest of the game, as small interfaces, so it runs without a browser (see GameFlow). */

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
export interface FlowUi extends ProgressUi {
  showScreen(id: ScreenId | null): void;
  setHudVisible(visible: boolean): void;
  /** A new run starts: nothing the last one left on the HUD (callouts, bonuses in flight, its score) carries over. */
  resetRun(): void;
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
  /** The player is quitting the game: asks if they are sure, offering to save first if there is progress unsaved. */
  askQuit(): void;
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

/** Where the player's records and saved games are kept (Storage fits this as it is). */
export interface FlowStore extends SaveStore {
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
