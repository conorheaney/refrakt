import type { AudioEngine } from '../../../engine/audio/AudioEngine';
import { brass, semitone, type StepContext, type TrackDef } from './trackKit';

// ------------------------------------------------------------------ Abyss: a boat song from the sea bed

/** The harp rolls up through two octaves of the chord and back over each bar, like a swell passing. */
const ABYSS_HARP: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1];
/** Bass and deep drum lilt long-short, as a boat rocks: [step in bar, semitones above the root]. */
const ABYSS_BASS = new Map<number, number>([
  [0, 0],
  [5, 0],
  [6, 7],
  [11, 12],
]);
/**
 * The siren's sixteen-bar song: for each bar, [step in bar, semitones above A4, length in steps]. The first half
 * drifts down from E and gathers itself over Dm; the second climbs to high D, darkens on the B flat, and hangs on E
 * so the loop falls back into its opening.
 */
const ABYSS_SONG: readonly (readonly (readonly [number, number, number])[])[] = [
  // Am - F - C - G - Dm - Am - F - E
  [
    [0, 7, 5],
    [5, 8, 1],
    [6, 7, 3],
    [9, 3, 3],
  ],
  [
    [0, 3, 6],
    [6, 0, 4],
    [10, 2, 2],
  ],
  [
    [0, 3, 5],
    [5, 5, 1],
    [6, 7, 3],
    [9, 10, 3],
  ],
  [
    [0, 10, 2],
    [2, 7, 1],
    [3, 5, 3],
    [6, 2, 6],
  ],
  [
    [0, 5, 5],
    [5, 7, 1],
    [6, 8, 3],
    [9, 12, 3],
  ],
  [
    [0, 12, 3],
    [3, 10, 3],
    [6, 7, 6],
  ],
  [
    [0, 8, 5],
    [5, 7, 1],
    [6, 5, 3],
    [9, 3, 3],
  ],
  [
    [0, 2, 6],
    [6, -1, 3],
    [9, 2, 3],
  ],
  // F - G - Am - C - Dm - Bb - Esus - E
  [
    [0, 12, 6],
    [6, 8, 3],
    [9, 12, 3],
  ],
  [
    [0, 14, 6],
    [6, 10, 3],
    [9, 14, 3],
  ],
  [
    [0, 15, 5],
    [5, 14, 1],
    [6, 12, 6],
  ],
  [
    [0, 10, 3],
    [3, 12, 3],
    [6, 7, 6],
  ],
  [
    [0, 8, 3],
    [3, 12, 3],
    [6, 17, 6],
  ],
  [
    [0, 17, 3],
    [3, 13, 3],
    [6, 8, 3],
    [9, 13, 3],
  ],
  [
    [0, 12, 6],
    [6, 14, 6],
  ],
  [
    [0, 11, 6],
    [6, 14, 3],
    [9, 11, 3],
  ],
];

/** A harp string: a round pluck with a glint of its octave, ringing on through the echo. */
function harp(a: AudioEngine, t: number, freq: number, vol: number, pan: number): void {
  a.tone({ freq, type: 'triangle', dur: 0.75, attack: 0.003, vol, filter: 3800, pan, when: t, bus: 'music' });
  a.tone({ freq, type: 'sine', dur: 0.5, attack: 0.003, vol: vol * 0.35, pan: -pan, when: t, bus: 'echo' });
  a.tone({ freq: freq * 2, type: 'sine', dur: 0.2, attack: 0.002, vol: vol * 0.22, pan, when: t, bus: 'music' });
}

