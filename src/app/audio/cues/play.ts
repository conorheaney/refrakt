import type { AudioEngine } from '../../../engine/audio/AudioEngine';
import { POWER_WARN } from '../../../gameplay/config';
import { BRICK_NOTE, now, panOf } from './kit';

/** The sounds of ordinary play: the ball, bricks, power-ups and the barrier, and the menus' click. */

export function launchCue(audio: AudioEngine, x: number): void {
  audio.tone({ freq: 320, endFreq: 720, dur: 0.14, vol: 0.2, type: 'triangle', pan: panOf(x) });
}

export function wallCue(audio: AudioEngine, x: number): void {
  audio.tone({ freq: 260, endFreq: 200, dur: 0.07, vol: 0.34, type: 'triangle', pan: panOf(x) });
}

export function paddleCue(audio: AudioEngine, x: number, caught: boolean): void {
  audio.tone({ freq: 190, endFreq: 110, dur: 0.13, vol: 0.46, pan: panOf(x) });
  audio.tone({ freq: caught ? 520 : 380, dur: 0.07, vol: 0.2, type: 'square', filter: 2000, pan: panOf(x) });
}

/** Every brick a ball strikes sounds the same, whatever its kind or place, and whether it breaks or holds. */
export function brickCue(audio: AudioEngine, x: number): void {
  const pan = panOf(x);
  audio.tone({ freq: BRICK_NOTE, dur: 0.16, vol: 0.38, type: 'triangle', pan });
  audio.tone({ freq: BRICK_NOTE * 2, dur: 0.09, vol: 0.14, type: 'sine', pan });
  audio.noise({ dur: 0.07, vol: 0.2, filterType: 'highpass', filter: 3500, pan });
}

/**
 * An explosive brick going off: a big, deep blast (a punchy boom over a sub-bass thump, a crack on top and glass
 * crunching after it) with a fireball's roar billowing out of it in stereo, burning away into a hall over 2.4 s.
 * Each a shade higher or lower, so a chain going off doesn't repeat itself exactly. Until the clip has loaded, a
 * synthesised one: a burst darkening into a rumble, over a deep steady thump, and a slower roar of fire.
 */
export function explosionCue(audio: AudioEngine, x: number): void {
  const pan = panOf(x);
  if (audio.sample('brickExplosion', { vol: 1, pan, rate: 0.95 + Math.random() * 0.1 })) return;
  audio.noise({ dur: 1.1, vol: 0.5, filter: 2400, endFilter: 180, pan });
  audio.noise({ dur: 1.6, vol: 0.3, filterType: 'bandpass', filter: 500, endFilter: 220, pan });
  audio.tone({ freq: 55, dur: 0.7, vol: 0.5, pan });
  audio.tone({ freq: 110, dur: 0.25, vol: 0.3, type: 'triangle', pan });
}

export function splitCue(audio: AudioEngine, x: number): void {
  const pan = panOf(x);
  const t = now(audio);
  [1320, 1760, 2640].forEach((f, i) => audio.tone({ freq: f, dur: 0.3, vol: 0.09, when: t + i * 0.04, pan }));
}

/**
 * A power-up caught: its bubble bursts with a big round pop, into a sparkle, each a shade higher or lower. Until the
 * clip has loaded, a synthesised one: a snap, a blip that leaps up in pitch and spatters, then a soft arpeggio.
 */
export function powerUpCue(audio: AudioEngine, x: number): void {
  const t = now(audio);
  const pan = panOf(x);
  if (audio.sample('bubblePop', { vol: 0.9, pan, rate: 0.97 + Math.random() * 0.06 })) return;
  audio.noise({ dur: 0.014, vol: 0.45, filterType: 'highpass', filter: 4500, pan, when: t });
  audio.tone({ freq: 480, endFreq: 1500, dur: 0.07, vol: 0.85, attack: 0.001, pan, when: t });
  audio.tone({ freq: 260, endFreq: 800, dur: 0.08, vol: 0.4, attack: 0.001, type: 'triangle', pan, when: t });
  for (const [after, freq] of [
    [0.05, 2900],
    [0.075, 3700],
    [0.11, 3200],
  ])
    audio.tone({ freq, endFreq: freq * 1.3, dur: 0.018, vol: 0.045, attack: 0.001, pan, when: t + after });
  [0, 4, 7, 12].forEach((s, i) =>
    audio.tone({
      freq: 440 * Math.pow(2, s / 12),
      dur: 0.16,
      vol: 0.12,
      type: 'triangle',
      when: t + 0.15 + i * 0.055,
      pan,
    }),
  );
}

/** A timed power running out: a soft tick each second of the warning, rising and getting more insistent. */
export function powerWarningCue(audio: AudioEngine, left: number, x: number): void {
  const t = now(audio);
  const urgency = POWER_WARN - left;
  const f = 1500 + urgency * 260;
  audio.tone({ freq: f, dur: 0.06, vol: 0.05 + urgency * 0.015, type: 'sine', pan: panOf(x), when: t });
  audio.tone({ freq: f * 1.5, dur: 0.05, vol: 0.03 + urgency * 0.01, type: 'sine', pan: panOf(x), when: t + 0.07 });
}

/** ...and gone: a short power-down. */
export function powerExpiredCue(audio: AudioEngine, x: number): void {
  const t = now(audio);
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
}

/** The barrier saves a ball: a bright rising ping, then its power dropping (lower on the last; `left`: seconds it has left). */
export function shieldCue(audio: AudioEngine, x: number, left: number): void {
  const t = now(audio);
  const pan = panOf(x);
  audio.tone({ freq: 500, endFreq: 1100, dur: 0.2, vol: 0.2, type: 'triangle', pan, when: t });
  const from = left > 0 ? 620 : 420;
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
}

/** A level cleared: a fanfare up two octaves. */
export function levelClearedCue(audio: AudioEngine): void {
  const t = now(audio);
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
}

export function clickCue(audio: AudioEngine): void {
  audio.tone({ freq: 660, endFreq: 880, dur: 0.07, vol: 0.12, type: 'triangle' });
}
