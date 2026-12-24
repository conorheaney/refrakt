import type { AudioEngine } from '../../../engine/audio/AudioEngine';
import { semitone, type StepContext, type TrackDef } from './trackKit';

// ------------------------------------------------------------------ Desert: Egyptian adventure, oud and frame drums

/**
 * The tune's scale on A: A Bb C D E F G# (A minor with a flattened second and a raised seventh). The half
 * step above A and the wide step from F up to G# give it the Egyptian sound, and it still sits on A minor,
 * so the sound effects stay in tune.
 */
const DESERT_SCALE: readonly number[] = [0, 1, 3, 5, 7, 8, 11];
/** Maqsum, the classic Egyptian rhythm, in eighths: doum (deep) on 1 and 5, tek (crisp) on 2, 4 and 7. */
const DESERT_DOUM = new Set([0, 8]);
const DESERT_TEK = new Set([2, 6, 12]);
/** Oud ostinato on a 3-3-2 rhythm: [step in bar, chord-tone index (3+ climbs an octave), ornamented?]. */
const DESERT_OUD = new Map<number, readonly [number, boolean]>([
  [0, [0, true]],
  [3, [1, false]],
  [6, [2, false]],
  [8, [3, true]],
  [11, [2, false]],
  [14, [1, false]],
]);
/**
 * Four-bar soaring reed melody over Am - Bb - Dm - E: [step 0-63, semitones above A4, length in steps]. It
 * falls down the scale from E through the Bb, climbs over the Bb chord, reaches high A and Bb over Dm and
 * turns on G# over E so the loop pulls back home.
 */
const DESERT_MELODY: readonly (readonly [number, number, number])[] = [
  [0, 7, 4],
  [4, 8, 2],
  [6, 7, 2],
  [8, 5, 2],
  [10, 3, 2],
  [12, 1, 2],
  [14, 0, 2],
  [16, 1, 3],
  [19, 5, 3],
  [22, 8, 2],
  [24, 7, 2],
  [26, 8, 2],
  [28, 5, 4],
  [32, 12, 4],
  [36, 13, 2],
  [38, 12, 2],
  [40, 11, 2],
  [42, 8, 2],
  [44, 7, 4],
  [48, 7, 3],
  [51, 8, 1],
  [52, 11, 4],
  [56, 8, 2],
  [58, 7, 2],
  [60, 8, 2],
  [62, 11, 2],
];
const DESERT_MELODY_AT = new Map(DESERT_MELODY.map(([step, note, len]) => [step, { note, len }]));

/** The next note of the desert scale above `note` (semitones from A), for the oud's grace notes. */
function desertStepUp(note: number): number {
  const octave = Math.floor(note / 12);
  const within = note - octave * 12;
  const next = DESERT_SCALE.find((n) => n > within);
  return next === undefined ? (octave + 1) * 12 : octave * 12 + next;
}

/** Frame drum: the deep doum, or the crisp tek at the rim. */
function frameDrum(a: AudioEngine, t: number, deep: boolean, vol: number, pan: number): void {
  if (deep) {
    a.tone({ freq: 95, endFreq: 52, dur: 0.32, vol, type: 'sine', pan, when: t, bus: 'music' });
    a.noise({ dur: 0.05, vol: vol * 0.25, filter: 500, pan, when: t, bus: 'music' });
  } else {
    a.noise({ dur: 0.045, vol, filterType: 'bandpass', filter: 3400, pan, when: t, bus: 'music' });
    a.tone({ freq: 620, endFreq: 480, dur: 0.04, vol: vol * 0.4, type: 'triangle', pan, when: t, bus: 'music' });
  }
}

/** Oud: a bright, quickly dying pluck with a body note an octave down. */
function oud(a: AudioEngine, t: number, freq: number, vol: number, pan: number): void {
  a.tone({ freq, type: 'sawtooth', dur: 0.26, attack: 0.003, vol, filter: 1900, pan, when: t, bus: 'music' });
  a.tone({ freq: freq / 2, type: 'triangle', dur: 0.2, attack: 0.003, vol: vol * 0.7, pan, when: t, bus: 'music' });
  a.tone({ freq, type: 'triangle', dur: 0.3, vol: vol * 0.25, pan: -pan, when: t + 0.01, bus: 'echo' });
}

/** Reed lead (like a ney or mizmar): scoops up into each note from a little below, then holds it. */
function reed(a: AudioEngine, t: number, freq: number, dur: number, vol: number, filter: number): void {
  a.tone({
    freq: freq * 0.95,
    endFreq: freq,
    type: 'sawtooth',
    dur: 0.07,
    attack: 0.03,
    vol: vol * 0.7,
    filter,
    when: t,
    bus: 'music',
  });
  for (const [detune, pan] of [
    [0.996, -0.15],
    [1.004, 0.15],
  ] as const) {
    a.tone({
      freq: freq * detune,
      type: 'sawtooth',
      dur,
      attack: 0.06,
      vol,
      filter,
      pan,
      when: t + 0.05,
      bus: 'music',
    });
  }
  a.tone({ freq, type: 'sine', dur: dur * 1.2, attack: 0.08, vol: vol * 0.5, when: t + 0.05, bus: 'echo' });
}

