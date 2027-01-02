import { describe, expect, it } from 'vitest';
import { GameFlow } from '../src/app/GameFlow';
import { parseLaunchOptions, type LaunchOptions } from '../src/app/launchOptions';
import type { ResultSummary, ScreenId } from '../src/app/UI';
import type { SaveState } from '../src/app/CampaignProgress';
import { parseSaves, type SavedGame } from '../src/app/saves';
import { emptyRecords, levelKey, type Records } from '../src/app/records';
import type { RewardCue, RewardSummary, RewardView } from '../src/app/rewards';
import { COMBO, REFRAKT } from '../src/gameplay/config';
import { COMBO_LOSS, COMBO_PAYOUT, LIFE_LOST } from '../src/gameplay/moments';
import { PowerUpKind } from '../src/gameplay/types';
import type { LossSummary } from '../src/app/UI';
import { World } from '../src/gameplay/World';
import { CLASSIC, SHIPPED_CAMPAIGN } from './support/worlds';

const FRAME = 1 / 60;
const PICKS = [PowerUpKind.Multi, PowerUpKind.Fire, PowerUpKind.Shield];

/** A GameFlow with fakes that record what it asks of the view, HUD, sound and storage. */
function harness(
  options: Partial<LaunchOptions> = {},
  records: Records = emptyRecords(),
  campaign = CLASSIC,
  games: readonly SavedGame[] = [],
) {
  const world = new World(campaign);
  const view = {
    intensity: 1,
    stowed: false,
    update() {},
    // The fake pointer reports field units directly.
    pointerToFieldX: (x: number) => x,
    project: (x: number, y: number) => ({ x, y }),
    comboCalloutAt: { x: 0, y: 0 },
    celebrations: 0,
    celebrate() {
      this.celebrations++;
    },
  };
  const ui = {
    screen: null as ScreenId | null,
    hud: false,
    banners: [] as string[],
    popups: [] as string[],
    loadouts: [] as number[],
    results: [] as (ResultSummary & { screen: string })[],
    showScreen(id: ScreenId | null) {
      this.screen = id;
    },
    setHudVisible(visible: boolean) {
      this.hud = visible;
    },
    saves: [] as readonly SavedGame[],
    setSaves(saves: readonly SavedGame[]) {
      this.saves = saves;
    },
    saveState: 'off' as SaveState,
    setSaveState(state: SaveState) {
      this.saveState = state;
    },
    quitAsked: 0,
    askQuit() {
      this.quitAsked++;
    },
    openLoadout() {
      this.loadouts.push(world.levelIndex);
    },
    subtitles: [] as string[],
    centred: [] as string[],
    banner(title: string, subtitle = '', _seconds = 0, centred = false) {
      if (centred) this.centred.push(title);
      this.banners.push(title);
      this.subtitles.push(subtitle);
    },
    holds: 0,
    comboHeld() {
      this.holds++;
    },
    comboStarted(multiplier: number) {
      this.popups.push(`COMBO x${multiplier}`);
    },
    comboCompleted(bonus: number) {
      this.popups.push(`+${bonus}`);
    },
    comboCountdown(left: number) {
      this.popups.push(`COMBO ${left}`);
    },
    runs: 0,
    resetRun() {
      this.runs++;
    },
    losses: 0,
    lifeLost(missedPoints: number) {
      this.losses++;
      if (missedPoints > 0) this.popups.push(`LOST ${missedPoints}`);
    },
    popup(text: string) {
      this.popups.push(text);
    },
    lossScreens: [] as LossSummary[],
    showLifeLost(loss: LossSummary) {
      this.lossScreens.push(loss);
      this.screen = 'lifelost';
    },
    rewards: [] as RewardSummary[],
    rewardViews: [] as RewardView[],
    showRewards(summary: RewardSummary) {
      this.rewards.push(summary);
      this.screen = 'rewards';
    },
    renderRewards(view: RewardView) {
      this.rewardViews.push(view);
    },
    setResult(screen: 'gameover' | 'victory', result: ResultSummary) {
      this.results.push({ screen, ...result });
    },
    setLevel() {},
    update() {},
  };
  const audio = {
    effects: false,
    paused: false,
    mode: '' as string,
    setEffectsEnabled(on: boolean) {
      this.effects = on;
    },
    setPaused(paused: boolean) {
      this.paused = paused;
    },
    setMusicTrack() {},
    setMusicMode(mode: string) {
      this.mode = mode;
    },
    setMusicIntensity() {},
    fanfares: 0,
    levelClear() {
      this.fanfares++;
    },
    cues: [] as RewardCue[],
    rewardCue(cue: RewardCue) {
      this.cues.push(cue);
    },
  };
  const input = {
    axis: 0,
    pointerActive: false,
    pointerX: 0,
    pointerY: 0,
    presses: 0,
    consumeAction() {
      if (this.presses === 0) return false;
      this.presses--;
      return true;
    },
    reset() {
      this.presses = 0;
      this.axis = 0;
    },
  };
  const store = {
    records,
    saves: 0,
    loadRecords() {
      return this.records;
    },
    saveRecords(records: Records) {
      this.records = records;
      this.saves++;
    },
    games: [] as readonly SavedGame[],
    full: false,
    loadGames() {
      return [...this.games];
    },
    saveGames(games: readonly SavedGame[]) {
      if (this.full) return false;
      this.games = games;
      return true;
    },
  };
  store.games = games;
  const flow = new GameFlow(
    world,
    campaign,
    { ...parseLaunchOptions(''), ...options },
    {
      view,
      ui,
      audio,
      input,
      store,
      seed: () => 7,
    },
  );
  /** Runs display frames for `seconds`. */
  const run = (seconds: number): void => {
    for (let t = 0; t < seconds - 1e-9; t += FRAME) flow.update(FRAME);
  };
  /** Clears the current level: every brick gone; the next step notices. */
  const clearLevel = (): void => {
    for (const brick of world.bricks) brick.alive = false;
    world.brickField.remaining = 0;
  };
  /** Starts a run and confirms the power-up picker. */
  const play = (): void => {
    flow.onUiAction('play');
    flow.confirmLoadout(PICKS);
  };
  /** Skips the rewards count and continues, as two clicks on Continue do. */
  const skipRewards = (): void => {
    flow.onUiAction('continue');
    flow.onUiAction('continue');
  };
  return { world, flow, view, ui, audio, input, store, run, clearLevel, play, skipRewards };
}

