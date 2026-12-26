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
import type { Settings } from './Storage';
import { collectRefs, placeAt, type Ref } from './uiRefs';
import { TEMPLATE } from './uiTemplate';

export type ScreenId =
  'menu' | 'howto' | 'settings' | 'pause' | 'lifelost' | 'gameover' | 'victory' | 'loadout' | 'rewards';
export type UiAction = 'play' | 'resume' | 'restart' | 'menu' | 'pause' | 'continue' | 'restartLevel' | 'nextBall';

export interface UiCallbacks {
  onAction(action: UiAction): void;
  onSettingsChanged(settings: Settings): void;
  onClick(): void;
  /** The player confirmed a power-up loadout (exactly LOADOUT_SIZE distinct kinds) for the next level. */
  onLoadoutConfirm(kinds: readonly PowerUpKind[]): void;
  /** The menu's world picker chose where a new run starts (an index into Campaign.worlds). */
  onWorldSelected(index: number): void;
  /** A combo's bonus took off for the score, or landed on it (its sounds). */
  onScoreFlight(moment: 'launch' | 'land'): void;
}

/** Popups: plain, Refrakt's title (`grand`), or the gold points a brick adds to a combo's payout (`combo`). */
export type PopupStyle = 'normal' | 'grand' | 'combo';

export interface ResultSummary {
  score: number;
  best: number;
  newBest: boolean;
  level: number;
  /** Combos completed this game. */
  combos: number;
  /** What took the last life, or null for a win. */
  cause: LossCause | null;
}

/** A lost life with more to spare, as its screen shows it. All but the first two are for the time running out. */
export interface LossSummary {
  cause: LossCause;
  /** Lives left. */
  lives: number;
  /** There is another life to spend on carrying on; if not, the level can only be retried. */
  canContinue: boolean;
  /** Seconds that carrying on adds. */
  extraTime: number;
  /** Points scored on this level, which retrying it loses. */
  levelPoints: number;
}

const LOSS_REASON: Readonly<Record<LossCause, string>> = { ball: 'Ball lost', time: "Time's up" };

/** Enough for a blast's worth of combo points without cutting a power-up's name short. */
const POPUP_COUNT = 24;

/**
 * The DOM overlay: the HUD's readouts, the banner and floating popups, and which screen shows. The combo's moments on
 * the HUD (hud/ComboCallouts) and the rewards, loadout and settings screens (screens/) are parts of their own that it
 * hands their share to. Only touches the DOM when a value changes.
 */