/** The siren: a hollow, breathy voice that slides up into each note, two of her not quite together. */
function siren(a: AudioEngine, t: number, freq: number, dur: number, vol: number): void {
  a.tone({
    freq: freq * 0.94,
    endFreq: freq,
    type: 'sine',
    dur: 0.12,
    attack: 0.05,
    vol: vol * 0.6,
    when: t,
    bus: 'echo',
  });
  for (const [detune, pan] of [
    [0.997, -0.25],
    [1.003, 0.25],
  ] as const)
    a.tone({
      freq: freq * detune,
      type: 'triangle',
      dur: dur * 1.25,
      attack: Math.min(0.14, dur * 0.3),
      vol,
      filter: 2800,
      pan,
      when: t + 0.05,
      bus: 'music',
    });
  a.tone({ freq, type: 'sine', dur: dur * 1.4, attack: 0.12, vol: vol * 0.8, when: t + 0.05, bus: 'echo' });
  a.tone({ freq: freq * 2, type: 'sine', dur, attack: 0.2, vol: vol * 0.16, when: t + 0.05, bus: 'echo' });
}

/** A great skin drum, heard through water: a deep, soft-edged blow. */
function deepDrum(a: AudioEngine, t: number, vol: number, pan: number): void {
  a.tone({ freq: 128, endFreq: 56, dur: 0.32, vol, type: 'sine', pan, when: t, bus: 'music' });
  a.noise({ dur: 0.07, vol: vol * 0.22, filter: 420, endFilter: 160, pan, when: t, bus: 'music' });
}