describe('GameFlow', () => {
  it('pulses the saved pips once on return, only in player games', () => {
    const { flow, play, world, ui } = harness();
    flow.start();
    play();
    world.brickBroken(50, 0, 5);
    world.paddleReturn();
    world.brickDamaged();
    expect(ui.holds).toBe(0);
    world.paddleReturn();
    expect(ui.holds).toBe(1);
    world.demo = true;
    world.brickDamaged();
    world.paddleReturn();
    expect(ui.holds).toBe(1);
  });

  it('shows the full missed payout once, including the base and multiplied brick points', () => {
    const { flow, play, world, ui } = harness();
    flow.start();
    play();
    world.combosDone = 1;
    for (let i = 0; i < COMBO.start; i++) world.brickBroken(50, 0, 5);
    world.brickBroken(80, 2, 5);
    world.events.emit('ballLost', { x: 7, remaining: 1 });
    expect(ui.losses).toBe(0);
    expect(ui.popups).toEqual(['COMBO x2']);
    const score = world.score;
    world.events.emit('ballLost', { x: -3, remaining: 0 });
    world.loseLife();
    expect(world.score).toBe(score);
    flow.update(FRAME);
    expect(ui.losses).toBe(1);
    expect(ui.popups).toEqual(['COMBO x2', 'LOST 410']);
    world.loseLife();
    expect(ui.popups).toEqual(['COMBO x2', 'LOST 410']);
  });

  it('lets a missed combo fall away before the life-lost screen covers it', () => {
    const { flow, play, world, ui, run } = harness();
    flow.start();
    play();
    for (let i = 0; i < COMBO.start; i++) world.brickBroken(50, 0, 5);
    world.levelTime = world.timeLimit;
    // The combo's opening hold comes first; the clock runs out after it.
    for (let i = 0; i < 60 && ui.losses === 0; i++) flow.update(FRAME);
    expect(ui.losses).toBe(1);
    run(COMBO_LOSS.drop - 0.1);
    expect(ui.lossScreens).toEqual([]);
    run(0.2);
    expect(ui.lossScreens).toHaveLength(1);
  });

  it('records the final result immediately but lets a missed combo fall before showing it', () => {
    const { flow, play, world, ui, run } = harness();
    flow.start();
    play();
    world.lives = 1;
    for (let i = 0; i < COMBO.start + 2; i++) world.brickBroken(50, 0, 5);
    world.events.emit('ballLost', { x: 1, remaining: 0 });
    world.loseLife();
    flow.update(FRAME);
    expect(ui.popups).toEqual(['COMBO x1', 'LOST 350']);
    expect(ui.results[0].score).toBe(350);
    expect(ui.screen).toBeNull();
    run(COMBO_LOSS.drop - 0.1);
    expect(ui.screen).toBeNull();
    run(0.15);
    expect(ui.screen).toBe('gameover');
  });

  it('groups nearby combo points for one frame and keeps distant hits separate', () => {
    const { flow, play, world, ui } = harness();
    flow.start();
    play();
    for (let i = 0; i < COMBO.start; i++) world.brickBroken(50, 0, 5);
    world.brickBroken(50, 0, 5);
    world.brickBroken(70, 1.76, 5);
    world.brickBroken(80, 8, 5);
    flow.update(FRAME);
    world.brickBroken(30, 0, 5);
    flow.update(FRAME);
    expect(ui.popups).toEqual(['COMBO x1', '+120', '+80', '+30']);
  });

  it('opens on the menu, with the attract-mode demo playing quietly', () => {
    const { flow, world, ui, audio, view, run } = harness();
    expect(flow.state).toBeNull();
    flow.start();
    expect(flow.state).toBe('menu');
    expect(world.demo).toBe(true);
    expect(ui.screen).toBe('menu');
    expect(ui.hud).toBe(false);
    expect(audio.effects).toBe(false);
    expect(audio.mode).toBe('menu');
    expect(view.intensity).toBe(0.3);
    run(5);
    expect(world.time).toBeGreaterThan(4); // the demo plays
  });

  it("cycles the demo through the menu world's levels", () => {
    const { flow, world, run, clearLevel } = harness();
    flow.start();
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      clearLevel();
      run(2.5);
      seen.push(world.levelIndex);
    }
    expect(seen).toEqual([1, 2, 3, 4]);
  });

  it('starts a run with the power-up picker, then plays with only the picked kinds', () => {
    const { flow, world, ui, audio, view } = harness();
    flow.start();
    flow.confirmLoadout(PICKS); // ignored outside the picker
    expect(flow.state).toBe('menu');
    flow.onUiAction('play');
    expect(flow.state).toBe('loadout');
    expect(view.stowed).toBe(true);
    expect(ui.loadouts).toEqual([0]);
    expect(world.demo).toBe(false);
    expect(audio.effects).toBe(true);
    expect(view.intensity).toBe(1);
    flow.confirmLoadout(PICKS);
    expect(flow.state).toBe('playing');
    expect(view.stowed).toBe(false);
    expect(world.loadout).toEqual(PICKS);
    expect(ui.banners).toEqual(['SPACE LEVEL 1']);
  });

  it('clears the HUD for every new run, a restart from a score of 0 included', () => {
    const { flow, ui } = harness();
    flow.start();
    expect(ui.runs).toBe(0); // the menu's demo is not a run
    flow.onUiAction('play');
    expect(ui.runs).toBe(1);
    flow.onUiAction('restart');
    expect(ui.runs).toBe(2);
  });

  it('keeps the simulation still in the power-up picker', () => {
    const { flow, world, run } = harness();
    flow.start();
    flow.onUiAction('play');
    const time = world.time;
    run(2);
    expect(world.time).toBe(time);
  });

  it('skips the picker under ?autopilot, allowing every kind, and plays by itself', () => {
    const { flow, world, run } = harness({ autopilot: true });
    flow.start();
    flow.onUiAction('play');
    expect(flow.state).toBe('playing');
    expect(world.loadout).toBeNull();
    run(3);
    expect(world.phase).toBe('live'); // the autopilot launched the ball
  });

  it('pauses and resumes, holding time still while paused', () => {
    const { flow, world, ui, audio, run, play } = harness();
    flow.start();
    play();
    run(1);
    flow.togglePause();
    expect(flow.state).toBe('paused');
    expect(ui.screen).toBe('pause');
    expect(audio.paused).toBe(true);
    const time = world.time;
    run(2);
    expect(world.time).toBe(time);
    flow.onUiAction('resume');
    expect(flow.state).toBe('playing');
    expect(audio.paused).toBe(false);
    run(1);
    expect(world.time).toBeGreaterThan(time);
  });

  it('pauses the power-up picker, going back to it as it was, and quits from there', () => {
    const { flow, ui, view } = harness();
    flow.start();
    flow.onUiAction('play');
    flow.autoPause(); // it waits for the player anyway
    expect(flow.state).toBe('loadout');
    flow.onUiAction('pause');
    expect([flow.state, ui.screen, view.stowed]).toEqual(['paused', 'pause', true]);
    flow.onUiAction('resume');
    expect([flow.state, ui.screen, view.stowed]).toEqual(['loadout', 'loadout', true]);
    expect(ui.loadouts).toEqual([0]); // not opened afresh, which would lose the picks
    flow.togglePause();
    flow.onUiAction('restart');
    expect([flow.state, ui.loadouts]).toEqual(['loadout', [0, 0]]);
    flow.togglePause();
    flow.onUiAction('menu');
    expect([flow.state, ui.quitAsked]).toEqual(['paused', 1]);
    flow.onUiAction('quit');
    expect([flow.state, view.stowed]).toEqual(['menu', false]);
  });

  it('pauses during the level transition, carrying on with its countdown after', () => {
    const { flow, world, ui, run, clearLevel, play, skipRewards } = harness();
    flow.start();
    play();
    clearLevel();
    run(1); // a second into the 1.5 s transition
    expect(flow.state).toBe('transition');
    flow.togglePause();
    expect(flow.state).toBe('paused');
    expect(ui.screen).toBe('pause');
    run(10); // a long pause: the countdown waits
    expect(flow.state).toBe('paused');
    flow.onUiAction('resume');
    expect(flow.state).toBe('transition');
    expect(ui.screen).toBeNull();
    run(0.35); // still within what was left of the countdown
    expect(flow.state).toBe('transition');
    run(0.3);
    expect(flow.state).toBe('rewards');
    skipRewards();
    expect(flow.state).toBe('loadout');
    expect(world.levelIndex).toBe(1);
  });

  it("lets the last brick's combo pay out before announcing the clear, a pause included", () => {
    const { flow, world, view, ui, audio, run, clearLevel, play } = harness();
    const payout = COMBO_PAYOUT.read + COMBO_PAYOUT.flight;
    flow.start();
    play();
    for (let i = 0; i < COMBO.start + 1; i++) world.brickBroken(50, 0, 5);
    clearLevel();
    // The combo's opening hold comes first; the clear is noticed after it.
    for (let i = 0; i < 120 && flow.state !== 'transition'; i++) flow.update(FRAME);
    expect(flow.state).toBe('transition');
    run(payout / 2);
    flow.togglePause();
    run(5);
    flow.onUiAction('resume');
    run(payout / 2 - 0.1);
    expect(ui.banners).not.toContain('LEVEL CLEAR');
    expect([audio.fanfares, view.celebrations]).toEqual([0, 0]);
    run(0.2);
    expect(ui.centred).toEqual(['LEVEL CLEAR']);
    expect([audio.fanfares, view.celebrations]).toEqual([1, 1]);
    run(1.2); // the banner still gets its full time
    expect(flow.state).toBe('transition');
    run(0.4);
    expect(flow.state).toBe('rewards');
  });

  it('auto-pauses the level transition too (lost focus, hidden tab, lost graphics)', () => {
    const { flow, run, clearLevel, play } = harness();
    flow.start();
    play();
    clearLevel();
    run(0.5);
    flow.autoPause();
    expect(flow.state).toBe('paused');
    flow.togglePause();
    expect(flow.state).toBe('transition');
  });

  it('holds in the dark when the time runs out until the player goes on', () => {
    const { flow, world, ui, audio, run, play } = harness();
    flow.start();
    play();
    world.levelTime = world.timeLimit;
    flow.update(FRAME);
    flow.update(FRAME);
    expect(flow.state).toBe('lifelost');
    flow.onUiAction('nextBall'); // not before the screen is up
    expect(flow.state).toBe('lifelost');
    expect(ui.lossScreens).toEqual([]);
    run(5);
    expect(ui.lossScreens).toEqual([
      { cause: 'time', lives: 2, canContinue: true, extraTime: 10, score: 0, levelPoints: 0 },
    ]);
    expect(audio.paused).toBe(true);
    expect(world.phase).toBe('respawn');
    // Fully dark, with the relight still to come.
    expect(world.respawnRemaining).toBeGreaterThan(LIFE_LOST.relight);
    flow.togglePause();
    flow.autoPause();
    expect(flow.state).toBe('lifelost');
    flow.onUiAction('nextBall');
    expect(flow.state).toBe('playing');
    expect(audio.paused).toBe(false);
    run(0.8);
    expect(world.phase).toBe('serve');
  });

  it('takes a life when the time runs out, and another to carry on with extra time', () => {
    const { flow, world, ui, run, play } = harness();
    flow.start();
    play();
    world.levelTime = world.timeLimit;
    run(3);
    expect(ui.losses).toBe(1);
    expect(ui.lossScreens).toEqual([
      { cause: 'time', lives: 2, canContinue: true, extraTime: 10, score: 0, levelPoints: 0 },
    ]);
    flow.onUiAction('nextBall');
    run(0.8);
    expect([world.phase, world.lives, world.secondsLeft]).toEqual(['serve', 1, 10]);
  });

  it('can restart only the level, from its power-up picker, when the time ran out', () => {
    const { flow, world, ui, run, play, clearLevel, skipRewards } = harness();
    flow.start();
    play();
    clearLevel();
    run(2);
    skipRewards();
    flow.confirmLoadout(PICKS);
    const { score } = world;
    world.brickBroken(500, 0, 5);
    world.levelTime = world.timeLimit;
    run(3);
    expect(ui.lossScreens).toMatchObject([{ score: score + 500, levelPoints: 500 }]); // only this level's, not the run's
    flow.onUiAction('restartLevel');
    expect(flow.state).toBe('loadout');
    expect([world.levelIndex, world.score, world.lives, world.levelTime]).toEqual([1, score, 2, 0]);
    flow.confirmLoadout(PICKS);
    run(1);
    expect(flow.state).toBe('playing');
  });

  it.each([3, 2])('shows a lost ball for a moment with %i lives, then plays on by itself', (lives) => {
    const { flow, world, ui, audio, run, play } = harness();
    flow.start();
    play();
    world.lives = lives;
    world.brickBroken(500, 0, 5);
    const { score, levelTime, timeLimit } = world;
    world.loseLife();
    run(2);
    expect(ui.lossScreens).toMatchObject([{ cause: 'ball', lives: lives - 1 }]);
    expect([flow.state, world.phase, audio.paused]).toEqual(['lifelost', 'respawn', false]);
    flow.onUiAction('nextBall'); // nothing to choose
    flow.onUiAction('restartLevel');
    expect([flow.state, world.lives]).toEqual(['lifelost', lives - 1]);
    run(3);
    expect(ui.screen).toBeNull();
    expect([flow.state, world.phase, world.lives, world.score]).toEqual(['playing', 'serve', lives - 1, score]);
    expect([world.levelTime, world.timeLimit]).toEqual([levelTime, timeLimit]);
  });

  it('skips the lost-ball screen on a press, without launching the next ball', () => {
    const { flow, world, ui, input, play, run } = harness();
    flow.start();
    play();
    world.loseLife();
    for (let i = 0; i < 300 && ui.lossScreens.length === 0; i++) flow.update(FRAME);
    expect(ui.lossScreens).toHaveLength(1);
    input.presses = 1;
    flow.update(FRAME);
    expect(flow.state).toBe('playing');
    run(1.5);
    expect(world.phase).toBe('serve');
  });

  it('leaves only a retry when the time takes all but the last life', () => {
    const { flow, world, ui, run, play } = harness();
    flow.start();
    play();
    world.lives = 2;
    world.levelTime = world.timeLimit;
    run(3);
    expect(ui.lossScreens).toEqual([
      { cause: 'time', lives: 1, canContinue: false, extraTime: 10, score: 0, levelPoints: 0 },
    ]);
    flow.onUiAction('nextBall');
    expect([flow.state, world.lives]).toEqual(['lifelost', 1]);
    flow.onUiAction('restartLevel');
    expect([flow.state, world.lives, world.levelTime]).toEqual(['loadout', 1, 0]);
  });

  it('goes straight to game over, with the reason, when the last life goes', () => {
    const { flow, world, ui, run, play } = harness();
    flow.start();
    play();
    world.lives = 1;
    world.levelTime = world.timeLimit;
    run(3);
    expect(ui.lossScreens).toEqual([]);
    expect(ui.results).toMatchObject([{ screen: 'gameover', cause: 'time' }]);
  });

  it('clears the level if a burning fuse takes the last brick after the ball is lost', () => {
    const { flow, world, ui, run, play, clearLevel } = harness();
    flow.start();
    play();
    world.loseLife();
    run(0.2);
    clearLevel();
    run(0.1);
    expect(flow.state).toBe('transition');
    run(2);
    expect(ui.screen).toBe('rewards');
    expect(ui.lossScreens).toEqual([]);
  });

  it('has the autopilot carry on by itself', () => {
    const { flow, world, run } = harness({ autopilot: true });
    flow.start();
    flow.onUiAction('play');
    world.loseLife();
    run(4);
    expect([flow.state, world.lives]).toEqual(['playing', 2]);
    world.lives = 2;
    world.levelTime = world.timeLimit;
    run(4); // down to the last life: it retries
    expect([flow.state, world.lives]).toEqual(['playing', 1]);
    expect(world.timeLeft).toBeGreaterThan(10);
  });

  it('auto-pauses only a level in play', () => {
    const { flow, play } = harness();
    flow.start();
    flow.autoPause();
    expect(flow.state).toBe('menu');
    flow.onUiAction('play');
    flow.autoPause();
    expect(flow.state).toBe('loadout');
    flow.confirmLoadout(PICKS);
    flow.autoPause();
    expect(flow.state).toBe('paused');
    play(); // Restart from the pause menu
    expect(flow.state).toBe('playing');
  });

  it('moves from a cleared level to the next one through the transition, changing state after the step (Q6)', () => {
    const { flow, world, ui, run, clearLevel, play, skipRewards } = harness();
    flow.start();
    play();
    let stateDuringStep: string | null = null;
    world.events.on('levelCleared', () => (stateDuringStep = flow.state));
    clearLevel();
    flow.update(FRAME);
    // The clear happened inside the frame's steps, under 'playing'; the change came after them.
    expect(stateDuringStep).toBe('playing');
    expect(flow.state).toBe('transition');
    expect(ui.banners).toContain('LEVEL CLEAR');
    run(2);
    expect(flow.state).toBe('rewards');
    expect(ui.screen).toBe('rewards');
    skipRewards();
    expect(flow.state).toBe('loadout');
    expect(world.levelIndex).toBe(1);
  });

  it.each(['Outer Space', 'Verdant Hollow'])(
    'continues past %s 10, records stages 10–15 and ends in victory',
    (name) => {
      const first = SHIPPED_CAMPAIGN.firstLevel(SHIPPED_CAMPAIGN.worlds.findIndex((entry) => entry.def.name === name));
      const { flow, world, store, run, clearLevel, skipRewards } = harness(
        { level: first + 10 },
        emptyRecords(),
        SHIPPED_CAMPAIGN,
      );
      flow.start();
      flow.onUiAction('play');
      for (let n = 10; n <= 15; n++) {
        expect(flow.state).toBe('loadout');
        flow.confirmLoadout(PICKS);
        expect(world.levelIndex).toBe(first + n - 1);
        expect(world.timeLimit).toBe(n === 10 ? 90 : 120);
        clearLevel();
        run(2);
        skipRewards();
        expect(store.records.times[levelKey(name, n)]).toBeGreaterThanOrEqual(0);
      }
      expect(flow.state).toBe('victory');
    },
  );

  it('ends a run that reaches its last level in victory, keeping a new best score', () => {
    // ?level=19: the second-last level of the main campaign (20 levels).
    const { flow, world, ui, store, run, clearLevel, skipRewards } = harness({ level: 19 });
    flow.start();
    flow.onUiAction('play');
    flow.confirmLoadout(PICKS);
    expect(world.levelIndex).toBe(18);
    clearLevel();
    run(2);
    skipRewards();
    flow.confirmLoadout(PICKS);
    expect(world.levelIndex).toBe(19);
    clearLevel();
    flow.update(FRAME);
    expect(ui.banners).toContain('VICTORY');
    run(2);
    expect(ui.rewards.at(-1)?.final).toBe(true);
    skipRewards();
    expect(flow.state).toBe('victory');
    expect(ui.results.map((r) => r.screen)).toEqual(['victory']);
    expect(ui.results[0].level).toBe(20);
    const name = CLASSIC.worldDefAt(19).name;
    expect(store.records.scores[name]).toBe(world.score);
    expect(world.score).toBeGreaterThan(0);
    // Its levels' clear times are kept too, by world and level number.
    expect(store.records.times[levelKey(name, 10)]).toBeGreaterThanOrEqual(0);
  });

  it("keeps each world's best apart: a run in one world never sets another's", () => {
    const { flow, world, ui, store, play } = harness({}, { scores: { [CLASSIC.worldDefAt(10).name]: 900 }, times: {} });
    flow.start();
    play();
    world.lives = 1;
    world.score = 500;
    const ball = world.balls.items.find((b) => b.active)!;
    world.phase = 'live';
    Object.assign(ball, { stuck: false, y: -40, py: -40, dy: -1 });
    flow.update(FRAME);
    expect(ui.results[0]).toMatchObject({ screen: 'gameover', score: 500, best: 500, newBest: true });
    expect(store.records.scores).toEqual({
      [CLASSIC.worldDefAt(0).name]: 500,
      [CLASSIC.worldDefAt(10).name]: 900,
    });
  });

  it('sets no records in autopilot runs', () => {
    const { flow, world, store, run, clearLevel } = harness({ autopilot: true });
    flow.start();
    flow.onUiAction('play');
    clearLevel();
    run(1);
    expect(world.score).toBeGreaterThan(0);
    expect(store.saves).toBe(0);
  });

  it("counts up where the level's points came from, a press skipping the count and the next continuing", () => {
    const { flow, world, ui, audio, input, run, clearLevel, play } = harness();
    flow.start();
    play();
    run(2);
    clearLevel();
    flow.update(FRAME);
    run(2);
    expect(flow.state).toBe('rewards');
    const summary = ui.rewards.at(-1)!;
    // Cleared by hand with no brick broken: every source is listed, only the clear's own bonuses scoring.
    expect(summary.rows.filter((r) => r.points > 0).map((r) => r.source)).toEqual(['clear', 'time', 'perfect']);
    expect(summary.rows).toHaveLength(6);
    expect(summary.total).toBe(world.score);
    expect(audio.cues[0]).toEqual({ kind: 'open' });
    expect(ui.rewardViews.at(-1)!.finished).toBe(false);
    input.presses = 1; // skip
    run(FRAME);
    expect(ui.rewardViews.at(-1)!.finished).toBe(true);
    expect(ui.rewardViews.at(-1)!.total).toBe(summary.total);
    expect(flow.state).toBe('rewards');
    input.presses = 1; // continue
    run(FRAME);
    expect(flow.state).toBe('loadout');
  });

  it('lets the autopilot move on from the rewards by itself', () => {
    const { flow, world, run, clearLevel } = harness({ autopilot: true });
    flow.start();
    flow.onUiAction('play');
    clearLevel();
    run(2);
    expect(flow.state).toBe('rewards');
    run(12);
    expect(flow.state).toBe('playing');
    expect(world.levelIndex).toBe(1);
  });

  it('ends in game over when the last life is lost, after the step (Q6)', () => {
    const { flow, world, ui, run, play } = harness();
    flow.start();
    play();
    world.lives = 1;
    world.score = 500;
    let stateDuringStep: string | null = null;
    world.events.on('gameOver', () => (stateDuringStep = flow.state));
    const ball = world.balls.items.find((b) => b.active)!;
    world.phase = 'live';
    Object.assign(ball, { stuck: false, y: -40, py: -40, dy: -1 });
    flow.update(FRAME);
    expect(stateDuringStep).toBe('playing');
    expect(flow.state).toBe('gameover');
    expect(ui.results[0]).toMatchObject({ screen: 'gameover', score: 500, newBest: true });
    run(1); // the end screen keeps the (finished) world running behind it
    expect(flow.state).toBe('gameover');
  });

  it('continues a recorded editor run through the next level', () => {
    const { flow, world, run, clearLevel, skipRewards } = harness({ editorPreview: { stage: 0, manualRun: true } });
    flow.start();
    flow.confirmLoadout(PICKS);
    clearLevel();
    run(2);
    skipRewards();
    expect(flow.state).toBe('loadout');
    expect(world.levelIndex).toBe(1);
  });

  it("plays only the editor's test level, starting straight away", () => {
    const { flow, world, run, clearLevel, skipRewards } = harness({ editorPreview: { stage: 2 } });
    flow.start();
    expect(flow.state).toBe('loadout');
    expect(world.levelIndex).toBe(2);
    flow.confirmLoadout(PICKS);
    clearLevel();
    run(2);
    skipRewards();
    expect(flow.state).toBe('victory');
  });
});

