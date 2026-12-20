import { FIELD, lossTime, POWER_WARN } from '../../gameplay/config';
import { COMBO_LOSS, COMBO_PAYOUT, COMBO_START } from '../../gameplay/moments';
import type { EventBus } from '../../engine/core/EventBus';
import type { GameEvents } from '../../gameplay/events';
import type { AudioEngine } from '../../engine/audio/AudioEngine';
import type { World } from '../../gameplay/World';
import { HAZARD_SOUNDS, type HazardSound, type SoundKit } from '../../gameplay/hazards/hazardSounds';
import type { RewardCue } from '../rewards';
import { Music } from './Music';

/** Share of the ambience volume that plays while the game is paused, so the pause screen is calm. */
const PAUSE_AMBIENCE = 0.3;

/** The note of a brick being struck (Hz): an A, so it sits inside the soundtrack's key. */
const BRICK_NOTE = 440;
/** Start on the soundtrack's grid, then stretch the phrase with the falling glass while keeping its pitch. */
function lossTiming(music: Music): { start: number; step: number } {
  const { start, step } = music.cueTiming(lossTime(0.06));
  return { start, step: lossTime(step) };
}
/** Sixteenths after impact. E–C–B–A, then down to the E below as the light returns. */
const LOSS_MELODY = [
  { freq: 659.3, offset: 0, vol: 0.164, pan: -0.25, length: 1.15 },
  { freq: 523.25, offset: 2, vol: 0.155, pan: 0.2, length: 1.08 },
  { freq: 493.88, offset: 4, vol: 0.14, pan: 0.12, length: 0.91 },
  { freq: BRICK_NOTE, offset: 5.5, vol: 0.153, pan: -0.18, length: 1.3 },
  { freq: 329.63, offset: 8, vol: 0.135, pan: 0.08, length: 1.65 },
] as const;
/** Refrakt's brighter colour: the major pentatonic, for its sparkles and its climbing shatter chimes. */
const MAJOR_PENTATONIC: readonly number[] = [0, 2, 4, 7, 9];
/** The chord that blooms when a prism breaks: A major add 9, spread over three octaves. */
const REFRAKT_CHORD: readonly number[] = [110, 164.8, 220, 277.2, 329.6, 493.9, 659.3];
/**
 * Semitones above G of the rewards glass ping for row `index`: up the C major pentatonic from G (G A C D E, then
 * G an octave up). The recording rings at G7, so rewardCue plays it from an octave down (G6) to as recorded.
 */
const REWARD_PING_SEMIS = (index: number): number => [0, 2, 5, 7, 9][index % 5] + 12 * Math.floor(index / 5);
/** Step `step` of the major pentatonic up from `base` Hz (5 steps an octave). */
const majorNote = (step: number, base: number): number =>
  base * Math.pow(2, (MAJOR_PENTATONIC[step % 5] + 12 * Math.floor(step / 5)) / 12);
/** Level of the crystal hum under an active Refrakt. */
const REFRAKT_HUM = 0.32;
/** Stereo position of a playfield x: +/-0.6 at the arena's walls (wider drawn areas are clamped to that). */
function panOf(x: number): number {
  return Math.max(-0.6, Math.min(0.6, (x / FIELD.halfWidth) * 0.6));
}

/** Seconds the combo's brass stab waits after its thud, for the hit to be heard on its own first. */
const STAB_DELAY = COMBO_START.stab;

/**
 * The announcer's lines: how loud, how long after the sound they are over (seconds; the combo's waits for its stab
 * to be heard first) and how long each takes to say.
 */
const VOICE = {
  comboVoice: { vol: 0.8, delay: 0.3, length: 0.9 },
  refraktVoice: { vol: 1, delay: 0.08, length: 1.25 },
} as const;

