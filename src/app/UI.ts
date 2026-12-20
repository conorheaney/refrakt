import { COMBO, LOADOUT_SIZE, lossTime, PLAYER } from '../gameplay/config';
import { COMBO_LOSS, COMBO_PAYOUT, COMBO_START, LIFE_LOST } from '../gameplay/moments';
import { POWERUPS } from '../gameplay/powerups/powerUps';
import { levelNumber } from '../content/worlds';
import { clock } from './clock';
import type { RewardSource, RewardSummary, RewardView } from './rewards';
import type { Campaign } from '../content/campaign';
import type { Quality, Settings } from './Storage';
import { POWERUP_KIND_COUNT, PowerUpKind } from '../gameplay/types';
import type { World } from '../gameplay/World';
import { iconSvg } from '../gameplay/powerups/icons';
import { reducedMotion } from '../engine/reducedMotion';
import { FLIGHT_TIME, ScoreFlights, type ScoreFlight } from './scoreFlights';
import { fallShards, scoreShards } from './scoreShards';
import { AnimationReplayer } from './replay';

export type ScreenId = 'menu' | 'howto' | 'settings' | 'pause' | 'gameover' | 'victory' | 'loadout' | 'rewards';
export type UiAction = 'play' | 'resume' | 'restart' | 'menu' | 'pause' | 'continue';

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

/** Columns in the loadout picker grid (used for arrow-key navigation; must match the CSS). */
const LOADOUT_COLUMNS = 4;

export interface ResultSummary {
  score: number;
  best: number;
  newBest: boolean;
  level: number;
  /** Combos completed this game. */
  combos: number;
}

const fmt = new Intl.NumberFormat('en-US');

