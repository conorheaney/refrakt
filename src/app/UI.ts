import { COMBO, lossTime, PLAYER, TIME_LIMIT } from '../gameplay/config';
import { COMBO_LOSS, COMBO_PAYOUT, LIFE_LOST } from '../gameplay/moments';
import { iconSvg } from '../gameplay/powerups/icons';
import { POWERUPS } from '../gameplay/powerups/powerUps';
import { POWERUP_KIND_COUNT, PowerUpKind, type LossCause } from '../gameplay/types';
import type { World } from '../gameplay/World';
import type { Campaign } from '../content/campaign';
import { reducedMotion } from '../engine/reducedMotion';
import { clock } from './clock';
import { fmt, hexColor } from './format';
import { ComboCallouts } from './hud/ComboCallouts';
import { AnimationReplayer } from './replay';
import type { RewardSummary, RewardView } from './rewards';
import { LoadoutPicker } from './screens/LoadoutPicker';
import { RewardsScreen } from './screens/RewardsScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { CampaignScreens } from './screens/CampaignScreens';
import { focusFirst, menuKey } from './screens/menuKeys';
import type { ProgressUi, SaveState } from './CampaignProgress';
import type { SavedGame } from './saves';
import type { Settings } from './Storage';
import { collectRefs, placeAt, type Ref } from './uiRefs';
import { TEMPLATE } from './uiTemplate';

export type ScreenId =
  | 'menu'
  | 'newgame'
  | 'load'
  | 'confirm'
  | 'howto'
  | 'settings'
  | 'pause'
  | 'lifelost'
  | 'gameover'
  | 'victory'
  | 'loadout'
  | 'rewards';
export type UiAction =
  /** A run outside the campaign (see UI's `quick`). */
  | 'play'
  | 'resume'
  /** The world again from its start. */
  | 'restart'
  /** To the menu, asking first if a game is still going; `quit` doesn't ask. */
  | 'menu'
  | 'quit'
  | 'save'
  | 'saveAndQuit'
  | 'loadLast'
  | 'nextWorld'
  | 'pause'
  | 'continue'
  | 'restartLevel'
  | 'nextBall';

export interface UiCallbacks {
  onAction(action: UiAction): void;
  onSettingsChanged(settings: Settings): void;
  onClick(): void;
  /** The player confirmed a power-up loadout (as many distinct kinds as the level lets them pick, or all those left if fewer) for the next level. */
  onLoadoutConfirm(kinds: readonly PowerUpKind[]): void;
  /** A new campaign, for a player by this name. */
  onNewGame(name: string): void;
  onLoadGame(id: string): void;
  onDeleteGame(id: string): void;
  /** A combo's bonus took off for the score, or landed on it (its sounds). */
  onScoreFlight(moment: 'launch' | 'land'): void;
}

/** Popups: plain, Refrakt's title (`grand`), or the gold points a brick adds to a combo's payout (`combo`). */
export type PopupStyle = 'normal' | 'grand' | 'combo';

export interface ResultSummary {
  /** Scored in this world. */
  score: number;
  best: number;
  newBest: boolean;
  level: number;
  /** Combos completed this game. */
  combos: number;
  /** What took the last life, or null for a win. */
  cause: LossCause | null;
  /** In a campaign, where it stands and the ways on; null in a run outside it. */
  campaign: {
    /** The whole campaign's score. */
    total: number;
    /** The world that follows, or null after the last. */
    nextWorld: string | null;
    lastSave: SavedGame | null;
  } | null;
}

/** A lost life with more to spare, as its screen shows it. All but the first two are for the time running out. */
export interface LossSummary {
  cause: LossCause;
  /** Lives left. */
  lives: number;
  /** There is another life to spend on carrying on; if not, the level can only be restarted. */
  canContinue: boolean;
  /** Seconds that carrying on adds. */
  extraTime: number;
  /** The run's score. */
  score: number;
  /** Points scored on this level, which restarting it loses. */
  levelPoints: number;
}

const LOSS_REASON: Readonly<Record<LossCause, string>> = { ball: 'Ball lost', time: 'Out of time' };

const SAVE_LABEL: Readonly<Record<SaveState, string>> = {
  off: 'Save game',
  none: 'Save game',
  unsaved: 'Save game',
  saved: 'Game saved',
  failed: 'Save failed: try again',
};

