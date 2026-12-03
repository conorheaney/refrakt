import { FIELD, POWER_WARN } from '../../gameplay/config';
import type { EventBus } from '../../engine/core/EventBus';
import type { GameEvents } from '../../gameplay/events';
import { BrickKind } from '../../gameplay/types';
import type { AudioEngine } from '../../engine/audio/AudioEngine';
import type { World } from '../../gameplay/World';
import { HAZARD_SOUNDS, type HazardSound, type SoundKit } from '../../gameplay/hazards/hazardSounds';

/** Share of the ambience volume that plays while the game is paused, so the pause screen is calm. */
const PAUSE_AMBIENCE = 0.3;

/** A minor pentatonic, so rising combo pitches always sit inside the soundtrack's key. */
const PENTATONIC: readonly number[] = [0, 3, 5, 7, 10];
/** Refrakt's brighter colour: the major pentatonic, for its sparkles and its climbing shatter chimes. */
const MAJOR_PENTATONIC: readonly number[] = [0, 2, 4, 7, 9];
/** The chord that blooms when a prism breaks: A major add 9, spread over three octaves. */
const REFRAKT_CHORD: readonly number[] = [110, 164.8, 220, 277.2, 329.6, 493.9, 659.3];
/** Level of the crystal hum under an active Refrakt. */
const REFRAKT_HUM = 0.32;
/** Stereo position of a playfield x: +/-0.6 at the arena's walls (wider drawn areas are clamped to that). */
function panOf(x: number): number {
  return Math.max(-0.6, Math.min(0.6, (x / FIELD.halfWidth) * 0.6));
}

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
  ) {
    events.on('ballLaunched', ({ x }) => {
      if (this.gate('launch', 0.05))
        audio.tone({ freq: 320, endFreq: 720, dur: 0.14, vol: 0.2, type: 'triangle', pan: panOf(x) });
    });

    events.on('ballWall', ({ x }) => {
      if (this.gate('wall', 0.03))
        audio.tone({ freq: 260, endFreq: 200, dur: 0.07, vol: 0.12, type: 'triangle', pan: panOf(x) });
    });

    events.on('ballPaddle', ({ x, caught }) => {
      if (!this.gate('paddle', 0.03)) return;
      audio.tone({ freq: 190, endFreq: 110, dur: 0.13, vol: 0.3, pan: panOf(x) });
      audio.tone({ freq: caught ? 520 : 380, dur: 0.07, vol: 0.12, type: 'square', filter: 2000, pan: panOf(x) });
    });

    events.on('brickHit', ({ brick, x }) => {
      if (!this.gate('hit', 0.03)) return;
      if (brick.kind === BrickKind.Steel) {
        audio.tone({ freq: 2100, dur: 0.09, vol: 0.09, type: 'square', pan: panOf(x) });
        audio.tone({ freq: 3150, dur: 0.12, vol: 0.06, type: 'sine', pan: panOf(x) });
      } else {
        audio.tone({ freq: 900, endFreq: 600, dur: 0.07, vol: 0.14, type: 'square', filter: 3000, pan: panOf(x) });
      }
    });

    events.on('brickDestroyed', ({ brick, combo }) => {
      if (!this.gate('break', 0.025)) return;
      const n = Math.min(combo, 24);
      const semis = PENTATONIC[n % 5] + 12 * Math.floor(n / 5);
      const freq = 330 * Math.pow(2, semis / 12);
      const pan = panOf(brick.x);
      audio.tone({ freq, dur: 0.16, vol: 0.2, type: 'triangle', pan });
      audio.tone({ freq: freq * 2, dur: 0.09, vol: 0.07, type: 'sine', pan });
      audio.noise({ dur: 0.07, vol: 0.12, filterType: 'highpass', filter: 3500, pan });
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
      if (!audio.sample('refraktStart', { vol: 0.95, pan: pan * 0.5 })) {
        audio.noise({ dur: 1.2, vol: 0.3, filterType: 'highpass', filter: 2500, endFilter: 9000, pan });
      }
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

    events.on('lifeLost', () => {
      if (!this.enabled) return;
      audio.tone({ freq: 420, endFreq: 50, dur: 0.8, vol: 0.35, type: 'sawtooth', filter: 1600 });
      audio.noise({ dur: 0.5, vol: 0.3, filter: 900, endFilter: 100 });
    });

    events.on('gameOver', () => {
      if (!this.enabled) return;
      const t = (audio.context?.currentTime ?? 0) + 0.5;
      [7, 3, 0, -5].forEach((s, i) =>
        audio.tone({ freq: 220 * Math.pow(2, s / 12), dur: 0.5, vol: 0.2, type: 'triangle', when: t + i * 0.28 }),
      );
    });

    events.on('levelCleared', () => {
      if (!this.enabled) return;
      const t = audio.context?.currentTime ?? 0;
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

  uiClick(): void {
    this.audio.tone({ freq: 660, endFreq: 880, dur: 0.07, vol: 0.12, type: 'triangle' });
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