const TEMPLATE = /* html */ `
<div class="hud" data-ref="hud">
  <div class="topbar">
    <!--
      Cockpit console: smoked glass over the scene (the blur behind it takes on each world's own colours), a fine
      lit edge with a slow glint running along it, and a glowing sill under the score's centre bay.
    -->
    <div class="topbar-glass"></div>
    <svg class="topbar-art" viewBox="0 0 1920 120" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="hudPanel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#04070e" stop-opacity="0.62"/>
          <stop offset="1" stop-color="#08111f" stop-opacity="0.34"/>
        </linearGradient>
        <linearGradient id="hudSheen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#ffffff" stop-opacity="0"/>
          <stop offset="0.7" stop-color="#ffffff" stop-opacity="0.025"/>
          <stop offset="1" stop-color="#bfe9ff" stop-opacity="0.07"/>
        </linearGradient>
        <linearGradient id="hudEdge" x1="0" x2="1">
          <stop offset="0" stop-color="#6fd0ff" stop-opacity="0"/>
          <stop offset="0.1" stop-color="#6fd0ff" stop-opacity="0.38"/>
          <stop offset="0.42" stop-color="#9fe2ff" stop-opacity="0.6"/>
          <stop offset="0.58" stop-color="#9fe2ff" stop-opacity="0.6"/>
          <stop offset="0.9" stop-color="#6fd0ff" stop-opacity="0.38"/>
          <stop offset="1" stop-color="#6fd0ff" stop-opacity="0"/>
        </linearGradient>
        <!-- In user space: a flat line has no height, so a gradient or filter sized to its box would draw nothing. -->
        <linearGradient id="hudSill" gradientUnits="userSpaceOnUse" x1="814" y1="0" x2="1106" y2="0">
          <stop offset="0" stop-color="#6fd0ff" stop-opacity="0.2"/>
          <stop offset="0.5" stop-color="#d4f3ff" stop-opacity="0.95"/>
          <stop offset="1" stop-color="#6fd0ff" stop-opacity="0.2"/>
        </linearGradient>
        <filter id="hudBloom" filterUnits="userSpaceOnUse" x="-40" y="-40" width="2000" height="200"><feGaussianBlur stdDeviation="3.5"/></filter>
        <filter id="hudGlintBloom" filterUnits="userSpaceOnUse" x="-40" y="-40" width="2000" height="200"><feGaussianBlur stdDeviation="2.5"/></filter>
      </defs>
      <path d="M0 0 H1920 V64 H1834 L1812 82 H1128 L1106 98 H814 L792 82 H108 L86 64 H0 Z" fill="url(#hudPanel)"/>
      <path d="M0 0 H1920 V64 H1834 L1812 82 H1128 L1106 98 H814 L792 82 H108 L86 64 H0 Z" fill="url(#hudSheen)"/>
      <path class="topbar-edge-glow" d="M0 64 H86 L108 82 H792 L814 98 H1106 L1128 82 H1812 L1834 64 H1920" fill="none" stroke="url(#hudEdge)" stroke-width="4" filter="url(#hudBloom)"/>
      <path d="M0 64 H86 L108 82 H792 L814 98 H1106 L1128 82 H1812 L1834 64 H1920" fill="none" stroke="url(#hudEdge)" stroke-width="1.25"/>
      <g class="topbar-glint" fill="none" stroke-linecap="round">
        <path d="M0 64 H86 L108 82 H792 L814 98 H1106 L1128 82 H1812 L1834 64 H1920" pathLength="1000" stroke="#9fe2ff" stroke-width="7" filter="url(#hudGlintBloom)"/>
        <path d="M0 64 H86 L108 82 H792 L814 98 H1106 L1128 82 H1812 L1834 64 H1920" pathLength="1000" stroke="#ffffff" stroke-width="2"/>
      </g>
      <g stroke="#cfeeff" stroke-opacity="0.75" stroke-width="1.5" stroke-linecap="round">
        <path d="M86 64 L108 82 M792 82 L814 98 M1106 98 L1128 82 M1812 82 L1834 64"/>
      </g>
      <path d="M834 98 H1086" stroke="url(#hudSill)" stroke-width="8" filter="url(#hudBloom)" opacity="0.85"/>
      <path d="M814 98 H1106" stroke="url(#hudSill)" stroke-width="2.5"/>
    </svg>
    <div class="bay left">
      <div class="readout world"><label>World</label><b data-ref="worldName">Space</b></div>
      <i class="divider"></i>
      <div class="readout level"><label>Level</label><b data-ref="levelNum">1</b></div>
      <i class="divider"></i>
      <div class="readout time"><label>Time</label><b data-ref="levelTime">0:00</b></div>
    </div>
    <div class="readout score"><label>Score</label><b data-ref="score">0</b></div>
    <div class="bay right">
      <div class="readout combo" data-ref="combo"><label>Combo</label><span class="pips combo-pips" data-ref="comboPips"></span></div>
      <i class="divider"></i>
      <div class="readout lives"><label>Lives</label><span class="pips" data-ref="lives"></span></div>
      <i class="divider"></i>
      <button class="pause-btn" data-action="pause" aria-label="Pause"><i></i><i></i></button>
    </div>
  </div>
</div>
<div class="popups" data-ref="popups"></div>
<!-- Combo start and payout. -->
<b class="combo-count" data-ref="comboCount" aria-hidden="true"></b>
<div class="combo-call" data-ref="comboCall" aria-hidden="true">
  <i class="cc-band"></i>
  <span class="cc-line"><span class="cc-word">Combo</span><b class="cc-mult" data-ref="comboCallMult">x3</b></span>
</div>
<div class="flights" data-ref="flights" aria-hidden="true"></div>
<div class="combo-loss" data-ref="comboLoss" aria-hidden="true">
  <span class="cc-word" data-ref="lostLabel">Combo lost</span>
  <span class="loss-value">
    <b class="cc-mult" data-ref="lostPoints"></b>
    <span data-ref="shards"></span>
  </span>
</div>
<div class="banner" data-ref="banner"><h2 data-ref="bannerTitle"></h2><p data-ref="bannerSub"></p></div>

<section class="screen menu" data-screen="menu">
  <h1 class="logo">REFRAKT</h1>
  <p class="tagline">Split the light. Shatter everything.</p>
  <nav>
    <button class="btn primary" data-action="play">Play</button>
    <button class="btn" data-nav="howto">How to play</button>
    <button class="btn" data-nav="settings">Settings</button>
  </nav>
  <div class="world-pick" role="group" aria-label="Starting world" data-ref="worldPick"><span>World</span></div>
  <a class="btn" href="./editor/index.html">World editor</a>
  <p class="hiscore">Best <b data-ref="menuBest">0</b></p>
</section>

<section class="screen panel" data-screen="howto">
  <h2>How to play</h2>
  <div class="cols">
    <div>
      <h3>Controls</h3>
      <ul class="keys">
        <li><kbd>Mouse</kbd> / <kbd>Touch</kbd> move the paddle</li>
        <li><kbd>A</kbd> <kbd>D</kbd> or <kbd>&larr;</kbd> <kbd>&rarr;</kbd> move with keyboard</li>
        <li><kbd>Click</kbd> / <kbd>Space</kbd> launch &amp; release</li>
        <li><kbd>P</kbd> / <kbd>Esc</kbd> pause &nbsp; <kbd>M</kbd> mute</li>
      </ul>
      <h3>Scoring</h3>
      <p>Break ${COMBO.start} bricks to start a combo. Cracking a brick keeps your progress. A return without brick damage or losing the last ball resets it. Keep a ball in play for ${COMBO.seconds} seconds to earn ${COMBO.bonus} points plus the value of the bricks you break during the combo. Each completed combo raises the multiplier on those bricks (x1, x2, x3 and up). Lose the last ball early and you lose the entire combo bonus. You keep your regular brick points. After a payout, return the ball to start counting again. Clears pay more for every second under two minutes, and with no ball lost.</p>
      <h3>Bricks</h3>
      <ul class="legend">
        <li><i style="--c:linear-gradient(135deg,#ff2a3a,#ffd21f 33%,#2fd45a 50%,#2f84ff 67%,#b44cff)"></i>Glass &mdash; one hit</li>
        <li><i style="--c:#c8693c"></i>Ceramic &mdash; two hits, cracks first</li>
        <li><i class="armoured"></i>Armoured &mdash; three hits, bars show hits left</li>
        <li><i style="--c:#4a525f"></i>Steel &mdash; only explosions break it</li>
        <li><i style="--c:#ff3a0c"></i>Explosive &mdash; chain explosions</li>
        <li><i style="--c:#ffa51f"></i>Prism &mdash; Refrakt: shatters all but Steel</li>
        <li><i style="--c:#a58cff;opacity:.6"></i>Phase &mdash; flickers in and out</li>
      </ul>
    </div>
    <div>
      <h3>Power-ups</h3>
      <ul class="legend icons" data-ref="powerLegend"></ul>
    </div>
  </div>
  <nav><button class="btn" data-nav="back">Back</button></nav>
</section>

<section class="screen panel" data-screen="settings">
  <h2>Settings</h2>
  <div class="form">
    <label>Music <input type="range" min="0" max="100" data-ref="music"></label>
    <label>Effects <input type="range" min="0" max="100" data-ref="sfx"></label>
    <label>Ambience <input type="range" min="0" max="100" data-ref="ambience"></label>
    <label>Graphics
      <select data-ref="quality">
        <option value="low">Low</option>
        <option value="medium">Medium</option>
        <option value="high">High</option>
      </select>
    </label>
    <label class="check">Screen shake <input type="checkbox" data-ref="shake"></label>
  </div>
  <div class="form" data-ref="debugSettings" style="display: none"></div>
  <nav><button class="btn" data-nav="back">Back</button></nav>
</section>

<section class="screen panel loadout" data-screen="loadout" aria-labelledby="loadoutTitle">
  <h2 id="loadoutTitle">Choose power-ups</h2>
  <p class="loadout-sub"><span data-ref="loadoutLevel">Space Level 1</span> &middot; only the ${LOADOUT_SIZE} you pick can drop this level</p>
  <div class="loadout-grid" role="group" aria-label="Power-ups" data-ref="loadoutGrid"></div>
  <p class="loadout-hint" data-ref="loadoutHint" aria-live="polite"></p>
  <nav><button class="btn primary" data-ref="loadoutStart" data-loadout="start" disabled>Start level</button><button class="btn" data-action="menu">Quit to menu</button></nav>
  <p class="loadout-keys"><kbd>&larr;</kbd><kbd>&rarr;</kbd><kbd>&uarr;</kbd><kbd>&darr;</kbd> / <kbd>Tab</kbd> move &nbsp; <kbd>Enter</kbd> / <kbd>Space</kbd> select &nbsp; <kbd>S</kbd> start &nbsp; <kbd>Esc</kbd> quit</p>
</section>

<section class="screen panel" data-screen="pause">
  <h2>Paused</h2>
  <p class="hiscore">Best <b data-ref="pauseBest">0</b></p>
  <nav>
    <button class="btn primary" data-action="resume">Resume</button>
    <button class="btn" data-nav="settings">Settings</button>
    <button class="btn" data-action="restart">Restart</button>
    <button class="btn" data-action="menu">Quit to menu</button>
  </nav>
</section>

<section class="screen rewards" data-screen="rewards" aria-labelledby="rewardsTitle">
  <!--
    A console panel in the HUD's language: chamfered smoked glass with a lit cyan edge (its bloom, and a glint that
    runs along it), and a raised bay at the foot where the total sits, as the score does in the top bar.
  -->
  <div class="rw-card" data-ref="rwCard">
    <div class="rw-glass" data-ref="rwGlass" aria-hidden="true">
    </div>
    <svg class="rw-art" data-ref="rwArt" aria-hidden="true"></svg>
    <h2 class="rw-title" id="rewardsTitle">Level clear</h2>
    <ol class="rw-rows" data-ref="rwRows"></ol>
    <div class="rw-total" data-ref="rwTotalBox">
      <i class="rw-burst" aria-hidden="true"></i>
      <span class="rw-sparks" data-ref="rwSparks" aria-hidden="true"></span>
      <label>Total</label>
      <b data-ref="rwTotal">0</b>
      <em class="rw-stamp" data-ref="rwBest">Best time</em>
    </div>
  </div>
  <button class="btn primary rw-continue" data-action="continue" data-ref="rwContinue">Skip</button>
</section>

<section class="screen panel" data-screen="gameover">
  <h2 class="bad">Signal lost</h2>
  <div class="result" data-ref="resultOver"></div>
  <nav>
    <button class="btn primary" data-action="restart">Try again</button>
    <button class="btn" data-action="menu">Menu</button>
  </nav>
</section>

<section class="screen panel" data-screen="victory">
  <h2 class="good">Spectrum restored</h2>
  <p class="tagline">World complete.</p>
  <div class="result" data-ref="resultWin"></div>
  <nav>
    <button class="btn primary" data-action="restart">Play again</button>
    <button class="btn" data-action="menu">Menu</button>
  </nav>
</section>

<div class="fatal" data-ref="fatal"></div>
`;