const QUIT_WARNING: Readonly<Record<SaveState, string>> = {
  off: 'Are you sure? This run will be lost.',
  none: 'Are you sure? This run has not been saved and will be lost.',
  unsaved: 'Are you sure? If you quit without saving, you lose the levels cleared since your last save.',
  saved: 'Are you sure? Your game is saved, but a level in play will start again.',
  failed:
    'Your game could not be stored on this device. If you quit now, you lose the levels cleared since your last save.',
};

/** Screens that start the keyboard on their first control. (Not those that open over play, where a press may be meant for the ball.) */
const FOCUSED: ReadonlySet<ScreenId | null> = new Set<ScreenId>([
  'menu',
  'newgame',
  'load',
  'confirm',
  'howto',
  'settings',
  'pause',
]);

/** Enough for a blast's worth of combo points without cutting a power-up's name short. */
const POPUP_COUNT = 24;

/**
 * The DOM overlay: the HUD's readouts, the banner and floating popups, and which screen shows. The combo's moments on
 * the HUD (hud/ComboCallouts) and the rewards, loadout and settings screens (screens/) are parts of their own that it
 * hands their share to. Only touches the DOM when a value changes.
 */
export class UI implements ProgressUi {
  private readonly ref: Ref;
  private readonly screens = new Map<ScreenId, HTMLElement>();
  private readonly popups: HTMLElement[] = [];
  private popupCursor = 0;
  private current: ScreenId | null = null;
  /** The screens under a menu opened over another, for Back. */
  private readonly under: ScreenId[] = [];
  private saveState: SaveState = 'off';
  private bannerTimer = 0;
  /** Restarts the HUD's CSS animations without laying out the page. */
  private readonly replayer = new AnimationReplayer();
  private readonly combo: ComboCallouts;
  private readonly rewards: RewardsScreen;
  private readonly loadout: LoadoutPicker;
  private readonly settingsScreen: SettingsScreen;
  private readonly campaignScreens: CampaignScreens;

  // Last rendered HUD values, to avoid redundant DOM writes.
  private shown = { score: -1, best: -1, lives: -1, slots: -1, seconds: -1, comboLit: -1, combosPaid: -1 };
  /** The next life to go was lost in play, not spent on carrying on: its pip flickers until the loss's screen is up. */
  private pipDying = false;
  /** The score as the HUD shows it, rolling up to the real one (never down: a new game snaps it back). */
  private rolled = 0;

  constructor(
    private readonly root: HTMLElement,
    settings: Settings,
    private readonly campaign: Campaign,
    private readonly callbacks: UiCallbacks,
    /** Runs on their own (the autopilot, the editor's test play): New game starts one at once, with no name or saves. */
    private readonly quick = false,
  ) {
    // Ahead of the callouts' warm-up layer, if it is still running (prewarmCallouts, started before the worlds loaded).
    root.insertAdjacentHTML('afterbegin', TEMPLATE);
    // The stylesheet's share of the moments' timing.
    root.style.setProperty('--life-drain', `${LIFE_LOST.slotDrain}s`);
    root.style.setProperty('--combo-break', `${COMBO_LOSS.slotsDrain}s`);
    root.style.setProperty('--score-hit', `${COMBO_PAYOUT.scoreHit}s`);
    this.ref = collectRefs(root);
    root
      .querySelectorAll<HTMLElement>('[data-screen]')
      .forEach((el) => this.screens.set(el.dataset.screen as ScreenId, el));

    const popupLayer = this.ref('popups');
    for (let i = 0; i < POPUP_COUNT; i++) {
      const el = document.createElement('span');
      popupLayer.appendChild(el);
      this.popups.push(el);
    }

    this.ref('powerLegend').innerHTML = Array.from({ length: POWERUP_KIND_COUNT }, (_, k) => {
      const info = POWERUPS[k as PowerUpKind];
      const detail = info.pierceHp ? `${info.pierceHp} HP` : info.duration > 0 ? `${info.duration}s` : 'instant';
      return `<li><span class="mini">${iconSvg(k as PowerUpKind)}</span>${info.name}<em>${info.pickable === false ? 'on some levels &middot; ' : ''}${detail}</em></li>`;
    }).join('');

    this.combo = new ComboCallouts(this.ref, root, this.replayer, this.popups, (moment) =>
      callbacks.onScoreFlight(moment),
    );
    this.rewards = new RewardsScreen(this.ref);
    this.loadout = new LoadoutPicker(this.ref, () => this.current === 'loadout', {
      onClick: () => callbacks.onClick(),
      onConfirm: (kinds) => callbacks.onLoadoutConfirm(kinds),
    });
    this.settingsScreen = new SettingsScreen(this.ref, settings, (changed) => callbacks.onSettingsChanged(changed));
    this.campaignScreens = new CampaignScreens(this.ref, campaign);
    if (quick) this.ref('pauseRestart').textContent = 'Restart';
    this.bindButtons();
    window.addEventListener('keydown', this.onKey);
  }

