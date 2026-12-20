import type { AudioEngine } from '../../../engine/audio/AudioEngine';
import type { RewardCue } from '../../rewards';
import { majorNote, now } from './kit';
import { REFRAKT_CHORD } from './refrakt';

/**
 * Semitones above G of the rewards glass ping for row `index`: up the C major pentatonic from G (G A C D E, then
 * G an octave up). The recording rings at G7, so rewardCue plays it from an octave down (G6) to as recorded.
 */
const REWARD_PING_SEMIS = (index: number): number => [0, 2, 5, 7, 9][index % 5] + 12 * Math.floor(index / 5);

/**
 * The rewards screen's count, recorded (src/app/audio/sfx; credits in SOUND_CREDITS.md): an airy whoosh as the
 * panel opens, a micro swish as each row's turn comes, a run of coins up the scale over a sleigh-bell shimmer
 * as its number counts, a glass ping on a low thud as it lands (the ping climbing the C major pentatonic row by row,
 * G6 up to G7; the thud alone, muffled, for a row that earned nothing), a trailer boom under a C major reward chord
 * for the total, and a stamp ringing into a glass ping for a new best time. Until a clip has loaded, rewardCueSynth
 * stands in. `tickFree`: whether a coin may sound now (the director's rate limit).
 */
export function rewardCue(audio: AudioEngine, cue: RewardCue, tickFree: () => boolean): void {
  const t = now(audio);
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
      if (!tickFree()) return;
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
  if (!played) rewardCueSynth(audio, cue);
}

/** The rewards count synthesised: rewardCue's stand-in while its recordings load (or if one fails to). */
function rewardCueSynth(audio: AudioEngine, cue: RewardCue): void {
  const t = now(audio);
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

/**
 * A combo's bonus taking off for the HUD's score (the rewards rows' swish), and landing on it: the glass ping on
 * the low thud, as a rewards row lands.
 */
export function scoreFlightCue(audio: AudioEngine, moment: 'launch' | 'land'): void {
  if (moment === 'launch') {
    audio.sample('rewardRow', { vol: 0.4, rate: 0.9 });
    return;
  }
  if (!audio.sample('rewardPing', { vol: 0.5 })) audio.tone({ freq: 3136, dur: 0.25, vol: 0.06 });
  audio.sample('rewardThud', { vol: 0.5 });
}