function scheduleAbyss({ a, step, pos, t, stepDur, lvl, chord }: StepContext): void {
  const root = chord[0];
  const barSteps = ABYSS_HARP.length;
  const bar = stepDur * barSteps;
  const barAt = Math.floor(step / barSteps);

  if (pos === 0) {
    // The deep: the chord welling up and sinking away once a bar, a wordless choir far off in it.
    for (let i = 0; i < chord.length; i++) {
      for (const detune of [0.996, 1.004])
        a.tone({
          freq: semitone(220, chord[i]) * detune,
          type: 'sawtooth',
          dur: bar * 1.25,
          attack: bar * 0.45,
          vol: 0.017,
          filter: 600 + lvl * 1300,
          pan: (i - 1) * 0.45 + (detune - 1) * 60,
          when: t,
          bus: 'music',
        });
    }
    a.tone({
      freq: semitone(55, root),
      type: 'triangle',
      dur: bar * 1.2,
      attack: bar * 0.3,
      vol: 0.025 + lvl * 0.025,
      filter: 300,
      when: t,
      bus: 'music',
    });
  }

  // Sonar: one lone ping every fourth bar, falling away into the dark.
  if (barAt % 4 === 3 && pos === 6) {
    a.tone({ freq: 1318.5, type: 'sine', dur: 1.5, attack: 0.004, vol: 0.03, pan: 0.45, when: t, bus: 'echo' });
    a.tone({ freq: 1318.5, type: 'sine', dur: 0.9, attack: 0.004, vol: 0.012, pan: -0.5, when: t + 0.4, bus: 'echo' });
  }

  // The drowned temple's bell opens each half of the tune.
  if (lvl > 0.28 && barAt % 8 === 0 && pos === 0) {
    for (const [ratio, vol, dur] of [
      [1, 0.05, 3.4],
      [2.41, 0.026, 2.4],
      [3.93, 0.014, 1.5],
    ] as const)
      a.tone({ freq: 440 * ratio, type: 'sine', dur, attack: 0.004, vol, pan: -0.3, when: t, bus: 'echo' });
  }

  // Harp: every other note while it is calm, then the whole rolling wave.
  if (lvl > 0.1 && (lvl > 0.34 || pos % 2 === 0)) {
    const index = ABYSS_HARP[pos];
    const note = chord[index % 3] + 12 * Math.floor(index / 3);
    const accent = pos % 3 === 0 ? 1.25 : 0.85;
    harp(a, t, semitone(440, note), (0.034 + lvl * 0.022) * accent, (index - 3) * 0.16);
  }

  // Bass, rocking long-short.
  const low = ABYSS_BASS.get(pos);
  if (lvl > 0.16 && low !== undefined) {
    const freq = semitone(55, root + low);
    const long = pos === 0 || pos === 6;
    a.tone({ freq, type: 'sine', dur: stepDur * (long ? 4.2 : 1.1), vol: long ? 0.17 : 0.1, when: t, bus: 'music' });
    a.tone({
      freq,
      type: 'sawtooth',
      dur: stepDur * (long ? 2.6 : 1),
      vol: 0.075,
      filter: 320 + lvl * 700,
      when: t,
      bus: 'music',
    });
  }

  // Deep drums on the swell, a lighter one falling into it; a roll at the end of each half.
  if (lvl > 0.22) {
    if (pos === 0) deepDrum(a, t, 0.38, -0.08);
    else if (pos === 6) deepDrum(a, t, 0.31, 0.12);
    else if (lvl > 0.45 && pos === 11) deepDrum(a, t, 0.18, 0.2);
    if (lvl > 0.6 && barAt % 8 === 7 && pos >= 8 && pos < 11)
      deepDrum(a, t, 0.14 + (pos - 8) * 0.05, 0.4 - (pos - 8) * 0.2);
  }

  // The backbeat: a hull's timbers knocking, with a wash of spray.
  if (lvl > 0.42 && (pos === 3 || pos === 9)) {
    a.tone({ freq: 410, endFreq: 300, dur: 0.07, vol: 0.09, type: 'triangle', pan: 0.2, when: t, bus: 'music' });
    a.noise({
      dur: 0.16,
      vol: 0.1,
      filterType: 'bandpass',
      filter: 1900,
      endFilter: 900,
      pan: 0.2,
      when: t,
      bus: 'music',
    });
  }

  // Shells shaken in triplets, leaning on the beat.
  if (lvl > 0.32 && (lvl > 0.58 || pos % 3 !== 1)) {
    a.noise({
      dur: pos % 3 === 0 ? 0.07 : 0.045,
      vol: pos % 3 === 0 ? 0.05 : 0.03,
      filterType: 'highpass',
      filter: 6200,
      pan: -0.35,
      when: t,
      bus: 'music',
    });
  }

  // Low strings digging in under the climax: root, root, fifth on each beat.
  if (lvl > 0.62) {
    const third = pos % 3;
    for (const detune of [0.996, 1.004])
      a.tone({
        freq: semitone(110, root + (third === 2 ? 7 : 0)) * detune,
        type: 'sawtooth',
        dur: stepDur * (third === 0 ? 1.3 : 0.8),
        attack: 0.012,
        vol: third === 0 ? 0.036 : 0.022,
        filter: 620 + lvl * 500,
        pan: (detune - 1) * 70,
        when: t,
        bus: 'music',
      });
  }

  // The siren's song; horns join her an octave down in the darker half.
  const song = lvl > 0.48 ? ABYSS_SONG[barAt % ABYSS_SONG.length].find(([at]) => at === pos) : undefined;
  if (song) {
    const [, note, len] = song;
    siren(a, t, semitone(440, note), stepDur * len, 0.052);
    if (lvl > 0.72 && barAt >= 8) brass(a, t, semitone(220, note), stepDur * len * 1.05, 0.03, 800 + lvl * 700);
  }
}

export const ABYSS_TRACK: TrackDef = {
  tempo: { menu: 88, game: 136 },
  beat: 3,
  progressions: {
    // Am - F - Am - F - Dm - Am - Bb - E: adrift.
    menu: [
      [0, 3, 7],
      [-4, 0, 3],
      [0, 3, 7],
      [-4, 0, 3],
      [5, 8, 12],
      [0, 3, 7],
      [1, 5, 8],
      [-5, -1, 2],
    ],
    // The song (ABYSS_SONG): sixteen bars, the second eight darker.
    game: [
      [0, 3, 7],
      [-4, 0, 3],
      [3, 7, 10],
      [-2, 2, 5],
      [5, 8, 12],
      [0, 3, 7],
      [-4, 0, 3],
      [-5, -1, 2],
      [-4, 0, 3],
      [-2, 2, 5],
      [0, 3, 7],
      [3, 7, 10],
      [5, 8, 12],
      [1, 5, 8],
      [-5, 0, 2],
      [-5, -1, 2],
    ],
  },
  schedule: scheduleAbyss,
};