  // -------------------------------------------------------------- screens

  get screen(): ScreenId | null {
    return this.current;
  }

  showScreen(id: ScreenId | null): void {
    this.under.length = 0;
    this.show(id);
  }

  /** Opens a menu over the screen showing, for Back to return to. */
  private open(id: ScreenId): void {
    if (this.current && this.current !== id) this.under.push(this.current);
    this.show(id);
  }

  /** Back to the screen under this menu; false if there is none. */
  back(): boolean {
    const id = this.under.pop();
    if (id) this.show(id);
    return id !== undefined;
  }

  private show(id: ScreenId | null): void {
    if (this.current === 'rewards' && id !== 'rewards') this.rewards.hide();
    this.current = id;
    // A lost life's pip flickers in the HUD while the loss plays out; its screen takes over from there.
    this.ref('lives').querySelector('.dying')?.classList.remove('dying');
    this.screens.forEach((el, key) => el.classList.toggle('visible', key === id));
    if (id && FOCUSED.has(id)) focusFirst(this.screens.get(id)!);
  }

  /** Opens the power-up picker below the loaded level, pre-selecting `preselect` (an empty list on the first level). `picks`: how many to make; `left`: how many more of a kind can drop this run. */
  openLoadout(preselect: readonly PowerUpKind[], picks: number, left: (kind: PowerUpKind) => number): void {
    this.loadout.prepare(preselect, picks, left);
    this.showScreen('loadout');
    this.loadout.focusFirst();
  }

  /** A life was lost: why, the lives left (the lost one falling out of the row) and, if the time ran out, the ways on. */
  showLifeLost({ cause, lives, canContinue, extraTime, score, levelPoints }: LossSummary): void {
    const next = this.ref<HTMLButtonElement>('nextBall');
    this.ref('lossReason').textContent = LOSS_REASON[cause];
    this.ref('lossScreen').classList.toggle('time-up', cause === 'time');
    const row = this.ref('livesLeft');
    row.setAttribute('aria-label', `Lives left: ${lives}`);
    row.innerHTML = Array.from(
      { length: PLAYER.maxLives },
      (_, i) => `<i class="${i < lives ? 'full' : i === lives ? 'dead' : ''}"></i>`,
    ).join('');
    next.disabled = !canContinue;
    next.textContent = canContinue ? `Add ${extraTime} seconds` : 'Not enough lives';
    next.setAttribute('aria-label', canContinue ? `Add ${extraTime} seconds for 1 life` : 'Not enough lives');
    this.ref('lossScore').textContent = fmt.format(score);
    this.ref('lossScore').setAttribute('aria-label', `Score: ${fmt.format(score)}`);
    const retry = this.ref('lossRetry');
    retry.setAttribute(
      'aria-label',
      levelPoints ? `Restart level and lose ${fmt.format(levelPoints)} points` : 'Restart level',
    );
    this.showScreen('lifelost');
  }

  /** Opens the rewards screen on a cleared level's summary, every row hidden until the count reaches it. */
  showRewards(summary: RewardSummary): void {
    this.rewards.open(summary);
    this.showScreen('rewards');
  }

  /** Draws how far the rewards count has got. */
  renderRewards(view: RewardView): void {
    this.rewards.render(view);
  }

  setSaves(saves: readonly SavedGame[]): void {
    this.campaignScreens.setSaves(saves);
  }