/** Enough for a blast's worth of combo points without cutting a power-up's name short. */
const POPUP_COUNT = 24;

/** Each source of points has its colour on the rewards screen: its gem, its number and its share of the bar. */
/** The rows run down the rainbow, red to indigo; the total, last, is violet (styles.css). */
const REWARD_COLOURS: Readonly<Record<RewardSource, string>> = {
  bricks: '#ff4f5e',
  combo: '#ff9a3c',
  pickups: '#ffd93b',
  clear: '#4fe07a',
  time: '#3fa9ff',
  perfect: '#7f74ff',
};
/**
 * The top bar's glint (styles.css: hud-glint, hud-glint-fade), in pixels and milliseconds, for the rewards panel's
 * to match: its lit edge is 1943 px long (the path in the HUD template); the glint, 60 of its 1000 path units, crosses
 * 1060 of them in the first 45% of each 8 s cycle, fading in over the first 5% and out from 38%.
 */
const HUD_EDGE = 1943;
const HUD_GLINT = {
  dash: Math.round((HUD_EDGE * 60) / 1000),
  /** Pixels a second. */
  speed: (HUD_EDGE * 1.06) / (0.45 * 8),
  period: 8000,
  fadeIn: 0.05 * 8000,
  fadeOut: (0.45 - 0.38) * 8000,
} as const;
/** How long after the count is done the rewards panel's first glint runs. */
const REWARD_GLINT_DELAY = 3000;

/** The length of a closed outline, in its own units. */
function perimeter(points: readonly [number, number][]): number {
  let length = 0;
  points.forEach(([x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length];
    length += Math.hypot(nx - x, ny - y);
  });
  return length;
}

/**
 * The rewards panel's outline, as points from its top-left: chamfered corners, and a bay at the foot (as the HUD's
 * score sits in its raised centre bay) that steps down at an angle on each side.
 */
function rewardOutline(w: number, h: number): [number, number][] {
  const c = 22;
  const bay = 180;
  const step = 18;
  const run = 22;
  const body = h - step;
  return [
    [c, 0],
    [w - c, 0],
    [w, c],
    [w, body - c],
    [w - c, body],
    [w / 2 + bay + run, body],
    [w / 2 + bay, h],
    [w / 2 - bay, h],
    [w / 2 - bay - run, body],
    [c, body],
    [0, body - c],
    [0, c],
  ];
}

/**
 * The panel's art at `w` x `h`, in the top bar's language (.topbar-art): a dark tint and sheen over the blurred glass,
 * a lit cyan edge with its bloom and a glint that runs along it, and a glowing sill under the bay.
 */
function rewardArt(w: number, h: number): string {
  const outline = rewardOutline(w, h);
  const d = `M${outline.map(([x, y]) => `${x} ${y}`).join(' L')} Z`;
  const sill = `M${w / 2 - 160} ${h} H${w / 2 + 160}`;
  return `
    <defs>
      <linearGradient id="rwPanel" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#04070e" stop-opacity="0.66"/>
        <stop offset="1" stop-color="#08111f" stop-opacity="0.6"/>
      </linearGradient>
      <linearGradient id="rwSheen" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#bfe9ff" stop-opacity="0.08"/>
        <stop offset="0.35" stop-color="#ffffff" stop-opacity="0"/>
        <stop offset="1" stop-color="#bfe9ff" stop-opacity="0.05"/>
      </linearGradient>
      <linearGradient id="rwEdge" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#9fe2ff" stop-opacity="0.75"/>
        <stop offset="0.5" stop-color="#6fd0ff" stop-opacity="0.35"/>
        <stop offset="1" stop-color="#9fe2ff" stop-opacity="0.75"/>
      </linearGradient>
      <linearGradient id="rwSill" gradientUnits="userSpaceOnUse" x1="${w / 2 - 160}" y1="0" x2="${w / 2 + 160}" y2="0">
        <stop offset="0" stop-color="#6fd0ff" stop-opacity="0.15"/>
        <stop offset="0.5" stop-color="#d4f3ff" stop-opacity="1"/>
        <stop offset="1" stop-color="#6fd0ff" stop-opacity="0.15"/>
      </linearGradient>
      <filter id="rwBloom" filterUnits="userSpaceOnUse" x="-60" y="-60" width="${w + 120}" height="${h + 120}"><feGaussianBlur stdDeviation="4"/></filter>
      <filter id="rwGlintBloom" filterUnits="userSpaceOnUse" x="-60" y="-60" width="${w + 120}" height="${h + 120}"><feGaussianBlur stdDeviation="3"/></filter>
    </defs>
    <path d="${d}" fill="url(#rwPanel)"/>
    <path d="${d}" fill="url(#rwSheen)"/>
    <g class="rw-edge">
      <path d="${d}" pathLength="1000" fill="none" stroke="url(#rwEdge)" stroke-width="5" filter="url(#rwBloom)"/>
      <path d="${d}" pathLength="1000" fill="none" stroke="url(#rwEdge)" stroke-width="1.5"/>
    </g>
    <g class="rw-glint" fill="none" stroke-linecap="round" opacity="0">
      <path d="${d}" stroke="#9fe2ff" stroke-width="8" filter="url(#rwGlintBloom)" stroke-dasharray="${HUD_GLINT.dash} 100000" stroke-dashoffset="${HUD_GLINT.dash}"/>
      <path d="${d}" stroke="#ffffff" stroke-width="2" stroke-dasharray="${HUD_GLINT.dash} 100000" stroke-dashoffset="${HUD_GLINT.dash}"/>
    </g>
    <g class="rw-sill">
      <path d="${sill}" stroke="url(#rwSill)" stroke-width="10" filter="url(#rwBloom)"/>
      <path d="${sill}" stroke="url(#rwSill)" stroke-width="2.5"/>
    </g>`;
}

/** Sparks thrown out when the level total slams in. */
const REWARD_SPARKS = 18;

function hexCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

/** Seconds for the callouts' unseen first run. */
const PREWARM_TIME = 1.2;
// The combo's moments, as gameplay/moments.ts times them.
const { countUp: COMBO_COUNT_UP, read: PAYOUT_READ, punch: PUNCH_TIME, scoreHit: SCORE_HIT_TIME } = COMBO_PAYOUT;
const { shatterAt: COMBO_SHATTER_AT, drop: COMBO_DROP_TIME } = COMBO_LOSS;
/**
 * The combo's callout on its banner (UI.drawCall), starting or paying out: seconds to slam in as the banner wipes
 * open, then until it starts to go and until it is gone. The payout goes as its number flies up to the score.
 */
const CALL_IN = COMBO_START.callIn;
const CALL_TIMES = {
  start: { hold: COMBO_START.callHold, end: COMBO_START.callEnd },
  pay: { hold: PAYOUT_READ, end: PAYOUT_READ + COMBO_PAYOUT.callFade },
} as const;
/** Copies trailing a flying bonus: how far behind each is (share of the flight) and how solid. */
const FLIGHT_TRAIL: readonly { readonly lag: number; readonly opacity: number }[] = [
  { lag: 0, opacity: 1 },
  { lag: 0.045, opacity: 0.4 },
  { lag: 0.09, opacity: 0.2 },
  { lag: 0.135, opacity: 0.1 },
];

