import { COMBO } from '../gameplay/config';

/** The overlay's markup: the HUD, the combo's callouts, the banner, the popups' layer and every screen. Elements the
 * code reaches for are named by `data-ref` (see uiRefs.ts), screens by `data-screen`. */
export const TEMPLATE = /* html */ `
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
      <div class="readout lives"><label>Lives</label><span class="pips" data-ref="lives"></span></div>
    </div>
    <div class="readout score"><label>Score</label><b data-ref="score">0</b></div>
    <div class="bay right">
      <div class="readout combo" data-ref="combo"><label>Combo</label><span class="pips combo-pips" data-ref="comboPips"></span></div>
      <i class="divider"></i>
      <div class="readout time" data-ref="timeReadout"><label>Time</label><b data-ref="levelTime">0:00</b></div>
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
    <!-- The way on comes first and largest: Continue once there is a saved game, New game until then. -->
    <button class="btn lead" data-nav="continue" data-ref="menuContinue" hidden>Continue<small data-ref="continueInfo"></small></button>
    <button class="btn lead" data-nav="newgame" data-ref="menuNew">New game</button>
    <button class="btn" data-nav="load" data-ref="menuLoad" hidden>Load game</button>
    <button class="btn" data-nav="howto">How to play</button>
    <button class="btn" data-nav="settings">Settings</button>
  </nav>
</section>

<section class="screen panel" data-screen="newgame">
  <h2>New game</h2>
  <form class="form name-form" data-ref="newGameForm" autocomplete="off">
    <label for="playerName">Enter your name</label>
    <input type="text" id="playerName" data-ref="playerName" spellcheck="false" autocomplete="off" aria-describedby="nameHint">
    <p id="nameHint" data-ref="nameHint" aria-live="polite"></p>
    <p class="first-world">First world <b data-ref="newGameWorld"></b></p>
    <button class="btn lead" type="submit" data-nav="start" data-ref="newGameStart" disabled>Start</button>
  </form>
  <nav><button class="btn quiet" data-nav="back">Back</button></nav>
</section>

<section class="screen panel" data-screen="load">
  <h2>Load game</h2>
  <ol class="saves" data-ref="saveList"></ol>
  <p class="ask" data-ref="noSaves">No saved games</p>
  <nav><button class="btn" data-nav="back">Back</button></nav>
</section>

<section class="screen panel" data-screen="confirm" role="alertdialog" aria-labelledby="confirmTitle" aria-describedby="confirmText">
  <h2 id="confirmTitle" data-ref="confirmTitle"></h2>
  <p class="ask" id="confirmText" data-ref="confirmText"></p>
  <nav>
    <div class="answers" data-ref="confirmAnswers"></div>
    <button class="btn" data-nav="back" data-ref="confirmCancel">Cancel</button>
  </nav>
</section>

<section class="screen panel" data-screen="howto">
  <h2>How to play</h2>
  <div class="cols">
    <div>
      <h3>Campaign</h3>
      <p>Clear every level of a world to reach the next. After each level you can save your game, then pick it up again with Continue or Load game. If you lose your last life, go back to your last save or restart the world.</p>
      <h3>Controls</h3>
      <ul class="keys">
        <li><kbd>Mouse</kbd> / <kbd>Touch</kbd> move the paddle</li>
        <li><kbd>A</kbd> <kbd>D</kbd> or <kbd>&larr;</kbd> <kbd>&rarr;</kbd> move with keyboard</li>
        <li><kbd>Click</kbd> / <kbd>Space</kbd> launch &amp; release</li>
        <li><kbd>P</kbd> / <kbd>Esc</kbd> pause &nbsp; <kbd>M</kbd> mute</li>
      </ul>
      <h3>Bricks</h3>
      <ul class="legend">
        <li><i style="--c:linear-gradient(135deg,#ff2a3a,#ffd21f 33%,#2fd45a 50%,#2f84ff 67%,#b44cff)"></i>Glass &mdash; one hit</li>
        <li><i class="ceramic"></i>Ceramic &mdash; two hits, terracotta or sandstone</li>
        <li><i class="armoured"></i>Armoured &mdash; three hits, one per dimple</li>
        <li><i style="--c:#4a525f"></i>Steel &mdash; only explosions break it</li>
        <li><i style="--c:#ff3a0c"></i>Explosive &mdash; chain explosions</li>
        <li><i style="--c:#ffa51f"></i>Prism &mdash; Refrakt: shatters all but Steel</li>
        <li><i style="--c:#a58cff;opacity:.6"></i>Phase &mdash; flickers in and out</li>
      </ul>
    </div>
    <div>
      <h3>Scoring</h3>
      <p>Break ${COMBO.start} bricks to start a combo. Cracking a brick keeps your progress. A return without brick damage or losing the last ball resets it. Keep a ball in play for ${COMBO.seconds} seconds to earn ${COMBO.bonus} points plus the value of the bricks you break during the combo. Each completed combo raises the multiplier on those bricks (x1, x2, x3 and up). Lose a life early and you lose the entire combo bonus. You keep your regular brick points. After a payout, return the ball to start counting again. Clears pay more for every second left on the clock, and with no life lost.</p>
      <h3>Time</h3>
      <p>Clear each level before its clock runs out. It only runs while a ball is in play. Lose the last ball and you lose a life, then play on with a new one. At 0:00 you also lose a life. Then retry the level from the start, losing the points you scored on it, or spend another life to continue where you were, with 10 to 30 more seconds (more on later levels). On your last life you can only retry.</p>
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

<!--
  The level stays in full view; the top bar's console, turned over, rises at the foot of the screen in the paddle's
  place. The power-ups in the side bays, and Start in the raised centre bay under a pip for each pick. (The way out is
  the top bar's pause button.)
-->
<section class="screen loadout" data-screen="loadout" aria-label="Choose power-ups">
  <div class="dock">
    <p class="loadout-tip" data-ref="loadoutTip" aria-live="polite"></p>
    <div class="dock-glass"></div>
    <svg class="dock-art" viewBox="0 0 1920 152" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="dockPanel" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stop-color="#04070e" stop-opacity="0.8"/>
          <stop offset="1" stop-color="#08111f" stop-opacity="0.5"/>
        </linearGradient>
      </defs>
      <path d="M0 54 H86 L108 36 H792 L814 18 H1106 L1128 36 H1812 L1834 54 H1920 V152 H0 Z" fill="url(#dockPanel)"/>
      <path d="M0 54 H86 L108 36 H792 L814 18 H1106 L1128 36 H1812 L1834 54 H1920" fill="none" stroke="url(#hudEdge)" stroke-width="4" filter="url(#hudBloom)"/>
      <path d="M0 54 H86 L108 36 H792 L814 18 H1106 L1128 36 H1812 L1834 54 H1920" fill="none" stroke="url(#hudEdge)" stroke-width="1.25"/>
      <path d="M86 54 L108 36 M792 36 L814 18 M1106 18 L1128 36 M1812 36 L1834 54" stroke="#cfeeff" stroke-opacity="0.75" stroke-width="1.5" stroke-linecap="round"/>
      <g class="dock-sill">
        <path d="M834 18 H1086" stroke="url(#hudSill)" stroke-width="8" filter="url(#hudBloom)" opacity="0.85"/>
        <path d="M814 18 H1106" stroke="url(#hudSill)" stroke-width="2.5"/>
      </g>
    </svg>
    <div data-ref="loadoutGrid">
      <div class="dock-bay left" role="group" aria-label="Paddle and ball" data-ref="loadoutLeft"></div>
      <div class="dock-centre">
        <span class="pips" data-ref="loadoutPips" aria-hidden="true"></span>
        <button class="btn" data-ref="loadoutStart" data-loadout="start" disabled>Start</button>
      </div>
      <div class="dock-bay right" role="group" aria-label="Attack and time" data-ref="loadoutRight"></div>
    </div>
  </div>
</section>

<section class="screen panel" data-screen="pause">
  <h2>Paused</h2>
  <p class="hiscore">Best <b data-ref="pauseBest">0</b></p>
  <nav>
    <button class="btn" data-action="resume">Resume</button>
    <button class="btn" data-action="save" hidden>Save game</button>
    <button class="btn" data-nav="howto">How to play</button>
    <button class="btn" data-nav="settings">Settings</button>
    <button class="btn" data-nav="restart" data-ref="pauseRestart">Restart world</button>
    <button class="btn" data-action="menu">Quit to menu</button>
  </nav>
  <p class="ask" data-ref="pauseSaveNote"></p>
</section>

<section class="screen life-lost" data-screen="lifelost" data-ref="lossScreen" aria-labelledby="lossReason">
  <h2 class="bad" id="lossReason" data-ref="lossReason"></h2>
  <!-- When the time ran out, two ways on side by side, each under what it costs: a life, or the score. -->
  <div class="loss-body">
    <div class="pips lives-left" data-ref="livesLeft" role="img"></div>
    <b class="loss-score" data-ref="lossScore"></b>
    <nav>
      <button class="btn" data-action="nextBall" data-ref="nextBall"></button>
      <button class="btn" data-action="restartLevel" data-ref="lossRetry">Restart level</button>
      <button class="btn quiet" data-action="menu">Quit</button>
    </nav>
  </div>
</section>

<section class="screen rewards" data-screen="rewards" aria-label="Level clear">
  <!--
    A console panel in the HUD's language: chamfered smoked glass with a lit cyan edge (its bloom, and a glint that
    runs along it), and a raised bay at the foot where the total sits, as the score does in the top bar.
  -->
  <div class="rw-card" data-ref="rwCard">
    <div class="rw-glass" data-ref="rwGlass" aria-hidden="true">
    </div>
    <svg class="rw-art" data-ref="rwArt" aria-hidden="true"></svg>
    <ol class="rw-rows" data-ref="rwRows"></ol>
    <div class="rw-total" data-ref="rwTotalBox">
      <i class="rw-burst" aria-hidden="true"></i>
      <span class="rw-sparks" data-ref="rwSparks" aria-hidden="true"></span>
      <label>Total</label>
      <b data-ref="rwTotal">0</b>
      <em class="rw-stamp" data-ref="rwBest">Best time</em>
    </div>
  </div>
  <div class="rw-actions" data-row>
    <button class="btn rw-save" data-action="save" hidden>Save game</button>
    <button class="btn rw-continue" data-action="continue" data-ref="rwContinue">Skip</button>
  </div>
</section>

<section class="screen panel" data-screen="gameover">
  <h2 class="bad">Signal lost</h2>
  <div class="result" data-ref="resultOver"></div>
  <nav>
    <button class="btn lead" data-action="loadLast" data-ref="overLoad" hidden>Load last save<small data-ref="overLoadInfo"></small></button>
    <button class="btn" data-action="restart" data-ref="overRestart">Try again</button>
    <button class="btn" data-action="menu">Main menu</button>
  </nav>
</section>

<section class="screen panel" data-screen="victory">
  <h2 class="good">Spectrum restored</h2>
  <p class="tagline" data-ref="winTagline"></p>
  <div class="result" data-ref="resultWin"></div>
  <nav>
    <button class="btn lead" data-action="nextWorld" data-ref="winNext" hidden>Next world<small data-ref="winNextName"></small></button>
    <button class="btn" data-action="save" hidden>Save game</button>
    <button class="btn" data-action="restart" data-ref="winRestart">Play again</button>
    <button class="btn" data-action="menu">Main menu</button>
  </nav>
</section>

<div class="fatal" data-ref="fatal"></div>
`;