export class UI {
  private readonly ref: Ref;
  private readonly screens = new Map<ScreenId, HTMLElement>();
  private readonly popups: HTMLElement[] = [];
  private popupCursor = 0;
  private current: ScreenId | null = null;
  private navReturn: ScreenId = 'menu';
  private bannerTimer = 0;
  /** Restarts the HUD's CSS animations without laying out the page. */
  private readonly replayer = new AnimationReplayer();
  private readonly combo: ComboCallouts;
  private readonly rewards: RewardsScreen;
  private readonly loadout: LoadoutPicker;
  private readonly settingsScreen: SettingsScreen;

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
      const detail = info.duration > 0 ? `${info.duration}s` : k === PowerUpKind.Shield ? 'charges' : 'instant';
      return `<li><span class="mini">${iconSvg(k as PowerUpKind)}</span>${info.name}<em>${detail}</em></li>`;
    }).join('');

    // Project and saved worlds are selectable in development and production.
    const worldPick = this.ref('worldPick');
    campaign.worlds.forEach(({ def: world }, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn world';
      button.dataset.worldIndex = String(i);
      button.textContent = world.name;
      button.setAttribute('aria-pressed', String(i === 0));
      worldPick.appendChild(button);
    });

    this.combo = new ComboCallouts(this.ref, root, this.replayer, this.popups, (moment) =>
      callbacks.onScoreFlight(moment),
    );
    this.rewards = new RewardsScreen(this.ref);
    this.loadout = new LoadoutPicker(this.ref, campaign, () => this.current === 'loadout', {
      onClick: () => callbacks.onClick(),
      onConfirm: (kinds) => callbacks.onLoadoutConfirm(kinds),
      onLeave: () => callbacks.onAction('menu'),
    });
    this.settingsScreen = new SettingsScreen(this.ref, settings, (changed) => callbacks.onSettingsChanged(changed));
    this.bindButtons();
  }

  // -------------------------------------------------------------- screens

  get screen(): ScreenId | null {
    return this.current;
  }

  showScreen(id: ScreenId | null): void {
    if (this.current === 'rewards' && id !== 'rewards') this.rewards.hide();
    this.current = id;
    // A lost life's pip flickers in the HUD while the loss plays out; its screen takes over from there.
    this.ref('lives').querySelector('.dying')?.classList.remove('dying');
    this.screens.forEach((el, key) => el.classList.toggle('visible', key === id));
  }

  /** Opens the power-up picker for a level, pre-selecting `preselect` (an empty list on the first level). */
  openLoadout(levelIndex: number, preselect: readonly PowerUpKind[]): void {
    this.loadout.prepare(levelIndex, preselect);
    this.showScreen('loadout');
    this.loadout.focusFirst();
  }

  /** A life was lost: why, the lives left (the lost one falling out of the row) and, if the time ran out, the ways on. */
  showLifeLost({ cause, lives, canContinue, extraTime, levelPoints }: LossSummary): void {
    const next = this.ref<HTMLButtonElement>('nextBall');
    this.ref('lossReason').textContent = LOSS_REASON[cause];
    this.ref('lossChoices').hidden = cause === 'ball';
    const row = this.ref('livesLeft');
    row.setAttribute('aria-label', `Lives left: ${lives}`);
    row.innerHTML = Array.from(
      { length: PLAYER.maxLives },
      (_, i) => `<i class="${i < lives ? 'full' : i === lives ? 'dead' : ''}"></i>`,
    ).join('');
    next.disabled = !canContinue;
    next.classList.toggle('primary', canContinue);
    next.setAttribute('aria-label', `Continue with ${extraTime} more seconds for 1 life`);
    this.ref('extraTime').textContent = `+${extraTime} seconds`;
    const retry = this.ref('lossRetry');
    const points = fmt.format(levelPoints);
    retry.classList.toggle('primary', !canContinue);
    retry.setAttribute('aria-label', levelPoints ? `Retry the level and lose ${points} points` : 'Retry the level');
    this.ref('retryCost').textContent = `−${points} points`;
    this.ref('retryCost').hidden = !levelPoints;
    this.showScreen('lifelost');
    // Space or Enter retries when that is the only way on. With a choice, neither is one stray key away.
    if (cause === 'time' && !canContinue) retry.focus({ preventScroll: true });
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

  setMenuBest(best: number): void {
    this.ref('menuBest').textContent = fmt.format(best);
  }

  setResult(screen: 'gameover' | 'victory', r: ResultSummary): void {
    const el = this.ref(screen === 'gameover' ? 'resultOver' : 'resultWin');
    el.innerHTML = `
      ${r.cause ? `<div class="sub">${LOSS_REASON[r.cause]}</div>` : ''}
      <div class="big">${fmt.format(r.score)}</div>
      ${r.newBest ? '<div class="newbest">New best score</div>' : `<div class="sub">Best ${fmt.format(r.best)}</div>`}
      <div class="sub" data-result-stage></div>`;
    el.querySelector('[data-result-stage]')!.textContent =
      `Reached ${this.campaign.stageLabel(r.level - 1)} · Combos ${r.combos}`;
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
      if (target.dataset.worldIndex !== undefined) {
        const index = Number(target.dataset.worldIndex);
        this.ref('worldPick')
          .querySelectorAll<HTMLElement>('button')
          .forEach((b) => b.setAttribute('aria-pressed', String(b === target)));
        this.callbacks.onWorldSelected(index);
        return;
      }
      const nav = target.dataset.nav;
      if (nav === 'back') {
        this.showScreen(this.navReturn);
      } else if (nav === 'howto' || nav === 'settings') {
        if (this.current && this.current !== 'howto' && this.current !== 'settings') this.navReturn = this.current;
        this.showScreen(nav);
      } else if (target.dataset.action) {
        this.callbacks.onAction(target.dataset.action as UiAction);
      }
    });
  }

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

  banner(title: string, subtitle = '', seconds = 1.8): void {
    this.ref('bannerTitle').textContent = title;
    this.ref('bannerSub').textContent = subtitle;
    const el = this.ref('banner');
    // Clearing the last brick can pay the combo and announce the clear in the very same frame.
    el.classList.toggle('below-combo', this.combo.paying);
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