/** DOM overlay: menus, HUD, banners and floating popups. Only touches the DOM when a value changes. */
/** A callout's moving parts, found once per callout element rather than on every frame it is drawn. */
const CALL_PARTS = new WeakMap<HTMLElement, { band: HTMLElement; line: HTMLElement; mult: HTMLElement }>();
function callParts(el: HTMLElement): { band: HTMLElement; line: HTMLElement; mult: HTMLElement } {
  let parts = CALL_PARTS.get(el);
  if (!parts) {
    parts = {
      band: el.querySelector<HTMLElement>('.cc-band')!,
      line: el.querySelector<HTMLElement>('.cc-line')!,
      mult: el.querySelector<HTMLElement>('.cc-mult')!,
    };
    CALL_PARTS.set(el, parts);
  }
  return parts;
}

export class UI {
  private readonly refs = new Map<string, HTMLElement>();
  private readonly screens = new Map<ScreenId, HTMLElement>();
  private readonly popups: HTMLElement[] = [];
  private popupCursor = 0;
  private current: ScreenId | null = null;
  private navReturn: ScreenId = 'menu';
  private bannerTimer = 0;
  /** The rewards screen's rows (their item, number and share of the bar) and what was last drawn of its count. */
  private rewardRows: { li: HTMLElement; value: HTMLElement }[] = [];
  /** The rewards panel's glint, running round its edge (once the count is done) as the top bar's does along its own. */
  private rewardGlint: Animation[] = [];
  /** Redraws the rewards panel's art if the card's size settles after it opens. */
  private rewardResize: ResizeObserver | null = null;
  /** The size the rewards panel's art was last drawn at, as "w x h". */
  private rewardArtSize = '';

  /**
   * Runs the glint round the rewards panel's edge at the top bar's pace: the same speed and length, once every
   * 8 s, the first a few seconds after the count is done.
   */
  private startRewardGlint(): void {
    this.stopRewardGlint();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const glint = this.ref('rwArt').querySelector<SVGGElement>('.rw-glint');
    if (!glint) return;
    const card = this.ref('rwCard');
    const length = perimeter(rewardOutline(card.offsetWidth, card.offsetHeight));
    const { dash, speed, period, fadeIn, fadeOut } = HUD_GLINT;
    const travel = Math.min(period, ((length + dash) / speed) * 1000);
    const at = (ms: number): number => Math.min(1, ms / period);
    const timing = { duration: period, delay: REWARD_GLINT_DELAY, iterations: Infinity, fill: 'backwards' as const };
    this.rewardGlint = [
      glint.animate(
        [
          { offset: 0, opacity: 0 },
          { offset: at(fadeIn), opacity: 0.9 },
          { offset: at(travel - fadeOut), opacity: 0.9 },
          { offset: at(travel), opacity: 0 },
          { offset: 1, opacity: 0 },
        ],
        timing,
      ),
      ...[...glint.querySelectorAll('path')].map((path) =>
        path.animate(
          [
            { offset: 0, strokeDashoffset: `${dash}`, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' },
            { offset: at(travel), strokeDashoffset: `${-length}` },
            { offset: 1, strokeDashoffset: `${-length}` },
          ],
          timing,
        ),
      ),
    ];
  }

  private stopRewardGlint(): void {
    for (const animation of this.rewardGlint) animation.cancel();
    this.rewardGlint = [];
  }

  /** Draws the rewards panel's outline, edge and glass clip to the card's current size. */
  private fitRewardArt(): void {
    const card = this.ref('rwCard');
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    if (w === 0 || h === 0 || `${w}x${h}` === this.rewardArtSize) return;
    this.rewardArtSize = `${w}x${h}`;
    const art = this.ref('rwArt');
    art.setAttribute('viewBox', `0 0 ${w} ${h}`);
    art.innerHTML = rewardArt(w, h);
    // A redrawn edge needs its glint started again.
    if (this.rewardGlint.length) this.startRewardGlint();
    this.ref('rwGlass').style.clipPath = `polygon(${rewardOutline(w, h)
      .map(([x, y]) => `${x}px ${y}px`)
      .join(', ')})`;
  }

  private rewardShown: {
    rows: { shown: boolean; value: number; done: boolean }[];
    total: number;
    totalShown: boolean;
    best: boolean;
    finished: boolean;
  } = { rows: [], total: -1, totalShown: false, best: false, finished: false };
  /** Loadout picker: one card per power-up kind (index = PowerUpKind) and the picks so far, in order. */
  private readonly pickCards: HTMLButtonElement[] = [];
  private picks: PowerUpKind[] = [];
  private pickBlocked = false;
  /** performance.now() of the last Enter/Space the picker handled; see bindButtons. */
  private loadoutKeyTime = -1e9;

  // Last rendered HUD values, to avoid redundant DOM writes.
  private shown = { score: -1, best: -1, lives: -1, slots: -1, seconds: -1, comboLit: -1, combosPaid: -1 };
  private dropAge = COMBO_DROP_TIME;
  private shards: ReturnType<typeof scoreShards> = [];
  /**
   * The combo's callout showing (null: none): how long for, on the HUD's clock so a hitch can't skip it, and whether
   * it is the payout, of `total` points.
   */
  private call: { age: number; pay: boolean; total: number } | null = null;
  /** Seconds left of the score's kick as a combo's bonus lands on it (ordinary points don't bump it meanwhile). */
  private scoreHit = 0;
  /** Combo bonuses on their way to the score, and the text flying for each one in the air. */
  private readonly flights = new ScoreFlights(reducedMotion() ? 0 : FLIGHT_TIME);
  /** Each flight's text, where it lifted off, and where the score is (measured once, at lift-off). */
  private readonly flying = new Map<
    ScoreFlight,
    { els: HTMLElement[]; x: number; y: number; to: { x: number; y: number }; shrink: number }
  >();
  /** Restarts the HUD's CSS animations without laying out the page. */
  private readonly replayer = new AnimationReplayer();
  /** The score as the HUD shows it, rolling up to the real one (never down: a new game snaps it back). */
  private rolled = 0;
  /** The world's score at the last update: it only ever drops for a new game. */
  private lastScore = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly settings: Settings,
    private readonly campaign: Campaign,
    private readonly callbacks: UiCallbacks,
  ) {
    root.innerHTML = TEMPLATE;
    // The stylesheet's share of the moments' timing.
    root.style.setProperty('--life-drain', `${LIFE_LOST.slotDrain}s`);
    root.style.setProperty('--combo-break', `${COMBO_LOSS.slotsDrain}s`);
    root.style.setProperty('--score-hit', `${SCORE_HIT_TIME}s`);
    root.querySelectorAll<HTMLElement>('[data-ref]').forEach((el) => this.refs.set(el.dataset.ref ?? '', el));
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

    const grid = this.ref('loadoutGrid');
    for (let k = 0; k < POWERUP_KIND_COUNT; k++) {
      const info = POWERUPS[k as PowerUpKind];
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'pick';
      card.dataset.kind = String(k);
      card.setAttribute('aria-pressed', 'false');
      card.style.setProperty('--c', hexCss(info.color));
      card.innerHTML = `<span class="pick-icon">${iconSvg(k as PowerUpKind)}</span><span class="pick-text"><b>${info.name}</b><span>${info.description}</span></span><i class="pick-check" aria-hidden="true"></i>`;
      grid.appendChild(card);
      this.pickCards.push(card);
    }

    // Project and saved worlds are selectable in development and production.
    const worldPick = this.ref('worldPick');
    this.campaign.worlds.forEach(({ def: world }, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn world';
      button.dataset.worldIndex = String(i);
      button.textContent = world.name;
      button.setAttribute('aria-pressed', String(i === 0));
      worldPick.appendChild(button);
    });

    this.bindButtons();
    this.bindSettings();
    window.addEventListener('keydown', this.onLoadoutKey);
  }

