import { lossTime } from './config';

/**
 * The timelines of the game's big moments: a combo starting, paying out and being lost, and a life being lost. Each
 * is played by several parts at once (the time effects, the HUD's callouts, the light, the sound, the stylesheet),
 * so every duration they must agree on lives here, once, in seconds (review 005 S2). How they relate is pinned by
 * tests/moments.test.ts.
 *
 * Which clock runs each part:
 * - the time effects (hit-stop, slow motion) set the game's clock;
 * - the light (ComboFx, LossFx, the ball's ring) runs on the effects' clock, which keeps going through a hit-stop;
 * - the HUD's callouts and flights run on the HUD's clock: real time, held while paused;
 * - the sound is scheduled ahead on the audio clock, which a pause does not hold: the music plays on, quieter, under
 *   the pause screen, so a cue already scheduled (a payout's count-up, a shatter) plays out even if the pause comes
 *   before the picture gets there.
 */

/** A combo starts: play holds still while the player finds the ball, then eases back up to speed. */
export const COMBO_START = {
  /** Play holds still (hit-stop). */
  hold: 0.5,
  /** ...then runs slow, for this long, as it eases back up. */
  slowMo: { scale: 0.45, seconds: 0.3 },
  /** The gold ring closes in on each ball from `from` times its size; it must be closed before play resumes. */
  ring: { from: 7, close: 0.45 },
  /** The pale rays fade in this long before the hold ends, so the light is already moving as play resumes. */
  raysLead: 0.08,
  /** The rising glass notes land this far apart, the last as play resumes. */
  glassStep: 0.07,
  /** The brass stab comes this long after the first hit. */
  stab: 0.08,
  /** The callout slams in over this long... */
  callIn: 0.15,
  /** ...holds until this long after it started, then fades out by `callEnd`. */
  callHold: 1,
  callEnd: 1.2,
} as const;

/** A combo pays out: its total counts up, lands with a hit, is read, then flies up to the score. */
export const COMBO_PAYOUT = {
  /** The total counts up over this long, then lands: its number, light and sound share it. */
  countUp: 0.34,
  /** Play holds still this long as the total lands (`countUp` after the payout): the hit's one frozen beat. */
  impact: 0.07,
  /** The landed number punches in from over its size and settles, over this long. */
  punch: 0.5,
  /** The payout can be read in its callout until this long after it started; then it lifts out to fly... */
  read: 1.1,
  /** ...while its callout fades over this long. */
  callFade: 0.2,
  /** Seconds the bonus takes to fly up to the score. */
  flight: 0.42,
  /** The score's kick as a bonus lands (hud-hit in app/hud/hud.css, as --score-hit). */
  scoreHit: 0.55,
} as const;

/** The last ball is lost with a combo running: the payout it would have made shows, shatters and falls. */
export const COMBO_LOSS = {
  /** The missed payout fades in over this long... */
  fadeIn: lossTime(0.14),
  /** ...can be read until it shatters, this long after the ball went... */
  shatterAt: lossTime(0.96),
  /** ...and its glass has fallen away this long after the ball went. Game over waits for it. */
  drop: lossTime(1.64),
  /** The combo's slots drain over this long (combo-pip-drain in app/hud/hud.css, as --combo-break). */
  slotsDrain: lossTime(0.42),
} as const;

/** Refrakt begins: play freezes for its light show (REFRAKT.freeze), then runs slow as it eases back up. */
export const REFRAKT_START = {
  slowMo: { scale: 0.45, seconds: 0.5 },
} as const;

/** A wormhole opens in a ball's path: play runs slow for a moment as the ball is drawn in. */
export const WORMHOLE_STRIKE = {
  slowMo: { scale: 0.4, seconds: 0.3 },
} as const;

/** A life is lost: play slows and the screen dims as the last ball goes; the light returns as the next ball forms. */
export const LIFE_LOST = {
  /** Play runs slow, for this long, as the ball goes. */
  slowMo: { scale: 0.3, seconds: lossTime(0.55) },
  /** The screen dims and drains of colour over this long... */
  dimIn: lossTime(0.42),
  /** ...stays dark, held on the life-lost screen with this long still to go before the next ball... */
  hold: lossTime(0.52),
  /** (for this long after a lost ball, while the lost life flashes and falls away (screens.css); for the player to choose if the time ran out) */
  ballLostHold: 2.9,
  /** ...and relights over this long, ending as the next ball is ready... */
  relight: lossTime(0.46),
  /** ...or, at game over, ends this long after the ball went. */
  gameOverRelight: lossTime(1.8),
  /** The new ball forms in a flash of light over the last this-long of the wait for it. */
  formBall: lossTime(0.42),
  /** The lost life's slot drains over this long (pip-drain in app/hud/hud.css, as --life-drain). */
  slotDrain: lossTime(0.7),
} as const;
