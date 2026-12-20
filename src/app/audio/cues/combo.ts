import type { AudioEngine } from '../../../engine/audio/AudioEngine';
import { COMBO_LOSS, COMBO_PAYOUT, COMBO_START } from '../../../gameplay/moments';
import { lossTime } from '../../../gameplay/config';
import type { Music } from '../Music';
import { BRICK_NOTE, glass, majorNote, now, panOf } from './kit';
import { LOSS_MELODY, lossTiming } from './loss';

/** The combo's sounds, each on its timeline (gameplay/moments.ts). */

/** A soft glass note just behind the paddle hit when a crack saved the lit slots. */
export function comboHeldCue(audio: AudioEngine, x: number): void {
  glass(audio, 880, 0.07, now(audio) + 0.06, panOf(x));
}

/**
 * The combo starts: the impact lands first, then a short brass stab (COMBO_START.stab later), and the glass pickup
 * follows the closing ring back into play. The announcer's line is the director's (it waits its turn).
 */
export function comboStartCue(audio: AudioEngine, x: number): void {
  const t = now(audio);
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
        when: t + COMBO_START.stab,
      });
    }
  });
  [440, 659.3, 880].forEach((freq, i) =>
    glass(audio, freq, 0.13, t + COMBO_START.hold - (2 - i) * COMBO_START.glassStep, panOf(x) * (1 - i / 2)),
  );
}

/** A brick in the combo: one pitched reply per volley, climbing, just after the brick's own attack. */
export function comboHitCue(audio: AudioEngine, bricks: number, x: number): void {
  const step = bricks <= 10 ? bricks : 6 + ((bricks - 1) % 5);
  glass(audio, majorNote(step, BRICK_NOTE), 0.15, now(audio) + 0.035, panOf(x));
}

/** One of the combo's last seconds: a climbing bell, with a low double tap under the final three. */
export function comboCountdownCue(audio: AudioEngine, left: number): void {
  const t = now(audio);
  const freq = majorNote(Math.max(3, 8 - left), BRICK_NOTE);
  audio.duckMusic(0.74, 0.16);
  glass(audio, freq, left <= 3 ? 0.24 : 0.18, t, 0);
  audio.tone({ freq: 155, endFreq: 62, dur: 0.15, vol: 0.26 });
  if (left <= 3) audio.tone({ freq: 120, endFreq: 55, dur: 0.14, vol: 0.18, when: t + 0.09 + left * 0.035 });
}

/**
 * The combo pays out: the count accelerates into an A major landing as the number lands (COMBO_PAYOUT.countUp),
 * the biggest roll kept for long runs. Returns when the landing has rung out, before which no fanfare should start.
 */
export function comboPayoutCue(audio: AudioEngine, bricks: number): number {
  const t = now(audio);
  const land = t + COMBO_PAYOUT.countUp;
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
    glass(audio, freq, 0.16 * size, land + i * 0.055, i % 2 ? 0.35 : -0.35),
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
  return land + 0.24;
}

/** A broken combo doubles the loss tune's first two notes in glass, an octave up, and its number shatters. */
export function comboBreakCue(audio: AudioEngine, music: Music, x: number): void {
  const { start, step } = lossTiming(music);
  for (const { freq, offset } of LOSS_MELODY.slice(0, 2)) {
    glass(audio, freq * 2, offset === 0 ? 0.075 : 0.06, start + offset * step, panOf(x));
  }
  const when = now(audio) + COMBO_LOSS.shatterAt;
  audio.sample('refraktShatter', { when, vol: 0.22, rate: 0.86, dur: lossTime(0.57), fadeOut: lossTime(0.32) });
}
