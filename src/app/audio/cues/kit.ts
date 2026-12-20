import type { AudioEngine } from '../../../engine/audio/AudioEngine';
import { FIELD } from '../../../gameplay/config';

/**
 * What the cues share: the notes they are written in, where a playfield x sits in stereo, and the glass mallet many
 * of them strike. Each cue module (combo, loss, refrakt, rewards, play) is plain functions over an AudioEngine,
 * called by AudioDirector, which decides when a cue may sound (enabled, rate limits) and keeps what lasts between
 * them (the hum, the announcer, a streak).
 */

/** The note of a brick being struck (Hz): an A, so it sits inside the soundtrack's key. */
export const BRICK_NOTE = 440;
/** Refrakt's brighter colour: the major pentatonic, for its sparkles and its climbing shatter chimes. */
export const MAJOR_PENTATONIC: readonly number[] = [0, 2, 4, 7, 9];

/** Step `step` of the major pentatonic up from `base` Hz (5 steps an octave). */
export const majorNote = (step: number, base: number): number =>
  base * Math.pow(2, (MAJOR_PENTATONIC[step % 5] + 12 * Math.floor(step / 5)) / 12);

/** Stereo position of a playfield x: +/-0.6 at the arena's walls (wider drawn areas are clamped to that). */
export function panOf(x: number): number {
  return Math.max(-0.6, Math.min(0.6, (x / FIELD.halfWidth) * 0.6));
}

/** Now, on the audio clock (0 before there is one). */
export function now(audio: AudioEngine): number {
  return audio.context?.currentTime ?? 0;
}

/** Short glass mallet with a slightly sharp, fast-decaying upper partial. */
export function glass(audio: AudioEngine, freq: number, vol: number, when: number, pan: number): void {
  audio.tone({ freq, dur: 0.34, vol, when, pan });
  audio.tone({ freq: freq * 2.01, dur: 0.095, vol: vol * 0.32, when, pan });
}
