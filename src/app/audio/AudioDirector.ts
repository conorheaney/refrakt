import type { EventBus } from '../../engine/core/EventBus';
import type { GameEvents } from '../../gameplay/events';
import type { AudioEngine } from '../../engine/audio/AudioEngine';
import type { World } from '../../gameplay/World';
import { HAZARD_SOUNDS, type HazardSound, type SoundKit } from '../../gameplay/hazards/hazardSounds';
import type { RewardCue } from '../rewards';
import {
  comboBreakCue,
  comboCountdownCue,
  comboHeldCue,
  comboHitCue,
  comboPayoutCue,
  comboStartCue,
} from './cues/combo';
import { now, panOf } from './cues/kit';
import { ballLostCue, gameOverCue, lifeLostCue, respawnCue } from './cues/loss';
import {
  brickCue,
  clickCue,
  explosionCue,
  laserCue,
  launchCue,
  levelClearedCue,
  paddleCue,
  powerExpiredCue,
  powerUpCue,
  powerWarningCue,
  shieldCue,
  splitCue,
  wallCue,
} from './cues/play';
import { refraktBurstCue, refraktEndCue, refraktStartCue } from './cues/refrakt';
import { rewardCue, scoreFlightCue } from './cues/rewards';
import { Music } from './Music';

/** Share of the ambience volume that plays while the game is paused, so the pause screen is calm. */
const PAUSE_AMBIENCE = 0.3;
/** Level of the crystal hum under an active Refrakt. */
const REFRAKT_HUM = 0.32;

/**
 * The announcer's lines: how loud, how long after the sound they are over (seconds; the combo's waits for its stab
 * to be heard first) and how long each takes to say.
 */
const VOICE = {
  comboVoice: { vol: 0.8, delay: 0.3, length: 0.9 },
  refraktVoice: { vol: 1, delay: 0.08, length: 1.25 },
} as const;

/**
 * Maps simulation events to sound. The sounds themselves are plain functions by moment (cues/: play, combo, loss,
 * refrakt, rewards); this decides when each may play (only while `enabled`, some at most so often) and keeps what
 * lasts between them: Refrakt's hum, the announcer's turn, the streak of shattered bricks, the payout still ringing.
 * Each hazard's sound is its own, beside it (HAZARD_SOUNDS, gameplay/hazards/hazardSounds.ts), made here and handed
 * this director's rate limit and silence (its SoundKit); the ambience's is its own too (gameplay/ambience/), heard
 * only while `enabled`.
 */
export class AudioDirector {
  private on = true;
  /** Refrakt is running (its hum should be playing unless sound is off or the game is paused). */
  private refraktOn = false;
  private hushed = false;
  /** When (audio time) the announcer will have finished speaking. */
  private voiceFreeAt = 0;
  /** Hold a simultaneous level-clear fanfare until the payout chord has landed. */
  private payoutFreeAt = 0;
  /** Bricks shattered in this Refrakt so far: each chimes one step higher. */
  private refraktStreak = 0;
  private readonly lastPlayed = new Map<string, number>();

  /** Each kind of hazard's sound (all bound, whichever world is played: each only hears its own hazard's events). */
  readonly hazards: { readonly [K in keyof typeof HAZARD_SOUNDS]: InstanceType<(typeof HAZARD_SOUNDS)[K]> };

  /** Disabled during attract mode so the menu stays calm (this also quiets the ambience). */
  get enabled(): boolean {
    return this.on;
  }

  set enabled(value: boolean) {
    this.on = value;
    this.applyRefraktHum(1);
    for (const sound of Object.values(this.hazards) as HazardSound[]) sound.refresh?.(1);
  }

