import type { AudioEngine } from '../../../engine/audio/AudioEngine';
import { MAJOR_PENTATONIC, now, panOf } from './kit';

/**
 * Refrakt: the prism's light breaking free. Recorded glass and magic (src/app/audio/SOUND_CREDITS.md) over a
 * synthesised chord that blooms open, a sparkling run up three octaves, and a crystal hum (the director's) that rings
 * under the whole effect. Each brick it shatters chimes one step higher up the scale.
 */

/** The chord that blooms when a prism breaks: A major add 9, spread over three octaves. */
export const REFRAKT_CHORD: readonly number[] = [110, 164.8, 220, 277.2, 329.6, 493.9, 659.3];

/** The prism breaks: glass, a low drop, the chord blooming open and a sparkling run up three octaves. */
export function refraktStartCue(audio: AudioEngine, x: number): void {
  const pan = panOf(x);
  const t = now(audio);
  if (!audio.sample('refraktStart', { vol: 0.65, pan: pan * 0.5 })) {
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
}

/** The `streak`th brick (from 0) this Refrakt has shattered, a step higher than the one before. */
export function refraktBurstCue(audio: AudioEngine, streak: number, x: number): void {
  const pan = panOf(x);
  const t = now(audio);
  const n = Math.min(streak, 14);
  const semis = MAJOR_PENTATONIC[n % 5] + 12 * Math.floor(n / 5);
  const rate = 0.85 * Math.pow(2, Math.min(semis, 12) / 12);
  if (!audio.sample('refraktShatter', { vol: 0.6, pan, rate })) {
    audio.noise({ dur: 0.2, vol: 0.16, filterType: 'highpass', filter: 5000, pan });
  }
  const freq = 660 * Math.pow(2, semis / 12);
  audio.tone({ freq, dur: 0.6, vol: 0.07, pan });
  audio.tone({ freq: freq * 1.5, dur: 0.45, vol: 0.035, when: t + 0.03, pan });
  audio.tone({ freq: freq * 2, dur: 0.3, vol: 0.02, when: t + 0.06, pan });
}

/** Refrakt runs its course: the light settling, the sparkles running back down. */
export function refraktEndCue(audio: AudioEngine): void {
  const t = now(audio);
  audio.sample('refraktEnd', { vol: 0.7 });
  for (let i = 0; i < 8; i++) {
    const k = 7 - i;
    const freq = 880 * Math.pow(2, (MAJOR_PENTATONIC[k % 5] + 12 * Math.floor(k / 5)) / 12);
    audio.tone({ freq, dur: 0.45, vol: 0.045 * (1 - i / 10), when: t + i * 0.07, pan: 0.5 - i / 7 });
  }
}