  // ------------------------------------------------------------ loadout picker

  /** Opens the power-up picker for a level, pre-selecting `preselect` (an empty list on the first level). */
  openLoadout(levelIndex: number, preselect: readonly PowerUpKind[]): void {
    this.picks = preselect.filter((k, i) => preselect.indexOf(k) === i).slice(0, LOADOUT_SIZE);
    this.pickBlocked = false;
    this.ref('loadoutLevel').textContent = this.campaign.stageLabel(levelIndex);
    this.renderPicks();
    this.showScreen('loadout');
    // Start keyboard users on the first selected card (or the first card), or on Start if ready.
    const focus = this.picks.length === LOADOUT_SIZE ? this.ref('loadoutStart') : this.pickCards[this.picks[0] ?? 0];
    focus.focus({ preventScroll: true });
  }

  private togglePick(kind: PowerUpKind): void {
    const at = this.picks.indexOf(kind);
    if (at >= 0) {
      this.picks.splice(at, 1);
      this.pickBlocked = false;
    } else if (this.picks.length < LOADOUT_SIZE) {
      this.picks.push(kind);
      this.pickBlocked = false;
    } else {
      // A fourth pick is refused (nothing is replaced); the hint explains why.
      this.pickBlocked = true;
    }
    this.renderPicks();
  }

  private renderPicks(): void {
    const full = this.picks.length >= LOADOUT_SIZE;
    this.pickCards.forEach((card, k) => {
      const on = this.picks.includes(k as PowerUpKind);
      card.classList.toggle('on', on);
      card.classList.toggle('locked', full && !on);
      card.setAttribute('aria-pressed', String(on));
      card.setAttribute('aria-disabled', String(full && !on));
    });
    const missing = LOADOUT_SIZE - this.picks.length;
    const start = this.ref<HTMLButtonElement>('loadoutStart');
    start.disabled = missing !== 0;
    this.ref('loadoutHint').textContent =
      missing > 0
        ? `Pick ${missing} more`
        : this.pickBlocked
          ? `${LOADOUT_SIZE} already chosen. Deselect one to swap it.`
          : 'Ready. Only these can drop this level.';
  }

  private confirmLoadout(): void {
    if (this.current !== 'loadout' || this.picks.length !== LOADOUT_SIZE) return;
    const kinds = [...this.picks];
    (document.activeElement as HTMLElement | null)?.blur();
    this.callbacks.onLoadoutConfirm(kinds);
  }

  /** Keyboard control of the picker: arrows move, Enter/Space toggle (or press Start), S starts. */
  private readonly onLoadoutKey = (e: KeyboardEvent): void => {
    if (this.current !== 'loadout' || e.repeat) return;
    const start = this.ref<HTMLButtonElement>('loadoutStart');
    const active = document.activeElement;
    const index = this.pickCards.indexOf(active as HTMLButtonElement);
    const last = this.pickCards.length - 1;
    let target: HTMLElement | null = null;
    switch (e.code) {
      case 'ArrowLeft':
        target = index > 0 ? this.pickCards[index - 1] : index === 0 ? null : this.pickCards[last];
        break;
      case 'ArrowRight':
        target = index >= 0 && index < last ? this.pickCards[index + 1] : index === last ? start : this.pickCards[0];
        break;
      case 'ArrowUp':
        target =
          index >= LOADOUT_COLUMNS
            ? this.pickCards[index - LOADOUT_COLUMNS]
            : index >= 0
              ? null
              : this.pickCards[last - (LOADOUT_COLUMNS - 1)];
        break;
      case 'ArrowDown':
        target =
          index >= 0 && index + LOADOUT_COLUMNS <= last
            ? this.pickCards[index + LOADOUT_COLUMNS]
            : index >= 0
              ? start
              : this.pickCards[0];
        break;
      case 'Enter':
      case 'Space':
      case 'NumpadEnter':
        this.loadoutKeyTime = performance.now();
        if (index >= 0) {
          this.callbacks.onClick();
          this.togglePick(index as PowerUpKind);
        } else if (active === start) {
          this.confirmLoadout();
        } else {
          (this.pickCards[0] as HTMLElement).focus({ preventScroll: true });
        }
        e.preventDefault();
        return;
      case 'KeyS':
        e.preventDefault();
        this.confirmLoadout();
        return;
      case 'Escape':
        // Back out of the run to the main menu.
        e.preventDefault();
        this.callbacks.onClick();
        this.callbacks.onAction('menu');
        return;
      default:
        return;
    }
    e.preventDefault();
    target?.focus({ preventScroll: true });
  };