  setSaveState(state: SaveState): void {
    this.saveState = state;
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-action="save"]')) {
      button.hidden = state === 'off';
      button.disabled = state === 'none' || state === 'saved';
      button.textContent = SAVE_LABEL[state];
      button.classList.toggle('saved', state === 'saved');
    }
    this.ref('pauseSaveNote').textContent =
      state === 'none'
        ? 'Clear a level to save your game'
        : state === 'unsaved'
          ? 'Saves are made between levels: a level in play starts again'
          : '';
  }

  askQuit(): void {
    const state = this.saveState;
    const quit = () => this.callbacks.onAction('quit');
    const save = () => this.callbacks.onAction('saveAndQuit');
    this.campaignScreens.ask(
      state === 'failed' ? 'Save failed' : 'Quit game?',
      QUIT_WARNING[state],
      state === 'unsaved' || state === 'failed'
        ? [
            { label: state === 'failed' ? 'Try again' : 'Save and quit', choose: save },
            { label: 'Quit without saving', choose: quit },
          ]
        : [{ label: 'Quit to menu', choose: quit }],
    );
    this.openWarning();
  }

  private askRestart(): void {
    this.campaignScreens.ask(
      'Restart world?',
      'You go back to level 1 of this world and lose anything you have not saved. Saved games are kept.',
      [{ label: 'Restart world', choose: () => this.callbacks.onAction('restart') }],
    );
    this.openWarning();
  }

  private askDelete(id: string): void {
    const save = this.campaignScreens.find(id);
    if (!save) return;
    this.campaignScreens.ask(
      'Delete save?',
      `${save.player}, ${this.campaignScreens.placeOf(save)}. This can't be undone.`,
      [
        {
          label: 'Delete',
          choose: () => {
            this.callbacks.onDeleteGame(id);
            this.back();
          },
        },
      ],
    );
    this.openWarning();
  }

  /** A question whose answer loses something: the keyboard starts on Cancel. */
  private openWarning(): void {
    this.open('confirm');
    this.ref('confirmCancel').focus({ preventScroll: true });
  }

  setResult(screen: 'gameover' | 'victory', r: ResultSummary): void {
    const el = this.ref(screen === 'gameover' ? 'resultOver' : 'resultWin');
    el.innerHTML = `
      ${r.cause ? `<div class="sub">${LOSS_REASON[r.cause]}</div>` : ''}
      <div class="big">${fmt.format(r.score)}</div>
      ${r.newBest ? '<div class="newbest">New best score</div>' : `<div class="sub">Best ${fmt.format(r.best)}</div>`}
      <div class="sub" data-result-stage></div>
      ${r.campaign && r.campaign.total !== r.score ? `<div class="sub">Campaign score ${fmt.format(r.campaign.total)}</div>` : ''}`;
    el.querySelector('[data-result-stage]')!.textContent =
      `Reached ${this.campaign.stageLabel(r.level - 1)} · Combos ${r.combos}`;
    const { campaign } = r;
    if (screen === 'gameover') {
      const save = campaign?.lastSave;
      this.ref('overLoad').hidden = !save;
      if (save) this.ref('overLoadInfo').textContent = this.campaignScreens.placeOf(save);
      this.ref('overRestart').textContent = campaign ? 'Restart world' : 'Try again';
    } else {
      this.ref('winTagline').textContent = campaign && !campaign.nextWorld ? 'Campaign complete.' : 'World complete.';
      this.ref('winNext').hidden = !campaign?.nextWorld;
      this.ref('winNextName').textContent = campaign?.nextWorld ?? '';
      this.ref('winRestart').hidden = campaign !== null;
    }
  }

  showFatal(message: string): void {
    const el = this.ref('fatal');
    el.textContent = '';
    const h = document.createElement('h2');
    h.textContent = 'Refrakt hit a problem';
    const p = document.createElement('p');
    p.textContent = message;
    el.append(h, p);
    el.classList.add('visible');
  }

  /** Adds a debug tool's switch to the settings screen (see SettingsScreen). */
  addDebugSetting(label: string, checked: boolean, onChange: (on: boolean) => void): void {
    this.settingsScreen.addDebugSetting(label, checked, onChange);
  }

  private bindButtons(): void {
    this.root.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement).closest<HTMLElement>('button');
      // Anywhere on the rewards screen skips its count, then continues (as its button does).
      if (!target && this.current === 'rewards') {
        this.callbacks.onClick();
        this.callbacks.onAction('continue');
        return;
      }
      if (!target || this.loadout.click(target, e.detail)) return;
      this.callbacks.onClick();
      target.blur();
      const { nav, action, load, answer } = target.dataset;
      if (nav) this.navigate(nav);
      else if (action) this.callbacks.onAction(action as UiAction);
      else if (load) this.callbacks.onLoadGame(load);
      else if (target.dataset.delete) this.askDelete(target.dataset.delete);
      else if (answer) this.campaignScreens.answer(Number(answer));
    });
  }

  private navigate(nav: string): void {
    switch (nav) {
      case 'back':
        this.back();
        break;
      case 'continue': {
        const { latest } = this.campaignScreens;
        if (latest) this.callbacks.onLoadGame(latest.id);
        break;
      }
      case 'newgame':
        if (this.quick) {
          this.callbacks.onAction('play');
          break;
        }
        this.campaignScreens.openNewGame();
        this.open('newgame');
        break;
      case 'start':
        this.callbacks.onNewGame(this.campaignScreens.name);
        break;
      case 'restart':
        if (this.quick) this.callbacks.onAction('restart');
        else this.askRestart();
        break;
      case 'howto':
      case 'settings':
      case 'load':
        this.open(nav);
        break;
    }
  }

  /** The menus' keys, ahead of the game's own (Input): arrows move, Escape in a field goes back, F2 opens the world editor. */
  private readonly onKey = (e: KeyboardEvent): void => {
    const { current } = this;
    if (!current || current === 'loadout') return;
    const field = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
    let handled = false;
    if (e.code === 'F2' && current === 'menu' && !this.quick) {
      location.href = './editor/index.html';
      handled = true;
    } else if (e.code === 'Escape' && field) handled = this.back();
    // Held down, Enter would press its way through one menu after another.
    else if (e.code === 'Enter' && e.repeat) handled = true;
    else handled = menuKey(e, this.screens.get(current)!);
    if (!handled) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  // -------------------------------------------------------------- the HUD

  /** The in-game HUD, for debug overlays (app/debug/) to add themselves to: shown and hidden with it. */
  get hud(): HTMLElement {
    return this.ref('hud');
  }

  resetRun(): void {
    this.combo.clear();
    this.rolled = 0;
    this.shown.comboLit = -1; // its slots start over without playing the last count's ending
    this.shown.score = -1; // no bump for the new run's first points: they are not landing on the last run's
  }

  setHudVisible(visible: boolean): void {
    this.ref('hud').classList.toggle('visible', visible);
    if (!visible) this.combo.clear();
  }

  setLevel(index: number): void {
    // Every world shares the HUD: the world's name, and the level's number within it.
    const name = this.campaign.worldDefAt(index).name;
    const world = this.ref('worldName');
    world.textContent = name;
    world.title = name;
    this.ref('levelNum').textContent = String(this.campaign.stageOf(index) + 1);
  }

  banner(title: string, subtitle = '', seconds = 1.8, centred = false): void {
    this.ref('bannerTitle').textContent = title;
    this.ref('bannerSub').textContent = subtitle;
    const el = this.ref('banner');
    el.classList.toggle('centred', centred);
    this.replayer.replay(el);
    this.bannerTimer = seconds;
  }

  private hideBanner(): void {
    this.ref('banner').classList.remove('show');
    this.bannerTimer = 0;
  }

  /** Floating text at a projected playfield position (NDC); `grand`: Refrakt's title, large and in sweeping spectrum colours. */
  popup(text: string, ndcX: number, ndcY: number, color: number, style: PopupStyle = 'normal'): void {
    const el = this.popups[this.popupCursor];
    this.popupCursor = (this.popupCursor + 1) % this.popups.length;
    el.textContent = text;
    el.classList.toggle('grand', style === 'grand');
    el.classList.toggle('combo', style === 'combo');
    placeAt(el, ndcX, ndcY);
    el.style.color = hexColor(color);
    this.replayer.replay(el);
  }

  /** The combo started: its callout slams in at (ndcX, ndcY). */
  comboStarted(multiplier: number, ndcX: number, ndcY: number): void {
    // An opening blast can trigger the combo before the level title has cleared.
    this.hideBanner();
    this.combo.started(multiplier, ndcX, ndcY);
  }

  /** The combo paid `bonus`: it counts up in its callout, then flies to the score. */
  comboCompleted(bonus: number, ndcX: number, ndcY: number): void {
    this.combo.completed(bonus, ndcX, ndcY);
  }

  /** The combo's last seconds, counted down in the middle of the screen. */
  comboCountdown(left: number): void {
    this.combo.countdown(left);
  }

  /** A return kept the combo's count: its slots re-light. */
  comboHeld(): void {
    this.combo.relight();
  }

  /** A life was lost: the whole payout a lost combo missed shows in place of its countdown. */
  lifeLost(missedPoints: number): void {
    this.combo.lifeLost(missedPoints);
    this.pipDying = true;
    this.hideBanner();
    this.ref('score').classList.remove('bump');
  }

  update(dt: number, world: World, best: number): void {
    this.replayer.flush();
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.hideBanner();
    }

    this.combo.update(dt);

    const s = this.shown;
    // The score to show: a combo's bonus joins it as it lands.
    const points = world.score - this.combo.held;
    if (points !== s.score) {
      if (points > s.score && s.score >= 0 && !this.combo.kicking && world.phase !== 'respawn') {
        // Points just landed: a brief lift and brighten of the score as it rolls up.
        this.replayer.replay(this.ref('score'), 'bump');
      }
      s.score = points;
    }
    // Roll the shown score up to the real one (about a quarter of a second for a typical gain).
    const target = points;
    const rolled =
      target < this.rolled
        ? target
        : Math.min(target, this.rolled + Math.max(1, (target - this.rolled) * Math.min(1, dt * 14)));
    if (Math.round(rolled) !== Math.round(this.rolled) || this.ref('score').textContent === '') {
      this.ref('score').textContent = fmt.format(Math.round(rolled));
    }
    this.rolled = rolled;
    if (best !== s.best) {
      s.best = best;
      this.ref('pauseBest').textContent = fmt.format(best);
    }
    // Always every slot a player could fill, the empty ones outlined, so the most lives is plain to see.
    const slots = Math.max(PLAYER.maxLives, world.lives);
    if (world.lives !== s.lives || slots !== s.slots) {
      // The slot that just changed plays its moment: a life gained fills in, a life lost flickers until
      // its screen is up or, the last one, drains with a flash as the HUD goes. A life spent on carrying on flickers briefly.
      const loss = world.lives === 0 ? ' drained' : this.pipDying ? ' dying' : ' spent';
      this.pipDying = false;
      const before = s.lives;
      s.lives = world.lives;
      s.slots = slots;
      let html = '';
      for (let i = 0; i < slots; i++) {
        const full = i < world.lives;
        const moment = before < 0 ? '' : full && i >= before ? ' gained' : !full && i < before ? loss : '';
        html += `<i class="${full ? 'full' : 'lost'}${moment}"></i>`;
      }
      this.ref('lives').innerHTML = html;
    }
    const seconds = world.secondsLeft;
    if (seconds !== s.seconds) {
      s.seconds = seconds;
      this.ref('levelTime').textContent = clock(seconds);
      this.ref('timeReadout').classList.toggle('low', seconds <= TIME_LIMIT.warning);
    }
    // The combo's slots: one lights with each brick towards starting it, all lit while it runs (its label glowing
    // too). They clear when it ends, flashing gold as it pays or red as the count is lost, and count up again.
    const lit = world.comboActive ? COMBO.start : Math.min(world.combo, COMBO.start);
    if (lit !== s.comboLit) {
      const before = s.comboLit;
      const paid = world.combosCompleted !== s.combosPaid && s.combosPaid >= 0;
      const broken = before === COMBO.start && lit === 0 && !paid && world.phase === 'respawn';
      let html = '';
      for (let i = 0; i < COMBO.start; i++) {
        if (broken) {
          // Let the gold go out from right to left with the falling glass notes.
          const delay = reducedMotion() ? 0 : (COMBO.start - 1 - i) * lossTime(0.055);
          html += `<i class="broken" style="animation-delay:${delay}s"></i>`;
          continue;
        }
        const full = i < lit;
        const moment =
          before < 0
            ? ''
            : full && i >= before
              ? ' gained'
              : !full && i < before
                ? paid
                  ? ' cashed'
                  : ' drained'
                : '';
        html += `<i class="${full ? 'full' : ''}${moment}"></i>`;
      }
      this.ref('comboPips').innerHTML = html;
      this.ref('combo').classList.toggle('live', world.comboActive);
      s.comboLit = lit;
    }
    s.combosPaid = world.combosCompleted;
  }
}