describe('GameFlow campaign', () => {
  /** A new campaign for Ada, its first `cleared` levels done, on the rewards screen of the last of them. */
  function campaignRun(cleared: number, games: readonly SavedGame[] = []) {
    const h = harness({}, emptyRecords(), CLASSIC, games);
    h.flow.start();
    h.flow.newCampaign('  Ada  ');
    for (let i = 0; i < cleared; i++) {
      if (i > 0) next(h);
      h.flow.confirmLoadout(PICKS);
      h.clearLevel();
      h.run(2);
    }
    return h;
  }
  /** On from the rewards, and from a finished world's victory screen. */
  function next(h: ReturnType<typeof harness>): void {
    h.skipRewards();
    if (h.flow.state === 'victory') h.flow.onUiAction('nextWorld');
  }

  it('needs a name, and starts on the first level of the first world', () => {
    const { flow, world } = harness();
    flow.start();
    flow.newCampaign('   ');
    expect(flow.state).toBe('menu');
    flow.newCampaign('Ada');
    expect([flow.state, world.levelIndex]).toEqual(['loadout', 0]);
  });

  it('has nothing to save until the first level is cleared, and still asks before quitting', () => {
    const h = campaignRun(0);
    expect(h.ui.saveState).toBe('none');
    h.flow.onUiAction('save');
    expect(h.store.games).toEqual([]);
    h.flow.togglePause();
    h.flow.onUiAction('menu');
    expect([h.flow.state, h.ui.quitAsked]).toEqual(['paused', 1]);
    h.flow.onUiAction('quit');
    expect(h.flow.state).toBe('menu');
  });

  it('saves on the rewards screen, and loads on the next level with everything the run had', () => {
    const h = campaignRun(1);
    expect([h.flow.state, h.ui.saveState]).toEqual(['rewards', 'unsaved']);
    h.world.lives = 2;
    h.world.combosCompleted = 4;
    h.world.powerUps.runDrops[PowerUpKind.Fire] = 2;
    h.flow.onUiAction('save');
    expect(h.ui.saveState).toBe('saved');
    expect(h.store.games).toMatchObject([{ player: 'Ada', stage: 1, lives: 2, score: h.world.score }]);

    // A later session, its saves read back from storage.
    const later = harness({}, emptyRecords(), CLASSIC, parseSaves(JSON.parse(JSON.stringify(h.store.games))));
    later.flow.start();
    expect(later.world.levelIndex).toBe(1); // the menu's demo plays where the save is
    later.flow.loadGame(later.ui.saves[0].id);
    const { world } = later;
    expect([later.flow.state, later.ui.saveState]).toEqual(['loadout', 'saved']);
    expect([world.levelIndex, world.lives, world.score, world.combosCompleted]).toEqual([1, 2, h.world.score, 4]);
    expect(world.powerUps.runDrops[PowerUpKind.Fire]).toBe(2);
  });

  it('saves a level in play from its start', () => {
    const h = campaignRun(1);
    next(h);
    h.flow.confirmLoadout(PICKS);
    const { score } = h.world;
    h.world.score += 500;
    h.world.lives = 1;
    h.flow.togglePause();
    h.flow.onUiAction('save');
    expect(h.store.games).toMatchObject([{ stage: 1, lives: 3, score }]);
  });

  it('asks before quitting with progress unsaved, and can save on the way out', () => {
    const h = campaignRun(1);
    next(h);
    h.flow.togglePause();
    h.flow.onUiAction('menu');
    expect([h.flow.state, h.ui.quitAsked]).toEqual(['paused', 1]);
    h.flow.onUiAction('saveAndQuit');
    expect([h.flow.state, h.store.games.length, h.ui.saveState]).toEqual(['menu', 1, 'off']);
  });

  it('stays, and says so, when the save cannot be stored', () => {
    const h = campaignRun(1);
    h.store.full = true;
    h.flow.onUiAction('saveAndQuit');
    expect([h.flow.state, h.ui.saveState, h.ui.quitAsked]).toEqual(['rewards', 'failed', 1]);
    expect(h.ui.saves).toEqual([]);
    h.store.full = false;
    h.flow.onUiAction('save');
    expect(h.ui.saveState).toBe('saved');
  });

  it('goes on to the next world with the score, full lives and every power-up again', () => {
    const h = campaignRun(10);
    h.world.lives = 1;
    h.world.powerUps.runDrops[PowerUpKind.Fire] = 2;
    const total = h.world.score;
    h.skipRewards();
    expect(h.flow.state).toBe('victory');
    const nextWorld = CLASSIC.worlds[1].def.name;
    expect(h.ui.results[0]).toMatchObject({ score: total, campaign: { total, nextWorld } });
    h.flow.onUiAction('save'); // between worlds too
    expect(h.store.games).toMatchObject([{ world: nextWorld, stage: 0, lives: 3, drops: {} }]);
    h.flow.onUiAction('nextWorld');
    expect([h.flow.state, h.world.levelIndex, h.world.score, h.world.lives]).toEqual(['loadout', 10, total, 3]);
    expect(h.world.powerUps.runDrops[PowerUpKind.Fire]).toBe(0);
  });

  it("scores each world's best on its own, and restarts a world as it was entered", () => {
    const h = campaignRun(10);
    next(h);
    const entered = h.world.score;
    h.flow.confirmLoadout(PICKS);
    h.world.score += 700;
    h.world.lives = 1;
    h.world.loseLife();
    h.run(1);
    expect(h.flow.state).toBe('gameover');
    expect(h.ui.results.at(-1)).toMatchObject({ score: 700, best: 700, campaign: { lastSave: null } });
    h.flow.onUiAction('restart');
    expect([h.world.levelIndex, h.world.score, h.world.lives]).toEqual([10, entered, 3]);
  });

  it('goes back to the last save once the game is over', () => {
    const h = campaignRun(2);
    h.flow.onUiAction('save');
    next(h);
    h.flow.confirmLoadout(PICKS);
    h.world.lives = 1;
    h.world.loseLife();
    h.run(1);
    expect(h.ui.results[0].campaign?.lastSave).toBe(h.store.games[0]);
    h.flow.onUiAction('loadLast');
    expect([h.flow.state, h.world.levelIndex, h.world.lives]).toEqual(['loadout', 2, 3]);
    h.flow.confirmLoadout(PICKS);
    h.world.lives = 1;
    h.world.loseLife();
    h.run(1);
    h.flow.onUiAction('menu'); // the game is over: nothing to ask about
    expect([h.flow.state, h.ui.quitAsked]).toEqual(['menu', 0]);
  });

  it('has nothing left to save once the last world is done', () => {
    const h = campaignRun(CLASSIC.levelCount);
    expect(h.ui.saveState).toBe('off');
    h.skipRewards();
    expect(h.ui.results.at(-1)?.campaign?.nextWorld).toBeNull();
    h.flow.onUiAction('nextWorld');
    expect(h.flow.state).toBe('victory');
  });

  it('keeps one save per player, replaced only once the new game is saved', () => {
    const { games } = (() => {
      const h = campaignRun(1);
      h.flow.onUiAction('save');
      return h.store;
    })();
    const h = campaignRun(1, games);
    expect(h.store.games).toBe(games);
    h.flow.onUiAction('save');
    expect(h.store.games).toHaveLength(1);
    expect(h.store.games[0].id).not.toBe(games[0].id);
    h.flow.deleteGame(h.store.games[0].id);
    expect(h.store.games).toEqual([]);
  });

  it("leaves the player's saves alone in the autopilot's runs", () => {
    const { games } = (() => {
      const h = campaignRun(1);
      h.flow.onUiAction('save');
      return h.store;
    })();
    const h = harness({ autopilot: true }, emptyRecords(), CLASSIC, games);
    h.flow.start();
    expect(h.ui.saves).toEqual([]);
    h.flow.onUiAction('play');
    h.clearLevel();
    h.run(2);
    expect(h.ui.saveState).toBe('off');
  });
});