  constructor(
    private readonly audio: AudioEngine,
    events: EventBus<GameEvents>,
    music = new Music(audio),
  ) {
    /** `cue` sounds for `name` while enabled. */
    const on = <K extends keyof GameEvents>(name: K, cue: (payload: GameEvents[K]) => void): void => {
      events.on(name, (payload) => {
        if (this.on) cue(payload);
      });
    };
    /** ...and at most once every `minInterval` seconds of `key`, so simultaneous events never stack into a wall. */
    const gated = <K extends keyof GameEvents>(
      name: K,
      key: string,
      minInterval: number,
      cue: (payload: GameEvents[K]) => void,
    ): void => {
      events.on(name, (payload) => {
        if (this.gate(key, minInterval)) cue(payload);
      });
    };

    gated('ballLaunched', 'launch', 0.05, ({ x }) => launchCue(audio, x));
    gated('ballWall', 'wall', 0.03, ({ x }) => wallCue(audio, x));
    gated('ballPaddle', 'paddle', 0.03, ({ x, caught }) => paddleCue(audio, x, caught));
    gated('brickHit', 'brick', 0.025, ({ x }) => brickCue(audio, x));
    gated('brickDestroyed', 'brick', 0.025, ({ brick }) => brickCue(audio, brick.x));
    gated('explosion', 'boom', 0.04, ({ x }) => explosionCue(audio, x));
    gated('ballsSplit', 'split', 0.05, ({ x }) => splitCue(audio, x));
    gated('laserFired', 'laser', 0.05, ({ x }) => laserCue(audio, x));
    on('powerUpCollected', ({ x }) => powerUpCue(audio, x));
    on('powerUpWarning', ({ left, x }) => powerWarningCue(audio, left, x));
    on('powerUpExpired', ({ x }) => powerExpiredCue(audio, x));
    on('shieldHit', ({ x, charges }) => shieldCue(audio, x, charges));
    on('levelCleared', () => levelClearedCue(audio, Math.max(now(audio), this.payoutFreeAt)));

    gated('comboHeld', 'comboHeld', 0.12, ({ x }) => comboHeldCue(audio, x));
    on('comboStarted', ({ x }) => {
      this.announce('comboVoice');
      comboStartCue(audio, x);
    });
    gated('comboHit', 'comboHit', 0.075, ({ bricks, x }) => comboHitCue(audio, bricks, x));
    on('comboCountdown', ({ left }) => comboCountdownCue(audio, left));
    on('comboCompleted', ({ bricks }) => {
      this.payoutFreeAt = comboPayoutCue(audio, bricks);
    });
    on('comboEnded', ({ x }) => comboBreakCue(audio, music, x));

    on('refraktStarted', ({ x }) => {
      this.refraktStreak = 0;
      refraktStartCue(audio, x);
      this.announce('refraktVoice');
      this.setRefraktHum(true);
    });
    gated('refraktBurst', 'refrakt', 0.045, ({ x }) => refraktBurstCue(audio, this.refraktStreak++, x));
    events.on('refraktEnded', ({ cut }) => {
      this.setRefraktHum(false, cut ? 0.4 : 1.6);
      if (!cut && this.on) refraktEndCue(audio);
    });

    events.on('ballLost', ({ x, remaining }) => {
      const spare = remaining > 0;
      if (this.gate(spare ? 'spare' : 'lastBall', 0.08)) ballLostCue(audio, spare, x);
    });
    on('lifeLost', ({ lives }) => lifeLostCue(audio, music, lives));
    on('ballRespawned', ({ x }) => respawnCue(audio, x));
    on('gameOver', () => gameOverCue(audio, music));

    const kit: SoundKit = {
      audio,
      enabled: () => this.on,
      hushed: () => this.hushed,
      gate: (key, minInterval) => this.gate(key, minInterval),
      pan: panOf,
    };
    for (const type of Object.values(HAZARD_SOUNDS)) audio.addSamples(type.samples);
    this.hazards = {
      snakes: new HAZARD_SOUNDS.snakes(kit, events),
      icicles: new HAZARD_SOUNDS.icicles(kit, events),
      scarabs: new HAZARD_SOUNDS.scarabs(kit, events),
      wisps: new HAZARD_SOUNDS.wisps(kit),
      wormholes: new HAZARD_SOUNDS.wormholes(kit, events),
      kraken: new HAZARD_SOUNDS.kraken(kit, events),
    };
  }

  /** While paused the Refrakt hum stops and the ambience (rain, snow, dust, fog) drops to PAUSE_AMBIENCE. */
  setPaused(paused: boolean): void {
    this.hushed = paused;
    this.applyRefraktHum(0.3);
    for (const sound of Object.values(this.hazards) as HazardSound[]) sound.refresh?.(0.3);
    this.audio.setAmbienceDuck(paused ? PAUSE_AMBIENCE : 1);
  }

  /** Every frame: sound that follows a hazard as it is (the wisps' whispers). */
  frame(world: World): void {
    for (const sound of Object.values(this.hazards) as HazardSound[]) sound.frame?.(world);
  }

  /** A combo's bonus taking off for the HUD's score, and landing on it (cues/rewards.ts: scoreFlightCue). */
  scoreFlight(moment: 'launch' | 'land'): void {
    if (this.on) scoreFlightCue(this.audio, moment);
  }

  /** A moment in the rewards screen's count (cues/rewards.ts: rewardCue); its coins at most every 20 ms. */
  rewardCue(cue: RewardCue): void {
    if (this.on) rewardCue(this.audio, cue, () => this.gate('rewardTick', 0.02));
  }

  uiClick(): void {
    clickCue(this.audio);
  }

  private setRefraktHum(on: boolean, fade = 1.2): void {
    this.refraktOn = on;
    this.applyRefraktHum(fade);
  }

  private applyRefraktHum(fade: number): void {
    const level = this.refraktOn && this.on && !this.hushed ? REFRAKT_HUM : 0;
    this.audio.setLoop('refraktHum', level, fade, 'sfx');
  }

  /**
   * The announcer speaks, a moment into the sound it is over (VOICE); one line at a time, so the prism that also
   * starts a combo has both said in turn.
   */
  private announce(line: keyof typeof VOICE): void {
    const { vol, delay, length } = VOICE[line];
    const when = Math.max(now(this.audio) + delay, this.voiceFreeAt);
    if (this.audio.sample(line, { vol, when })) this.voiceFreeAt = when + length;
  }

  /** Per-sound rate limit so simultaneous events never stack into a wall of noise. */
  private gate(key: string, minInterval: number): boolean {
    if (!this.enabled) return false;
    const ctx = this.audio.context;
    if (!ctx) return false;
    const now = ctx.currentTime;
    const last = this.lastPlayed.get(key) ?? -1;
    if (now - last < minInterval) return false;
    this.lastPlayed.set(key, now);
    return true;
  }
}
