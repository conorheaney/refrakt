import type { AudioEngine } from '../../../engine/audio/AudioEngine';
import { brass, semitone, type StepContext, type TrackDef } from './trackKit';

// ------------------------------------------------------------------ Jungle: adventure toms, marimba and brass

const JUNGLE_LOW_TOM = new Set([0, 3, 8, 10]);
const JUNGLE_MID_TOM = new Set([6, 14]);
/** Marimba on a 3-3-2 rhythm: [step in bar, chord-tone index (3+ climbs an octave)]. */
const JUNGLE_MARIMBA = new Map<number, number>([
  [0, 0],
  [3, 2],
  [6, 1],
  [8, 3],
  [11, 2],
  [14, 4],
]);
/**
 * Four-bar heroic brass melody over Am - G - F - E: [step 0-63, semitones above A3, length in steps].
 * Climbs through the first three bars and turns on the E chord's G# so the loop pulls back to the start.
 */
const JUNGLE_MELODY: readonly (readonly [number, number, number])[] = [
  [0, 7, 3],
  [3, 12, 3],
  [6, 10, 2],
  [8, 12, 6],
  [14, 15, 2],
  [16, 14, 6],
  [22, 12, 2],
  [24, 10, 4],
  [28, 7, 4],
  [32, 8, 3],
  [35, 12, 3],
  [38, 15, 2],
  [40, 17, 6],
  [46, 15, 2],
  [48, 14, 6],
  [54, 11, 2],
  [56, 8, 4],
  [60, 11, 4],
];
const JUNGLE_MELODY_AT = new Map(JUNGLE_MELODY.map(([step, note, len]) => [step, { note, len }]));

function jungleTom(a: AudioEngine, t: number, freq: number, vol: number, pan: number): void {
  a.tone({ freq, endFreq: freq * 0.55, dur: 0.24, vol, type: 'sine', pan, when: t, bus: 'music' });
  a.noise({ dur: 0.03, vol: vol * 0.2, filterType: 'bandpass', filter: freq * 6, pan, when: t, bus: 'music' });
}

function scheduleJungle({ a, step, pos, t, stepDur, lvl, chord }: StepContext): void {
  const root = chord[0];
  const fillBar = step >= 48;

  // Pad: warm, filtered saw chord with a slow swell, kept low so the drums and brass lead.
  if (pos === 0) {
    const bar = stepDur * 16;
    for (let i = 0; i < chord.length; i++) {
      a.tone({
        freq: semitone(220, chord[i]),
        type: 'sawtooth',
        dur: bar * 1.05,
        attack: bar * 0.25,
        vol: 0.022,
        filter: 450 + lvl * 900,
        pan: (i - 1) * 0.4,
        when: t,
        bus: 'music',
      });
    }
  }

  // Punchy toms: low on a driving pattern, mid answering, high-tom fill rolling into each loop.
  if (lvl > 0.22) {
    if (JUNGLE_LOW_TOM.has(pos)) {
      jungleTom(a, t, 140, 0.45, -0.1);
    }
    if (lvl > 0.4 && JUNGLE_MID_TOM.has(pos)) jungleTom(a, t, 210, 0.28, 0.25);
    if (lvl > 0.6 && fillBar && pos >= 12) jungleTom(a, t, 320 - (pos - 12) * 35, 0.22, 0.4 - (pos - 12) * 0.25);
  }

  // Rim crack on 2 and 4.
  if (lvl > 0.5 && (pos === 4 || pos === 12)) {
    a.noise({ dur: 0.07, vol: 0.16, filterType: 'bandpass', filter: 2600, when: t, bus: 'music' });
    a.tone({ freq: 330, endFreq: 260, dur: 0.05, vol: 0.08, type: 'triangle', when: t, bus: 'music' });
  }

  // Shaker: 8ths, then 16ths when things heat up.
  if (lvl > 0.32 && pos % 2 === 0) {
    a.noise({
      dur: 0.05,
      vol: pos % 4 === 2 ? 0.08 : 0.05,
      filterType: 'highpass',
      filter: 6000,
      pan: 0.35,
      when: t,
      bus: 'music',
    });
  } else if (lvl > 0.72) {
    a.noise({ dur: 0.03, vol: 0.035, filterType: 'highpass', filter: 7500, pan: 0.35, when: t, bus: 'music' });
  }

  // Bass: plucky, following the toms.
  if (lvl > 0.16 && (JUNGLE_LOW_TOM.has(pos) || pos === 14)) {
    const note = root + (pos === 10 ? 7 : pos === 14 ? 12 : 0);
    a.tone({
      freq: semitone(55, note),
      type: 'triangle',
      dur: stepDur * 2.2,
      vol: 0.26,
      filter: 400 + lvl * 500,
      when: t,
      bus: 'music',
    });
  }

  // Marimba: woody triangle with a quick decay plus a faint high partial; 16th fills at high intensity.
  const marimba = JUNGLE_MARIMBA.get(pos) ?? (lvl > 0.68 && pos % 2 === 1 ? (pos >> 1) % 5 : undefined);
  if (lvl > 0.36 && marimba !== undefined) {
    const note = chord[marimba % 3] + 12 * Math.floor(marimba / 3);
    const freq = semitone(440, note);
    const pan = (marimba - 2) * 0.2;
    a.tone({ freq, type: 'triangle', dur: 0.18, vol: 0.07, pan, when: t, bus: 'music' });
    a.tone({ freq: freq * 3.9, type: 'sine', dur: 0.03, vol: 0.012, pan, when: t, bus: 'music' });
  }

  // Heroic brass lead.
  const phrase = JUNGLE_MELODY_AT.get(step);
  if (lvl > 0.55 && phrase)
    brass(a, t, semitone(220, phrase.note), stepDur * phrase.len * 0.92, 0.035, 1500 + lvl * 1300);
}

export const JUNGLE_TRACK: TrackDef = {
  tempo: { menu: 96, game: 128 },
  progressions: {
    // Am - F - G - Am: a quest about to begin.
    menu: [
      [0, 3, 7],
      [-4, 0, 3],
      [-2, 2, 5],
      [0, 3, 7],
    ],
    // Am - G - F - E: the classic adventure descent.
    game: [
      [0, 3, 7],
      [-2, 2, 5],
      [-4, 0, 3],
      [-5, -1, 2],
    ],
  },
  schedule: scheduleJungle,
};