describe('GameFlow steering', () => {
  /** A run in play with the pointer resting at `x`, the paddle parked under it. */
  function steering(x: number) {
    const h = harness();
    h.flow.start();
    h.play();
    h.input.pointerActive = true;
    h.input.pointerX = x;
    h.run(1);
    return h;
  }

  it('follows the pointer', () => {
    const { world, input, run } = steering(0);
    input.pointerX = 6;
    run(1);
    expect(world.paddle.x).toBeCloseTo(6, 3);
  });

  it("holds the paddle through Refrakt's freeze, then lets the cursor take over gradually (Q8)", () => {
    const { world, input, ui, run } = steering(0);
    world.events.emit('refraktStarted', { x: 0, y: 5 });
    expect(ui.popups).toContain('REFRAKT');
    // The cursor moves while play is frozen...
    input.pointerX = 8;
    run(REFRAKT.freeze + 1);
    // ...and the paddle doesn't lurch after it once play resumes.
    expect(Math.abs(world.paddle.x)).toBeLessThan(0.05);
    // Moving the pointer wears the difference off: 2 units of movement take 1 unit of it away.
    input.pointerX = 10;
    run(1);
    expect(world.paddle.x).toBeCloseTo(10 - (8 - 2 * 0.5), 3);
  });

  it("keeps a snake's shove, rather than snapping back to the resting cursor (Q4)", () => {
    const { world, run } = steering(0);
    world.paddle.shove = -3;
    run(1.5);
    expect(world.paddle.shove).toBe(0);
    expect(world.paddle.x).toBeCloseTo(-3, 2);
  });
});