/**
 * Maps simulation events to synthesised sound effects. Each hazard's sound is its own, beside it (HAZARD_SOUNDS,
 * gameplay/hazards/hazardSounds.ts), made here and handed this director's rate limit and silence (its SoundKit); the
 * ambience's is its own too (gameplay/ambience/), heard only while `enabled`.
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

  /** Disabled during attract mode so the menu stays calm (this also quiets the ambience). */
  get enabled(): boolean {
    return this.on;
  }

  set enabled(value: boolean) {
    this.on = value;
    this.applyRefraktHum(1);
    for (const sound of Object.values(this.hazards) as HazardSound[]) sound.refresh?.(1);
  }

  /** While paused the Refrakt hum stops and the ambience (rain, snow, dust, fog) drops to PAUSE_AMBIENCE. */
  setPaused(paused: boolean): void {
    this.hushed = paused;
    this.applyRefraktHum(0.3);
    for (const sound of Object.values(this.hazards) as HazardSound[]) sound.refresh?.(0.3);
    this.audio.setAmbienceDuck(paused ? PAUSE_AMBIENCE : 1);
  }

  private setRefraktHum(on: boolean, fade = 1.2): void {
    this.refraktOn = on;
    this.applyRefraktHum(fade);
  }

  private applyRefraktHum(fade: number): void {
    const level = this.refraktOn && this.on && !this.hushed ? REFRAKT_HUM : 0;
    this.audio.setLoop('refraktHum', level, fade, 'sfx');
  }

  private readonly lastPlayed = new Map<string, number>();

  /** Each kind of hazard's sound (all bound, whichever world is played: each only hears its own hazard's events). */
  readonly hazards: { readonly [K in keyof typeof HAZARD_SOUNDS]: InstanceType<(typeof HAZARD_SOUNDS)[K]> };

  /** Every frame: sound that follows a hazard as it is (the wisps' whispers). */
  frame(world: World): void {
    for (const sound of Object.values(this.hazards) as HazardSound[]) sound.frame?.(world);
  }

  constructor(
    private readonly audio: AudioEngine,
    events: EventBus<GameEvents>,
    music = new Music(audio),
  ) {
    events.on('ballLaunched', ({ x }) => {
      if (this.gate('launch', 0.05))
        audio.tone({ freq: 320, endFreq: 720, dur: 0.14, vol: 0.2, type: 'triangle', pan: panOf(x) });
    });

    events.on('ballWall', ({ x }) => {
      if (this.gate('wall', 0.03))
        audio.tone({ freq: 260, endFreq: 200, dur: 0.07, vol: 0.34, type: 'triangle', pan: panOf(x) });
    });

    events.on('ballPaddle', ({ x, caught }) => {
      if (!this.gate('paddle', 0.03)) return;
      audio.tone({ freq: 190, endFreq: 110, dur: 0.13, vol: 0.46, pan: panOf(x) });
      audio.tone({ freq: caught ? 520 : 380, dur: 0.07, vol: 0.2, type: 'square', filter: 2000, pan: panOf(x) });
    });

    // Every brick a ball strikes sounds the same, whatever its kind or place, and whether it breaks or holds.
    events.on('brickHit', ({ x }) => this.brickStruck(x));
    events.on('brickDestroyed', ({ brick }) => this.brickStruck(brick.x));

    // A soft glass note just behind the paddle hit when a crack saved the lit pips.
    events.on('comboHeld', ({ x }) => {
      if (this.gate('comboHeld', 0.12)) this.glass(880, 0.07, (audio.context?.currentTime ?? 0) + 0.06, panOf(x));
    });

    // Let the impact land first, then a short brass stab and the announcer.
    events.on('comboStarted', ({ x }) => {
      if (!this.enabled) return;
      const t = audio.context?.currentTime ?? 0;
      this.announce('comboVoice');
      audio.duckMusic(0.45, 1.1);
      audio.sample('rewardThud', { vol: 0.8, rate: 0.76, pan: panOf(x) });
      audio.tone({ freq: 160, endFreq: 42, dur: 0.45, vol: 0.5 });
      audio.noise({ dur: 0.16, vol: 0.22, filterType: 'highpass', filter: 1800, endFilter: 9000, pan: panOf(x) * 0.5 });
      // D major with the 9th, an octave stack, two saws a voice spread across the field.
      [146.8, 220, 293.7, 370, 440, 659.3].forEach((f, i) => {
        for (const detune of [0.995, 1.005]) {
          audio.swell({
            source: 'sawtooth',
            freq: f * detune,
            filter: 1400,
            endFilter: 4200,
            q: 2,
            vol: 0.052,
            attack: 0.015,
            hold: 0.16,
            release: 0.65,
            pan: (i % 2 === 0 ? -0.5 : 0.5) * (detune < 1 ? 1 : 0.4),
            when: t + STAB_DELAY,
          });
        }
      });
      // The glass pickup follows the closing ring back into play.
      [440, 659.3, 880].forEach((freq, i) =>
        this.glass(freq, 0.13, t + COMBO_START.hold - (2 - i) * COMBO_START.glassStep, panOf(x) * (1 - i / 2)),
      );
    });

    // Let the brick attack through first. One pitched reply per volley, even for an entire explosion.
    events.on('comboHit', ({ bricks, x }) => {
      if (!this.gate('comboHit', 0.075)) return;
      const step = bricks <= 10 ? bricks : 6 + ((bricks - 1) % 5);
      this.glass(majorNote(step, BRICK_NOTE), 0.15, (audio.context?.currentTime ?? 0) + 0.035, panOf(x));
    });

    // The final three beats have a low double tap under the climbing bell.
    events.on('comboCountdown', ({ left }) => {
      if (!this.enabled) return;
      const t = audio.context?.currentTime ?? 0;
      const freq = majorNote(Math.max(3, 8 - left), BRICK_NOTE);
      audio.duckMusic(0.74, 0.16);
      this.glass(freq, left <= 3 ? 0.24 : 0.18, t, 0);
      audio.tone({ freq: 155, endFreq: 62, dur: 0.15, vol: 0.26 });
      if (left <= 3) audio.tone({ freq: 120, endFreq: 55, dur: 0.14, vol: 0.18, when: t + 0.09 + left * 0.035 });
    });

    // The count accelerates into an A major landing. Reserve the biggest roll for long runs.
    events.on('comboCompleted', ({ bricks }) => {
      if (!this.enabled) return;
      const t = audio.context?.currentTime ?? 0;
      const land = t + COMBO_PAYOUT.countUp;
      this.payoutFreeAt = land + 0.24;
      const size = 0.6 + 0.4 * Math.min(1, bricks / 12);
      audio.duckMusic(0.45, COMBO_PAYOUT.countUp + 1.2);
      audio.muffleMusic(450, COMBO_PAYOUT.countUp, 0.15);
      const ticks = 4 + Math.min(5, Math.floor(bricks / 2));
      for (let i = 0; i < ticks; i++) {
        const k = i / ticks;
        const when = t + COMBO_PAYOUT.countUp * (1 - (1 - k) ** 1.4);
        const pan = (i % 2 ? 0.55 : -0.55) * (1 - k);
        if (!audio.sample('rewardTick', { vol: 0.27, rate: majorNote(i, 1), when, pan }))
          audio.tone({ freq: majorNote(i, 440), dur: 0.15, vol: 0.09, when, pan });
      }
      audio.sample('rewardTotal', { vol: 0.62 * size, when: land });
      audio.sample('rewardThud', { vol: 0.7 * size, rate: 0.75, when: land });
      [880, 1108.7, 1318.5, 1760].forEach((freq, i) =>
        this.glass(freq, 0.16 * size, land + i * 0.055, i % 2 ? 0.35 : -0.35),
      );
      [110, 164.8, 220, 277.2, 329.6, 440].forEach((freq, i) =>
        audio.swell({
          source: 'sawtooth',
          freq,
          filter: 500,
          endFilter: 5500,
          q: 1.6,
          vol: 0.034 * size,
          attack: 0.015,
          hold: 0.35,
          release: 1.3,
          pan: i % 2 === 0 ? -0.45 : 0.45,
          when: land,
        }),
      );
    });

    // A broken combo doubles the first two notes in glass, an octave up at the point of loss.
    events.on('comboEnded', ({ x }) => {
      if (!this.enabled) return;
      const { start, step } = lossTiming(music);
      for (const { freq, offset } of LOSS_MELODY.slice(0, 2)) {
        this.glass(freq * 2, offset === 0 ? 0.075 : 0.06, start + offset * step, panOf(x));
      }
      const when = (audio.context?.currentTime ?? 0) + COMBO_LOSS.shatterAt;
      audio.sample('refraktShatter', { when, vol: 0.22, rate: 0.86, dur: lossTime(0.57), fadeOut: lossTime(0.32) });
    });

    events.on('explosion', ({ x }) => {
      if (!this.gate('boom', 0.04)) return;
      const pan = panOf(x);
      audio.noise({ dur: 0.55, vol: 0.55, filter: 1400, endFilter: 120, pan });
      audio.tone({ freq: 130, endFreq: 32, dur: 0.5, vol: 0.55, pan });
    });

    // Refrakt: the prism's light breaking free. Recorded glass and magic (src/app/audio/SOUND_CREDITS.md)
    // over a synthesised chord that blooms open, a sparkling run up three octaves, and a crystal hum that
    // rings under the whole effect. Each brick it shatters chimes one step higher up the scale.
    events.on('refraktStarted', ({ x }) => {
      if (!this.enabled) return;
      const pan = panOf(x);
      const t = audio.context?.currentTime ?? 0;
      this.refraktStreak = 0;
      if (!audio.sample('refraktStart', { vol: 0.65, pan: pan * 0.5 })) {
        audio.noise({ dur: 1.2, vol: 0.3, filterType: 'highpass', filter: 2500, endFilter: 9000, pan });
      }
      this.announce('refraktVoice');
      audio.tone({ freq: 90, endFreq: 26, dur: 1.5, vol: 0.5, pan: 0 });
      REFRAKT_CHORD.forEach((f, i) => {
        const spread = i % 2 === 0 ? -0.45 : 0.45;
        for (const detune of [0.996, 1.004]) {
          audio.swell({
            source: 'sawtooth',
            freq: f * detune,
            filter: 320,
            endFilter: 7000,
            q: 1.4,
            vol: 0.026,
            attack: 0.3,
            hold: 0.45,
            release: 2.4,
            pan: detune < 1 ? spread : spread * 0.5,
          });
        }
      });
      for (let i = 0; i < 16; i++) {
        const n = i % 5;
        const freq = 880 * Math.pow(2, (MAJOR_PENTATONIC[n] + 12 * Math.floor(i / 5)) / 12);
        audio.tone({ freq, dur: 0.5, vol: 0.06, when: t + 0.12 + i * 0.04, pan: -0.6 + (i / 15) * 1.2 });
      }
      this.setRefraktHum(true);
    });

    events.on('refraktBurst', ({ x }) => {
      if (!this.gate('refrakt', 0.045)) return;
      const pan = panOf(x);
      const t = audio.context?.currentTime ?? 0;
      const n = Math.min(this.refraktStreak++, 14);
      const semis = MAJOR_PENTATONIC[n % 5] + 12 * Math.floor(n / 5);
      const rate = 0.85 * Math.pow(2, Math.min(semis, 12) / 12);
      if (!audio.sample('refraktShatter', { vol: 0.6, pan, rate })) {
        audio.noise({ dur: 0.2, vol: 0.16, filterType: 'highpass', filter: 5000, pan });
      }
      const freq = 660 * Math.pow(2, semis / 12);
      audio.tone({ freq, dur: 0.6, vol: 0.07, pan });
      audio.tone({ freq: freq * 1.5, dur: 0.45, vol: 0.035, when: t + 0.03, pan });
      audio.tone({ freq: freq * 2, dur: 0.3, vol: 0.02, when: t + 0.06, pan });
    });

    events.on('refraktEnded', ({ cut }) => {
      this.setRefraktHum(false, cut ? 0.4 : 1.6);
      if (cut || !this.enabled) return;
      const t = audio.context?.currentTime ?? 0;
      audio.sample('refraktEnd', { vol: 0.7 });
      for (let i = 0; i < 8; i++) {
        const k = 7 - i;
        const freq = 880 * Math.pow(2, (MAJOR_PENTATONIC[k % 5] + 12 * Math.floor(k / 5)) / 12);
        audio.tone({ freq, dur: 0.45, vol: 0.045 * (1 - i / 10), when: t + i * 0.07, pan: 0.5 - i / 7 });
      }
    });

    events.on('ballsSplit', ({ x }) => {
      if (!this.gate('split', 0.05)) return;
      const pan = panOf(x);
      const t = audio.context?.currentTime ?? 0;
      [1320, 1760, 2640].forEach((f, i) => audio.tone({ freq: f, dur: 0.3, vol: 0.09, when: t + i * 0.04, pan }));
    });

    events.on('powerUpCollected', ({ x }) => {
      if (!this.enabled) return;
      const t = audio.context?.currentTime ?? 0;
      [0, 4, 7, 12].forEach((s, i) =>
        audio.tone({
          freq: 440 * Math.pow(2, s / 12),
          dur: 0.12,
          vol: 0.14,
          type: 'square',
          filter: 3200,
          when: t + i * 0.055,
          pan: panOf(x),
        }),
      );
    });

    // A timed power running out: a soft tick each second of the warning, rising and getting more insistent.
    events.on('powerUpWarning', ({ left, x }) => {
      if (!this.enabled) return;
      const t = audio.context?.currentTime ?? 0;
      const urgency = POWER_WARN - left;
      const f = 1500 + urgency * 260;
      audio.tone({ freq: f, dur: 0.06, vol: 0.05 + urgency * 0.015, type: 'sine', pan: panOf(x), when: t });
      audio.tone({ freq: f * 1.5, dur: 0.05, vol: 0.03 + urgency * 0.01, type: 'sine', pan: panOf(x), when: t + 0.07 });
    });

    // ...and gone: a short power-down.
    events.on('powerUpExpired', ({ x }) => {
      if (!this.enabled) return;
      const t = audio.context?.currentTime ?? 0;
      audio.tone({ freq: 1100, endFreq: 180, dur: 0.38, vol: 0.09, type: 'triangle', pan: panOf(x), when: t });
      audio.tone({
        freq: 550,
        endFreq: 90,
        dur: 0.45,
        vol: 0.05,
        type: 'sawtooth',
        filter: 1400,
        pan: panOf(x),
        when: t + 0.02,
      });
      audio.noise({
        dur: 0.25,
        vol: 0.035,
        filterType: 'bandpass',
        filter: 3000,
        endFilter: 600,
        pan: panOf(x),
        when: t,
      });
    });

    events.on('shieldHit', ({ x, charges }) => {
      if (!this.enabled) return;
      const t = audio.context?.currentTime ?? 0;
      const pan = panOf(x);
      // The pulse: a bright rising ping, then the spent strand powering down (lower and longer on the last one).
      audio.tone({ freq: 500, endFreq: 1100, dur: 0.2, vol: 0.2, type: 'triangle', pan, when: t });
      const from = charges > 0 ? 620 : 420;
      audio.tone({
        freq: from,
        endFreq: from * 0.22,
        dur: 0.8,
        vol: 0.1,
        type: 'sawtooth',
        filter: 1800,
        pan,
        when: t + 0.16,
      });
      audio.noise({ dur: 0.7, vol: 0.06, filterType: 'bandpass', filter: 2600, endFilter: 500, pan, when: t + 0.16 });
    });

    events.on('laserFired', ({ x }) => {
      if (this.gate('laser', 0.05))
        audio.tone({ freq: 1500, endFreq: 280, dur: 0.09, vol: 0.08, type: 'sawtooth', filter: 4000, pan: panOf(x) });
    });

    // A spare is a small, high tap. The last ball gets a single low, spatial impact.
    events.on('ballLost', ({ x, remaining }) => {
      const spare = remaining > 0;
      if (!this.gate(spare ? 'spare' : 'lastBall', 0.08)) return;
      const pan = panOf(x);
      if (spare) {
        audio.tone({ freq: 660, endFreq: 330, type: 'triangle', dur: 0.14, vol: 0.1, pan });
        return;
      }
      audio.tone({ freq: 220, endFreq: 74, type: 'triangle', dur: 0.26, vol: 0.27, pan });
      audio.noise({ dur: 0.12, vol: 0.12, filter: 2600, endFilter: 420, pan });
    });

    events.on('lifeLost', ({ lives }) => {
      if (!this.enabled) return;
      audio.duckMusic(0.2, lossTime(lives === 1 ? 1.58 : 1.37));
      audio.sample('rewardThud', { vol: 0.36, rate: 0.8, dur: 0.3, fadeOut: 0.19 });
      this.lossTune(music);
    });

    events.on('ballRespawned', ({ x }) => {
      if (!this.enabled) return;
      audio.swell({
        source: 'sine',
        freq: 659.3,
        filter: 2000,
        vol: 0.065,
        attack: 0.024,
        hold: 0.02,
        release: 0.74,
        pan: panOf(x),
      });
    });

    events.on('gameOver', () => {
      if (!this.enabled) return;
      // No new ball to answer the low E. Close the phrase on a low A instead.
      const { start, step } = lossTiming(music);
      this.glass(220, 0.12, start + 11 * step, 0);
      audio.swell({
        source: 'triangle',
        freq: 110,
        filter: 490,
        vol: 0.15,
        attack: 0.045,
        hold: 0.14,
        release: lossTime(1.65),
        when: start + 11 * step,
      });
    });

    events.on('levelCleared', () => {
      if (!this.enabled) return;
      const t = Math.max(audio.context?.currentTime ?? 0, this.payoutFreeAt);
      [0, 4, 7, 12, 16, 19, 24].forEach((s, i) =>
        audio.tone({
          freq: 330 * Math.pow(2, s / 12),
          dur: 0.3,
          vol: 0.16,
          type: 'square',
          filter: 3500,
          when: t + i * 0.085,
        }),
      );
    });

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
    };
  }

  /**
   * The announcer speaks, a moment into the sound it is over (VOICE); one line at a time, so the prism that also
   * starts a combo has both said in turn.
   */
  private announce(line: keyof typeof VOICE): void {
    const { vol, delay, length } = VOICE[line];
    const when = Math.max((this.audio.context?.currentTime ?? 0) + delay, this.voiceFreeAt);
    if (this.audio.sample(line, { vol, when })) this.voiceFreeAt = when + length;
  }

  /**
   * A combo's bonus taking off for the HUD's score (the rewards rows' swish), and landing on it: the glass ping on
   * the low thud, as a rewards row lands.
   */
  scoreFlight(moment: 'launch' | 'land'): void {
    if (!this.on) return;
    const audio = this.audio;
    if (moment === 'launch') {
      audio.sample('rewardRow', { vol: 0.4, rate: 0.9 });
      return;
    }
    if (!audio.sample('rewardPing', { vol: 0.5 })) audio.tone({ freq: 3136, dur: 0.25, vol: 0.06 });
    audio.sample('rewardThud', { vol: 0.5 });
  }

  /**
   * The rewards screen's count, recorded (src/app/audio/sfx; credits in SOUND_CREDITS.md): an airy whoosh as the
   * panel opens, a micro swish as each row's turn comes, a run of coins up the scale over a sleigh-bell shimmer
   * as its number counts, a glass ping on a low thud as it lands (the ping climbing the C major pentatonic row by row, G6 up to G7; the
   * thud alone, muffled, for a row that earned nothing), a trailer boom under a C major reward chord for the total,
   * and a stamp ringing into a glass ping for a new best time. Until a clip has loaded, rewardCueSynth stands in.
   */
  rewardCue(cue: RewardCue): void {
    if (!this.on) return;
    const audio = this.audio;
    const t = audio.context?.currentTime ?? 0;
    let played: boolean;
    switch (cue.kind) {
      case 'open':
        played = audio.sample('rewardOpen', { vol: 0.45 });
        break;
      case 'row':
        played = audio.sample('rewardRow', {
          vol: 0.3,
          rate: 1 + cue.index * 0.04,
          pan: cue.index % 2 === 0 ? -0.25 : 0.25,
        });
        // Sleigh bells shimmer under the count, from its first tick until the row lands; each row from a different
        // stretch of the shake so no two sound the same.
        if (cue.countFor > 0)
          audio.sample('rewardJingle', {
            vol: 0.26,
            when: t + cue.countIn,
            dur: cue.countFor + 0.08,
            offset: (cue.index * 0.47) % 2.4,
            fadeIn: 0.05,
            fadeOut: 0.12,
          });
        break;
      case 'tick':
        // A coin on every tick of the count (40 a second), each a note up the C major pentatonic from C6 to E7 as
        // the number climbs: a quick run of coins, ringing into each other, that the row's ping then lands.
        if (!this.gate('rewardTick', 0.02)) return;
        played = audio.sample('rewardTick', {
          vol: 0.12,
          rate: majorNote(Math.min(7, Math.floor(cue.progress * 8)), 1),
          pan: (cue.progress - 0.5) * 0.5,
        });
        break;
      case 'rowDone':
        if (cue.points <= 0) {
          played = audio.sample('rewardThud', { vol: 0.28, rate: 0.8, filter: 900 });
          break;
        }
        played = audio.sample('rewardPing', { vol: 0.45, rate: Math.pow(2, (REWARD_PING_SEMIS(cue.index) - 12) / 12) });
        audio.sample('rewardThud', { vol: 0.3 });
        break;
      case 'total':
        played = audio.sample('rewardTotal', { vol: 0.85 });
        // A glitter of sine notes up the same C major over the recorded chord.
        if (played) {
          for (let i = 0; i < 10; i++)
            audio.tone({
              freq: majorNote(i + 5, 440),
              dur: 0.45,
              vol: 0.025,
              when: t + 0.1 + i * 0.035,
              pan: -0.5 + i / 9,
            });
        }
        break;
      case 'stamp':
        played = audio.sample('rewardStamp', { vol: 0.75 });
        break;
    }
    if (!played) this.rewardCueSynth(cue);
  }

  /** The rewards count synthesised: rewardCue's stand-in while its recordings load (or if one fails to). */
  private rewardCueSynth(cue: RewardCue): void {
    const audio = this.audio;
    const t = audio.context?.currentTime ?? 0;
    const note = majorNote;
    switch (cue.kind) {
      case 'open':
        audio.noise({ dur: 0.6, vol: 0.1, filterType: 'bandpass', filter: 500, endFilter: 4200 });
        audio.tone({ freq: 55, endFreq: 82, dur: 0.7, vol: 0.18 });
        audio.tone({ freq: note(0, 440), dur: 0.9, vol: 0.035, when: t + 0.18 });
        audio.tone({ freq: note(2, 440), dur: 0.9, vol: 0.03, when: t + 0.26 });
        break;
      case 'row':
        audio.noise({ dur: 0.16, vol: 0.045, filterType: 'highpass', filter: 2400, endFilter: 7000, pan: -0.3 });
        break;
      case 'tick':
        audio.tone({
          freq: note(cue.index, 880) * Math.pow(2, (cue.progress * 7) / 12),
          dur: 0.04,
          vol: 0.035,
          type: 'triangle',
        });
        break;
      case 'rowDone': {
        if (cue.points <= 0) {
          audio.tone({ freq: 240, endFreq: 180, dur: 0.09, vol: 0.08, type: 'triangle' });
          break;
        }
        const f = note(cue.index + 2, 523.25);
        audio.tone({ freq: 150, endFreq: 70, dur: 0.14, vol: 0.16 });
        audio.tone({ freq: f, dur: 0.75, vol: 0.12 });
        audio.tone({ freq: f * 2, dur: 0.4, vol: 0.045, when: t + 0.02 });
        audio.tone({ freq: f * 1.5, dur: 0.5, vol: 0.03, when: t + 0.04 });
        audio.noise({ dur: 0.12, vol: 0.035, filterType: 'highpass', filter: 6500 });
        break;
      }
      case 'total':
        audio.tone({ freq: 98, endFreq: 34, dur: 1, vol: 0.5 });
        audio.noise({ dur: 0.7, vol: 0.32, filter: 2200, endFilter: 140 });
        REFRAKT_CHORD.slice(1, 6).forEach((f, i) =>
          audio.swell({
            source: 'sawtooth',
            freq: f * 2,
            filter: 600,
            endFilter: 6000,
            q: 1.2,
            vol: 0.022,
            attack: 0.05,
            hold: 0.35,
            release: 1.8,
            pan: i % 2 === 0 ? -0.4 : 0.4,
          }),
        );
        for (let i = 0; i < 10; i++)
          audio.tone({ freq: note(i + 5, 440), dur: 0.45, vol: 0.05, when: t + 0.08 + i * 0.035, pan: -0.5 + i / 9 });
        break;
      case 'stamp': {
        const base = 1318.5;
        audio.tone({ freq: 320, endFreq: 140, dur: 0.12, vol: 0.14, type: 'square', filter: 1800 });
        audio.noise({ dur: 0.1, vol: 0.12, filter: 1600 });
        [1, 1.25, 1.5, 2].forEach((m, i) =>
          audio.tone({ freq: base * m, dur: 0.7, vol: 0.05, when: t + 0.05 + i * 0.045 }),
        );
        break;
      }
    }
  }

  uiClick(): void {
    this.audio.tone({ freq: 660, endFreq: 880, dur: 0.07, vol: 0.12, type: 'triangle' });
  }

  /** Glass over a slowly closing minor chord. The next serve answers the last note an octave up. */
  private lossTune(music: Music): void {
    const { start, step } = lossTiming(music);
    for (const { freq, offset, vol, pan, length } of LOSS_MELODY) {
      const when = start + offset * step;
      const duration = lossTime(length);
      this.audio.swell({
        source: 'triangle',
        freq,
        filter: freq * 3.2,
        endFilter: freq * 0.8,
        attack: 0.019,
        hold: duration * 0.07,
        release: duration * 0.93,
        vol,
        pan,
        when,
      });
      this.audio.tone({ freq: freq * 2.01, dur: 0.34, vol: vol * 0.19, when, pan: -pan });
      // A quiet, slightly detuned reflection on the other side of the stereo field.
      this.audio.swell({
        source: 'sine',
        freq: freq * 0.996,
        filter: freq * 3,
        attack: 0.085,
        hold: 0,
        release: duration * 1.16,
        vol: vol * 0.32,
        pan: -pan,
        when: when + 0.024,
      });
    }
    const land = start + LOSS_MELODY[3].offset * step;
    this.audio.swell({
      source: 'triangle',
      freq: 220,
      filter: 840,
      vol: 0.11,
      attack: 0.095,
      hold: lossTime(0.2),
      release: lossTime(1.6),
      when: start,
    });
    this.audio.swell({
      source: 'triangle',
      freq: 261.63,
      filter: 900,
      vol: 0.08,
      attack: 0.12,
      hold: lossTime(0.13),
      release: lossTime(1.62),
      pan: 0.29,
      when: start + step,
    });
    this.audio.swell({
      source: 'sine',
      freq: 110,
      filter: 500,
      vol: 0.135,
      attack: 0.06,
      hold: lossTime(0.23),
      release: lossTime(1.82),
      when: land,
    });
  }

  /** Short glass mallet with a slightly sharp, fast-decaying upper partial. */
  private glass(freq: number, vol: number, when: number, pan: number): void {
    this.audio.tone({ freq, dur: 0.34, vol, when, pan });
    this.audio.tone({ freq: freq * 2.01, dur: 0.095, vol: vol * 0.32, when, pan });
  }

  private brickStruck(x: number): void {
    if (!this.gate('brick', 0.025)) return;
    const pan = panOf(x);
    this.audio.tone({ freq: BRICK_NOTE, dur: 0.16, vol: 0.38, type: 'triangle', pan });
    this.audio.tone({ freq: BRICK_NOTE * 2, dur: 0.09, vol: 0.14, type: 'sine', pan });
    this.audio.noise({ dur: 0.07, vol: 0.2, filterType: 'highpass', filter: 3500, pan });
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