function scheduleDesert({ a, step, pos, t, stepDur, lvl, chord }: StepContext): void {
  const root = chord[0];
  const fillBar = step >= 48;
  const bar = stepDur * 16;

  // Drone: A and E held under everything, whatever the chord, as in Egyptian music.
  if (pos === 0) {
    for (const [note, pan] of [
      [0, -0.3],
      [7, 0.3],
    ] as const) {
      a.tone({
        freq: semitone(55, note),
        type: 'sawtooth',
        dur: bar * 1.05,
        attack: bar * 0.2,
        vol: 0.03,
        filter: 260 + lvl * 220,
        pan,
        when: t,
        bus: 'music',
      });
    }
    // Strings: a warm chord swelling under the bar.
    for (let i = 0; i < chord.length; i++) {
      a.tone({
        freq: semitone(220, chord[i]),
        type: 'sawtooth',
        dur: bar * 1.05,
        attack: bar * 0.3,
        vol: 0.018,
        filter: 500 + lvl * 800,
        pan: (i - 1) * 0.45,
        when: t,
        bus: 'music',
      });
    }
  }

  // Frame drums: maqsum, with ghost taps filling in when it heats up.
  if (lvl > 0.2) {
    if (DESERT_DOUM.has(pos)) {
      frameDrum(a, t, true, 0.44, -0.1);
    }
    if (lvl > 0.3 && DESERT_TEK.has(pos)) frameDrum(a, t, false, 0.17, 0.25);
    else if (lvl > 0.62 && pos % 2 === 1) frameDrum(a, t, false, 0.05, 0.3);
    // A rolling tek fill into each loop.
    if (lvl > 0.6 && fillBar && pos >= 12) frameDrum(a, t, false, 0.08 + (pos - 12) * 0.03, 0.35);
  }

  // Riq jingles: a quick double shimmer on the offbeats.
  if (lvl > 0.35 && pos % 4 === 2) {
    for (const d of [0, 0.03])
      a.noise({ dur: 0.05, vol: 0.045, filterType: 'highpass', filter: 7500, pan: -0.35, when: t + d, bus: 'music' });
  }

  // Bass: plucked on the doum, stepping up to the fifth before the bar turns.
  if (lvl > 0.15 && (DESERT_DOUM.has(pos) || pos === 6 || pos === 14)) {
    const note = root + (pos === 14 ? 7 : pos === 6 ? 12 : 0);
    a.tone({
      freq: semitone(55, note),
      type: 'triangle',
      dur: stepDur * 2.2,
      vol: 0.26,
      filter: 380 + lvl * 450,
      when: t,
      bus: 'music',
    });
  }

  // Low strings driving on every beat.
  if (lvl > 0.45 && pos % 4 === 0) {
    for (const detune of [0.997, 1.003]) {
      a.tone({
        freq: semitone(110, root) * detune,
        type: 'sawtooth',
        dur: stepDur * 1.6,
        attack: 0.01,
        vol: 0.03,
        filter: 700,
        when: t,
        bus: 'music',
      });
    }
  }

  // Oud ostinato, with a quick grace note from the scale step above on its accents.
  const pluck = DESERT_OUD.get(pos) ?? (lvl > 0.7 && pos % 2 === 1 ? ([(pos >> 1) % 4, false] as const) : undefined);
  if (lvl > 0.35 && pluck) {
    const [index, grace] = pluck;
    const note = chord[index % 3] + 12 * Math.floor(index / 3);
    const pan = (index - 1.5) * 0.25;
    if (grace) {
      oud(a, t, semitone(220, desertStepUp(note)), 0.04, pan);
      oud(a, t + Math.min(0.06, stepDur * 0.45), semitone(220, note), 0.065, pan);
    } else {
      oud(a, t, semitone(220, note), 0.06, pan);
    }
  }

  // Finger cymbals ringing on 2 and 4 at full tilt.
  if (lvl > 0.7 && (pos === 4 || pos === 12)) {
    a.tone({ freq: 2960, type: 'sine', dur: 0.5, vol: 0.016, pan: 0.4, when: t, bus: 'echo' });
    a.tone({ freq: 4230, type: 'sine', dur: 0.35, vol: 0.01, pan: 0.4, when: t, bus: 'echo' });
  }

  // The soaring lead.
  const phrase = DESERT_MELODY_AT.get(step);
  if (lvl > 0.55 && phrase)
    reed(a, t, semitone(440, phrase.note), stepDur * phrase.len * 0.95, 0.028, 1700 + lvl * 1100);
}

export const DESERT_TRACK: TrackDef = {
  tempo: { menu: 92, game: 124 },
  progressions: {
    // Am - Dm - Bb - E: mysterious, the flattened second hanging over the menu.
    menu: [
      [0, 3, 7],
      [5, 8, 12],
      [1, 5, 8],
      [-5, -1, 2],
    ],
    // Am - Bb - Dm - E: the half-step lift and the pull home through E.
    game: [
      [0, 3, 7],
      [1, 5, 8],
      [5, 8, 12],
      [-5, -1, 2],
    ],
  },
  schedule: scheduleDesert,
};
