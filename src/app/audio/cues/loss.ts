import type { AudioEngine } from '../../../engine/audio/AudioEngine';
import { lossTime } from '../../../gameplay/config';
import type { Music } from '../Music';
import { BRICK_NOTE, glass, panOf } from './kit';

/** Losing a ball, a life and the game. */

/** Start on the soundtrack's grid, then stretch the phrase with the falling glass while keeping its pitch. */
export function lossTiming(music: Music): { start: number; step: number } {
  const { start, step } = music.cueTiming(lossTime(0.06));
  return { start, step: lossTime(step) };
}

/** Sixteenths after impact. E–C–B–A, then down to the E below as the light returns. */
export const LOSS_MELODY = [
  { freq: 659.3, offset: 0, vol: 0.164, pan: -0.25, length: 1.15 },
  { freq: 523.25, offset: 2, vol: 0.155, pan: 0.2, length: 1.08 },
  { freq: 493.88, offset: 4, vol: 0.14, pan: 0.12, length: 0.91 },
  { freq: BRICK_NOTE, offset: 5.5, vol: 0.153, pan: -0.18, length: 1.3 },
  { freq: 329.63, offset: 8, vol: 0.135, pan: 0.08, length: 1.65 },
] as const;

/** A spare is a small, high tap. The last ball gets a single low, spatial impact. */
export function ballLostCue(audio: AudioEngine, spare: boolean, x: number): void {
  const pan = panOf(x);
  if (spare) {
    audio.tone({ freq: 660, endFreq: 330, type: 'triangle', dur: 0.14, vol: 0.1, pan });
    return;
  }
  audio.tone({ freq: 220, endFreq: 74, type: 'triangle', dur: 0.26, vol: 0.27, pan });
  audio.noise({ dur: 0.12, vol: 0.12, filter: 2600, endFilter: 420, pan });
}

/** A life lost: the music ducks under a low thud and the loss tune. */
export function lifeLostCue(audio: AudioEngine, music: Music, lives: number): void {
  audio.duckMusic(0.2, lossTime(lives === 1 ? 1.58 : 1.37));
  audio.sample('rewardThud', { vol: 0.36, rate: 0.8, dur: 0.3, fadeOut: 0.19 });
  lossTune(audio, music);
}

/** Glass over a slowly closing minor chord. The next serve answers the last note an octave up. */
function lossTune(audio: AudioEngine, music: Music): void {
  const { start, step } = lossTiming(music);
  for (const { freq, offset, vol, pan, length } of LOSS_MELODY) {
    const when = start + offset * step;
    const duration = lossTime(length);
    audio.swell({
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
    audio.tone({ freq: freq * 2.01, dur: 0.34, vol: vol * 0.19, when, pan: -pan });
    // A quiet, slightly detuned reflection on the other side of the stereo field.
    audio.swell({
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
  audio.swell({
    source: 'triangle',
    freq: 220,
    filter: 840,
    vol: 0.11,
    attack: 0.095,
    hold: lossTime(0.2),
    release: lossTime(1.6),
    when: start,
  });
  audio.swell({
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
  audio.swell({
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

/** The new ball forms: the tune's last note answered an octave up. */
export function respawnCue(audio: AudioEngine, x: number): void {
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
}

/** No new ball to answer the low E: the phrase closes on a low A instead. */
export function gameOverCue(audio: AudioEngine, music: Music): void {
  const { start, step } = lossTiming(music);
  glass(audio, 220, 0.12, start + 11 * step, 0);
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
}