  private ref<T extends HTMLElement = HTMLElement>(name: string): T {
    const el = this.refs.get(name);
    if (!el) throw new Error(`[UI] missing element "${name}"`);
    return el as T;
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
      if (!target) return;
      // Enter/Space on a picker button are handled in onLoadoutKey; the browser's follow-up synthetic click
      // (detail 0, right after that key) is ignored so a key press never acts twice.
      const fromKey = e.detail === 0 && performance.now() - this.loadoutKeyTime < 600;
      if (target.dataset.kind !== undefined) {
        // Picker card: keep focus on it so arrow keys continue from here.
        if (fromKey) return;
        this.callbacks.onClick();
        this.togglePick(Number(target.dataset.kind) as PowerUpKind);
        return;
      }
      if (target.dataset.loadout === 'start') {
        if (fromKey) return;
        this.callbacks.onClick();
        this.confirmLoadout();
        return;
      }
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

  private bindSettings(): void {
    const music = this.ref<HTMLInputElement>('music');
    const sfx = this.ref<HTMLInputElement>('sfx');
    const ambience = this.ref<HTMLInputElement>('ambience');
    const quality = this.ref<HTMLSelectElement>('quality');
    const shake = this.ref<HTMLInputElement>('shake');
    music.value = String(Math.round(this.settings.musicVolume * 100));
    sfx.value = String(Math.round(this.settings.sfxVolume * 100));
    ambience.value = String(Math.round(this.settings.ambienceVolume * 100));
    quality.value = this.settings.quality;
    shake.checked = this.settings.screenShake;

    const commit = (): void => {
      this.settings.musicVolume = Number(music.value) / 100;
      this.settings.sfxVolume = Number(sfx.value) / 100;
      this.settings.ambienceVolume = Number(ambience.value) / 100;
      this.settings.quality = quality.value as Quality;
      this.settings.screenShake = shake.checked;
      this.callbacks.onSettingsChanged(this.settings);
    };
    for (const el of [music, sfx, ambience, quality, shake]) el.addEventListener('input', commit);
  }

  get screen(): ScreenId | null {
    return this.current;
  }

  showScreen(id: ScreenId | null): void {
    // The rewards glint repeats forever; nothing would stop it once the screen is left.
    if (this.current === 'rewards' && id !== 'rewards') this.stopRewardGlint();
    this.current = id;
    this.screens.forEach((el, key) => el.classList.toggle('visible', key === id));
  }

  setHudVisible(visible: boolean): void {
    this.ref('hud').classList.toggle('visible', visible);
    if (!visible) this.clearCombo();
  }

  setLevel(index: number): void {
    // Every world shares the HUD: the world's name, and the level's number within it.
    const name = this.campaign.worldDefAt(index).name;
    const world = this.ref('worldName');
    world.textContent = name;
    world.title = name;
    this.ref('levelNum').textContent = String(levelNumber(index));
  }

  setMenuBest(best: number): void {
    this.ref('menuBest').textContent = fmt.format(best);
  }

  setResult(screen: 'gameover' | 'victory', r: ResultSummary): void {
    this.ref(screen === 'gameover' ? 'resultOver' : 'resultWin').innerHTML = `
      <div class="big">${fmt.format(r.score)}</div>
      ${r.newBest ? '<div class="newbest">New best score</div>' : `<div class="sub">Best ${fmt.format(r.best)}</div>`}
      <div class="sub" data-result-stage></div>`;
    this.ref(screen === 'gameover' ? 'resultOver' : 'resultWin').querySelector('[data-result-stage]')!.textContent =
      `Reached ${this.campaign.stageLabel(r.level - 1)} · Combos ${r.combos}`;
  }

  // -------------------------------------------------------------- rewards

  /** Opens the rewards screen on a cleared level's summary, every row hidden until the count reaches it. */
  showRewards(summary: RewardSummary): void {
    this.rewardShown = { rows: [], total: -1, totalShown: false, best: false, finished: false };
    const rows = this.ref('rwRows');
    rows.replaceChildren();
    this.rewardRows = summary.rows.map((row) => {
      const li = document.createElement('li');
      li.className = `rw-row ${row.source}`;
      li.style.setProperty('--c', REWARD_COLOURS[row.source]);
      li.innerHTML = '<i class="rw-gem"></i><span class="rw-label"></span><b class="rw-value"></b>';
      li.querySelector('.rw-label')!.textContent = row.label;
      rows.appendChild(li);
      return { li, value: li.querySelector<HTMLElement>('.rw-value')! };
    });
    this.ref('rwTotal').textContent = '0';
    const sparks = this.ref('rwSparks');
    if (!sparks.childElementCount) {
      for (let i = 0; i < REWARD_SPARKS; i++) {
        const spark = document.createElement('i');
        const angle = (i / REWARD_SPARKS) * 360 + (i % 3) * 9;
        spark.style.setProperty('--a', `${angle}deg`);
        spark.style.setProperty('--d', `${150 + ((i * 53) % 120)}px`);
        spark.style.setProperty('--s', `${0.55 + ((i * 29) % 50) / 100}`);
        sparks.appendChild(spark);
      }
    }
    for (const name of ['rwTotalBox', 'rwBest'] as const) this.ref(name).classList.remove('on');
    this.ref('rwContinue').textContent = 'Skip';
    this.ref('rwContinue').classList.remove('ready');
    // The panel's art is drawn to the card's size, and redrawn if that settles late (its web fonts loading).
    const card = this.ref('rwCard');
    this.fitRewardArt();
    this.rewardResize ??= new ResizeObserver(() => this.fitRewardArt());
    this.rewardResize.observe(card);
    // Restart the card's entrance.
    this.stopRewardGlint();
    card.classList.remove('open', 'finished', 'slammed');
    void card.offsetWidth;
    card.classList.add('open');
    this.showScreen('rewards');
  }

  /** Draws how far the rewards count has got (only what changed). */
  renderRewards(view: RewardView): void {
    const shown = this.rewardShown;
    view.rows.forEach((row, i) => {
      const el = this.rewardRows[i];
      if (!el) return;
      const last = shown.rows[i];
      if (!last || last.shown !== row.shown) el.li.classList.toggle('shown', row.shown);
      if (!last || last.done !== row.done) {
        el.li.classList.toggle('done', row.done);
        el.li.classList.toggle('zero', row.done && row.value === 0);
      }
      if (!last || last.value !== row.value || last.done !== row.done) {
        el.value.textContent = row.value > 0 ? `+${fmt.format(row.value)}` : '0';
      }
      shown.rows[i] = { ...row };
    });
    if (view.total !== shown.total) {
      shown.total = view.total;
      this.ref('rwTotal').textContent = fmt.format(view.total);
    }
    if (view.totalShown !== shown.totalShown) {
      shown.totalShown = view.totalShown;
      this.ref('rwTotalBox').classList.toggle('on', view.totalShown);
      this.ref('rwCard').classList.toggle('slammed', view.totalShown);
    }
    if (view.best !== shown.best) {
      shown.best = view.best;
      this.ref('rwBest').classList.toggle('on', view.best);
    }
    if (view.finished !== shown.finished) {
      shown.finished = view.finished;
      this.ref('rwContinue').textContent = view.finished ? 'Continue' : 'Skip';
      this.ref('rwContinue').classList.toggle('ready', view.finished);
      this.ref('rwCard').classList.toggle('finished', view.finished);
      if (view.finished) this.startRewardGlint();
      else this.stopRewardGlint();
    }
  }

  banner(title: string, subtitle = '', seconds = 1.8): void {
    this.ref('bannerTitle').textContent = title;
    this.ref('bannerSub').textContent = subtitle;
    const el = this.ref('banner');
    // Clearing the last brick can pay the combo and announce the clear in the very same frame.
    el.classList.toggle('below-combo', this.call?.pay === true);
    this.replayer.replay(el);
    this.bannerTimer = seconds;
  }

  /** Floating text at a projected playfield position (NDC); `grand`: Refrakt's title, large and in sweeping spectrum colours. */
  popup(text: string, ndcX: number, ndcY: number, color: number, style: PopupStyle = 'normal'): void {
    const el = this.popups[this.popupCursor];
    this.popupCursor = (this.popupCursor + 1) % this.popups.length;
    el.textContent = text;
    el.classList.toggle('grand', style === 'grand');
    el.classList.toggle('combo', style === 'combo');
    el.style.left = `${(ndcX * 0.5 + 0.5) * 100}%`;
    el.style.top = `${(-ndcY * 0.5 + 0.5) * 100}%`;
    el.style.color = hexCss(color);
    this.replayer.replay(el);
  }

  /** Re-light only the pips the player kept, without moving them or filling another slot. */
  comboHeld(): void {
    if (reducedMotion()) return;
    for (const pip of this.ref('comboPips').querySelectorAll('i.full')) {
      pip.animate(
        [
          { filter: 'none' },
          { filter: 'brightness(1.45) drop-shadow(0 0 5px #ffd25a)', offset: 0.25 },
          { filter: 'none' },
        ],
        { duration: 360, easing: 'ease-out' },
      );
    }
  }

  /**
   * The combo started: COMBO and the multiplier it will pay at (x1, x2, ...) slam in at (ndcX, ndcY).
   */
  comboStarted(multiplier: number, ndcX: number, ndcY: number): void {
    // An opening blast can trigger the combo before the level title has cleared.
    this.ref('banner').classList.remove('show');
    this.bannerTimer = 0;
    // Right away, as play pauses for it, even over the last payout: what that still had to fly joins the score now.
    this.flights.settle();
    this.showCall(`×${multiplier}`, ndcX, ndcY, false, 0);
  }

  /** The payout counts up on its own, then flies to the score. */
  comboCompleted(bonus: number, ndcX: number, ndcY: number): void {
    this.flights.settle();
    this.flights.add(bonus, PAYOUT_READ);
    this.hideCount();
    this.showCall('+0', ndcX, ndcY, true, bonus);
  }

  private showCall(big: string, ndcX: number, ndcY: number, pay: boolean, total: number): void {
    const el = this.ref('comboCall');
    this.ref('comboCallMult').textContent = big;
    el.classList.remove('launched');
    el.classList.toggle('pay', pay);
    this.place(el, ndcX, ndcY);
    this.call = { age: 0, pay, total };
    this.advanceCall(0);
  }

  /** The callout `dt` seconds on: the payout's number counting up, and the whole drawn, or gone once its time is up. */
  private advanceCall(dt: number): void {
    const call = this.call;
    if (!call) return;
    call.age += dt;
    if (call.age >= CALL_TIMES[call.pay ? 'pay' : 'start'].end) {
      this.endCall();
      return;
    }
    if (call.pay) {
      const k = reducedMotion() ? 1 : Math.min(1, call.age / COMBO_COUNT_UP);
      this.ref('comboCallMult').textContent = `+${fmt.format(Math.round(call.total * k))}`;
    }
    UI.drawCall(this.ref('comboCall'), call.age, call.pay);
  }

  /** The callout stops showing (it ran its time, or something else takes its place). */
  private endCall(): void {
    this.call = null;
    UI.drawCall(this.ref('comboCall'), null, false);
  }

  /**
   * The combo's callout `age` seconds in, drawn on `el` (a .combo-call): the words slam in as the banner wipes open,
   * both hold, then the banner closes as the words fade. Paying out, the number swells as it counts up, then lands
   * with a punch. Null: none, back to the stylesheet's (hidden).
   */
  private static drawCall(el: HTMLElement, age: number | null, pay: boolean): void {
    const { band, line, mult } = callParts(el);
    if (age === null) {
      el.style.opacity = band.style.opacity = band.style.transform = '';
      line.style.transform = mult.style.transform = '';
      return;
    }
    const calm = reducedMotion();
    const { hold, end } = CALL_TIMES[pay ? 'pay' : 'start'];
    const k = Math.min(1, age / CALL_IN);
    const open = 1 - (1 - k) ** 3;
    const out = Math.max(0, Math.min(1, (age - hold) / (end - hold)));
    const close = out * out;
    el.style.opacity = String(Math.min(k * 3, 1) * (1 - close));
    band.style.opacity = '1';
    if (calm) {
      band.style.transform = line.style.transform = mult.style.transform = '';
      return;
    }
    const tilt = 'skewY(-3deg)';
    band.style.transform = `${tilt} scale(${0.1 + 0.9 * open + 0.1 * close}, ${(0.02 + 0.98 * open) * (1 - 0.98 * close)})`;
    // The title and multiplier snap in from opposite sides, then settle together.
    const settle = Math.max(0, Math.min(1, (age - CALL_IN) / CALL_IN));
    const scale = age < CALL_IN ? 1.32 - 0.38 * open : 0.94 + 0.06 * (1 - (1 - settle) ** 2);
    const slide = pay ? 0 : 240 * (1 - open);
    line.style.transform = `${pay ? '' : tilt} translateX(${-slide}px) scale(${scale}) skewX(${-12 * (1 - open)}deg)`;
    if (!pay) {
      mult.style.transform = `translateX(${slide * 1.8}px)`;
      return;
    }
    // Swelling as it counts, then in from well over its size, under it a touch, and settled.
    const land = Math.max(0, Math.min(1, (age - COMBO_COUNT_UP) / PUNCH_TIME));
    const ease = (t: number) => 1 - (1 - t) ** 2;
    const size =
      age < COMBO_COUNT_UP
        ? 0.6 + (0.2 * age) / COMBO_COUNT_UP
        : land < 0.5
          ? 1.3 - 0.35 * ease(land * 2)
          : 0.95 + 0.05 * ease(land * 2 - 1);
    mult.style.transform = `scale(${size})`;
  }

  /**
   * Plays a copy of every callout once inside a masked layer while the game loads. The first time the browser draws
   * their glows, blurs and gradient text it builds GPU programs for them, which can hold the whole picture still for
   * over a second: long enough, in play, for a combo's banner to come and go unseen.
   */
  prewarm(): Promise<void> {
    const layer = document.createElement('div');
    layer.className = 'warm-up';
    layer.inert = true;
    const copy = (ref: string, classes: string, text?: string) => {
      const el = this.ref(ref).cloneNode(true) as HTMLElement;
      el.removeAttribute('data-ref');
      el.classList.add(...classes.split(' '));
      el.style.left = el.style.top = ''; // where the stylesheet has it
      if (text !== undefined) el.textContent = text;
      layer.append(el);
      return el;
    };
    const start = copy('comboCall', 'start');
    const pay = copy('comboCall', 'pay');
    const loss = copy('comboLoss', 'show');
    loss.querySelector('.cc-mult')!.textContent = '1,250';
    loss.style.opacity = '1';
    // Two shards in mid-fall: a clipped, layered piece turned in 3D is a program of its own.
    const shards = scoreShards('1,250', 1).slice(0, 2);
    fallShards(shards, 0.3);
    loss.querySelector('.loss-value > span')!.append(...shards.map(({ el }) => el));
    copy('comboCount', 'show', '5');
    copy('comboCount', 'show hot', '3');
    for (const [parent, style, text] of [
      ['popups', 'combo', '+50'],
      ['popups', 'grand', 'REFRAKT'],
      ['flights', '', '+250'],
    ]) {
      const group = document.createElement('div');
      group.className = parent;
      const el = document.createElement(parent === 'flights' ? 'b' : 'span');
      el.className = `${style} show`;
      el.textContent = text;
      group.append(el);
      layer.append(group);
    }
    for (const el of layer.querySelectorAll<HTMLElement>('.combo-call')) el.style.cssText = 'left: 50%; top: 40%';
    UI.drawCall(start, CALL_IN, false);
    UI.drawCall(pay, COMBO_COUNT_UP + 0.1, true);
    // The HUD as a combo runs, pays and lands on the score.
    const hud = this.ref('hud').cloneNode(true) as HTMLElement;
    for (const el of hud.querySelectorAll('[data-ref]')) el.removeAttribute('data-ref');
    hud.removeAttribute('data-ref');
    hud.classList.add('visible');
    hud.querySelector('.readout.combo')?.classList.add('live');
    hud.querySelector('.readout.score')?.classList.add('hit');
    hud.querySelector('.readout.score b')!.textContent = '0123456789';
    const pips = hud.querySelector('.combo-pips');
    if (pips) pips.innerHTML = '<i class="full"></i><i class="cashed"></i><i class="drained"></i>';
    layer.append(hud);
    this.root.append(layer);
    return new Promise((resolve) =>
      setTimeout(() => {
        layer.remove();
        resolve();
      }, PREWARM_TIME * 1000),
    );
  }

  /** The combo's last seconds: a big number in the middle of the screen for each, hotter over the last three. */
  comboCountdown(left: number): void {
    const el = this.ref('comboCount');
    el.textContent = String(left);
    el.classList.toggle('hot', left <= 3);
    this.replay(el);
  }

  private hideCount(): void {
    this.ref('comboCount').classList.remove('show');
    // The total replaces any per-brick points still floating behind it.
    for (const popup of this.popups) {
      if (popup.classList.contains('combo')) popup.classList.remove('show');
    }
  }

  /** Show the whole missed payout in place of the combo countdown. */
  lifeLost(missedPoints: number): void {
    this.clearCombo();
    if (missedPoints > 0) {
      const text = fmt.format(missedPoints);
      this.ref('lostPoints').textContent = text;
      if (!reducedMotion()) this.shards = scoreShards(text, missedPoints);
      this.dropAge = 0;
    }
    this.ref('banner').classList.remove('show');
    this.bannerTimer = 0;
    this.replayer.clear(); // nothing that was about to replay should come back after this
    this.ref('score').classList.remove('bump');
    this.ref('score').parentElement!.classList.remove('hit');
    this.scoreHit = 0;
  }

  private clearLoss(): void {
    this.dropAge = COMBO_DROP_TIME;
    this.ref('comboLoss').style.opacity = '';
    this.ref('lostLabel').style.opacity = '';
    this.ref('lostPoints').style.visibility = '';
    this.ref('shards').replaceChildren();
    this.shards = [];
  }

  /** Drops the combo's callouts and flying bonuses: the run they belong to is over, or the player left it. */
  private clearCombo(): void {
    this.replayer.clear();
    this.clearLoss();
    this.flights.clear();
    this.flying.clear();
    this.ref('flights').replaceChildren();
    this.endCall();
    this.hideCount();
  }

  private updateLoss(dt: number): void {
    this.dropAge += dt;
    if (this.dropAge >= COMBO_DROP_TIME) return this.clearLoss();
    const t = Math.max(0, (this.dropAge - COMBO_SHATTER_AT) / (COMBO_DROP_TIME - COMBO_SHATTER_AT));
    const calm = this.shards.length === 0;
    this.ref('comboLoss').style.opacity = String(Math.min(1, this.dropAge / COMBO_LOSS.fadeIn) * (calm ? 1 - t : 1));
    if (t === 0 || calm) return;
    const layer = this.ref('shards');
    if (!layer.hasChildNodes()) {
      this.ref('lostPoints').style.visibility = 'hidden';
      layer.append(...this.shards.map(({ el }) => el));
    }
    this.ref('lostLabel').style.opacity = String(Math.max(0, 1 - t * 5));
    fallShards(this.shards, t);
  }

  /** The combo's callouts and flying bonuses, on the HUD's clock: a pause holds them, and quitting clears them. */
  private updateCombo(dt: number): void {
    this.advanceCall(dt);
    if (this.dropAge < COMBO_DROP_TIME) this.updateLoss(dt);
    if (this.scoreHit > 0) {
      this.scoreHit = Math.max(0, this.scoreHit - dt);
      if (this.scoreHit === 0) this.ref('score').parentElement!.classList.remove('hit');
    }
    const { launched, landed } = this.flights.advance(dt);
    for (const flight of launched) if (!landed.includes(flight)) this.launch(flight);
    for (const [flight, view] of this.flying) {
      if (landed.includes(flight)) {
        for (const el of view.els) el.remove();
        this.flying.delete(flight);
        continue;
      }
      const { to } = view;
      const progress = this.flights.progress(flight);
      view.els.forEach((el, i) => {
        const k = Math.max(0, progress - FLIGHT_TRAIL[i].lag);
        // Dips back a touch, then shoots up, shrinking to the score's size.
        const along = 2.4 * k * k * k - 1.4 * k * k;
        const x = view.x + (to.x - view.x) * along;
        const y = view.y + (to.y - view.y) * along;
        const scale = 1 + (view.shrink - 1) * k * k;
        el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale}, ${scale * (1 + 0.5 * k * k)})`;
      });
    }
    if (landed.length > 0) {
      this.replayer.replay(this.ref('score').parentElement!, 'hit');
      this.scoreHit = SCORE_HIT_TIME;
      this.callbacks.onScoreFlight('land');
    }
  }

  /** A bonus has been read: its number lifts out of the callout, in the same place and size, to fly. */
  private launch(flight: ScoreFlight): void {
    const from = this.ref('comboCallMult');
    const at = this.placeOf(from);
    const size = parseFloat(getComputedStyle(from).fontSize);
    const els = FLIGHT_TRAIL.map(({ opacity }) => {
      const el = document.createElement('b');
      el.textContent = `+${fmt.format(flight.points)}`;
      el.style.fontSize = `${size}px`;
      el.style.opacity = String(opacity);
      return el;
    });
    for (const el of els) this.ref('flights').prepend(el); // the trail under the number itself
    this.flying.set(flight, { els, ...at, to: this.placeOf(this.ref('score')), shrink: 46 / size });
    this.ref('comboCall').classList.add('launched');
    this.callbacks.onScoreFlight('launch');
  }

  /** Where an element's centre is in the overlay's own 1920 x 1080 pixels. */
  private placeOf(el: HTMLElement): { x: number; y: number } {
    const all = this.root.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const scale = all.width / this.root.offsetWidth;
    return { x: (r.left + r.width / 2 - all.left) / scale, y: (r.top + r.height / 2 - all.top) / scale };
  }

  /** Puts an overlay at a screen point. */
  private place(el: HTMLElement, ndcX: number, ndcY: number): void {
    el.style.left = `${(ndcX * 0.5 + 0.5) * 100}%`;
    el.style.top = `${(-ndcY * 0.5 + 0.5) * 100}%`;
  }

  /** Restarts an overlay's CSS animation, placing it at a screen point first when given one. */
  private replay(el: HTMLElement, ndcX?: number, ndcY?: number): void {
    if (ndcX !== undefined && ndcY !== undefined) this.place(el, ndcX, ndcY);
    this.replayer.replay(el);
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

  /**
   * Frame-time readout: average and worst interval between frames, and the average main-thread work
   * (simulation + rendering) per frame, all in milliseconds. Turns orange when a frame took over 25 ms.
   */
  /** The in-game HUD, for debug overlays (app/debug/) to add themselves to: shown and hidden with it. */
  get hud(): HTMLElement {
    return this.ref('hud');
  }

  /**
   * Adds a checkbox to a debug section at the bottom of the settings screen (shown once it has one), for debug
   * tools (app/debug/) to offer their own switches without the settings knowing about them.
   */
  addDebugSetting(label: string, checked: boolean, onChange: (on: boolean) => void): void {
    const section = this.ref('debugSettings');
    const row = document.createElement('label');
    row.className = 'check';
    row.textContent = `${label} `;
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = checked;
    box.addEventListener('input', () => onChange(box.checked));
    row.append(box);
    section.append(row);
    section.style.display = '';
  }

  update(dt: number, world: World, best: number): void {
    this.replayer.flush();
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.ref('banner').classList.remove('show');
    }

    if (world.score < this.lastScore) this.clearCombo(); // a new game
    this.lastScore = world.score;
    this.updateCombo(dt);

    const s = this.shown;
    // The score to show: a combo's bonus joins it as it lands.
    const points = world.score - this.flights.held;
    if (points !== s.score) {
      if (points > s.score && s.score >= 0 && this.scoreHit === 0 && world.phase !== 'respawn') {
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
      // The slot that just changed plays its moment: a life lost drains with a flash, a life gained fills in.
      const before = s.lives;
      s.lives = world.lives;
      s.slots = slots;
      let html = '';
      for (let i = 0; i < slots; i++) {
        const full = i < world.lives;
        const moment = before < 0 ? '' : full && i >= before ? ' gained' : !full && i < before ? ' drained' : '';
        html += `<i class="${full ? 'full' : 'lost'}${moment}"></i>`;
      }
      this.ref('lives').innerHTML = html;
    }
    const seconds = Math.floor(world.levelTime);
    if (seconds !== s.seconds) {
      s.seconds = seconds;
      this.ref('levelTime').textContent = clock(seconds);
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
