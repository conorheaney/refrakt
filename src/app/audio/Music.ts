import type { AudioEngine } from '../../engine/audio/AudioEngine';
import type { MusicTrackId } from '../../content/musicTracks';
import { scheduleAbyss } from './abyssTrack';
import { scheduleDesert } from './desertTrack';
import { brass, semitone, type StepContext } from './trackKit';

export type MusicMode = 'menu' | 'game';

interface TrackDef {
  /** Beats a minute; a bar is four of them. */
  readonly tempo: Readonly<Record<MusicMode, number>>;
  /** Steps in a beat: 4 unless given (3 swings along in 12/8). */
  readonly beat?: number;
  /** One chord a bar, as semitone offsets from A; the track loops when they run out. */
  readonly progressions: Readonly<Record<MusicMode, readonly (readonly number[])[]>>;
  readonly schedule: (s: StepContext) => void;
}

/**
 * How far ahead (seconds) notes are scheduled. The scheduler runs once per display frame, so a main-thread stall
 * longer than this (shader compiles on a world switch, a slow frame) would leave a gap; changes of intensity or
 * mode are heard up to this much later, which their gradual fades hide.
 */
const LOOKAHEAD = 0.35;

// ------------------------------------------------------------------ Space: driving synth track

const SPACE_ARP: readonly number[] = [0, 1, 2, 3, 2, 1, 4, 2];

function scheduleSpace({ a, pos, t, stepDur, lvl, chord }: StepContext): void {
  const root = chord[0];

  // Pad: one soft chord per bar, always present.
  if (pos === 0) {
    const bar = stepDur * 16;
    for (let i = 0; i < chord.length; i++) {
      a.tone({
        freq: semitone(220, chord[i]) * (i === 1 ? 1.003 : 1),
        type: 'sawtooth',
        dur: bar * 1.05,
        attack: bar * 0.3,
        vol: 0.035,
        filter: 500 + lvl * 1300,
        pan: (i - 1) * 0.4,
        when: t,
        bus: 'music',
      });
    }
  }

  // Kick: four on the floor.
  if (lvl > 0.22 && pos % 4 === 0) {
    a.tone({ freq: 150, endFreq: 42, dur: 0.22, vol: 0.5, when: t, bus: 'music' });
  }

  // Hats: off-beats, then 16ths when things heat up.
  if (lvl > 0.32 && pos % 4 === 2) {
    a.noise({ dur: 0.05, vol: 0.12, filterType: 'highpass', filter: 7000, when: t, bus: 'music' });
  } else if (lvl > 0.72 && pos % 2 === 1) {
    a.noise({ dur: 0.03, vol: 0.05, filterType: 'highpass', filter: 9000, when: t, bus: 'music' });
  }

  // Snare on 2 and 4.
  if (lvl > 0.5 && (pos === 4 || pos === 12)) {
    a.noise({ dur: 0.16, vol: 0.22, filterType: 'bandpass', filter: 1800, when: t, bus: 'music' });
    a.tone({ freq: 190, endFreq: 120, dur: 0.1, vol: 0.14, type: 'triangle', when: t, bus: 'music' });
  }

  // Bass: driving 8ths with an octave hop.
  if (lvl > 0.16 && pos % 2 === 0) {
    const octave = pos % 8 === 6 ? 12 : 0;
    a.tone({
      freq: semitone(55, root + octave),
      type: 'sawtooth',
      dur: stepDur * 1.7,
      vol: 0.2,
      filter: 260 + lvl * 620,
      when: t,
      bus: 'music',
    });
  }

  // Arpeggio through the echo bus.
  if (lvl > 0.4 && (lvl > 0.62 || pos % 2 === 0)) {
    const idx = SPACE_ARP[pos % SPACE_ARP.length];
    const note = chord[idx % 3] + 12 * Math.floor(idx / 3);
    a.tone({
      freq: semitone(440, note),
      type: 'square',
      dur: stepDur * 0.9,
      vol: 0.028 + lvl * 0.02,
      filter: 1800 + lvl * 2600,
      pan: pos % 2 === 0 ? -0.35 : 0.35,
      when: t,
      bus: 'echo',
    });
  }
}

// ------------------------------------------------------------------ Forest: organic synth-electronica

/** Glassy plucks cascade down two octaves of chord tones and back, like water over stones. */
const FOREST_RIPPLE: readonly number[] = [6, 4, 5, 3, 4, 2, 3, 1, 2, 0, 1, 3, 2, 4, 3, 5];

function scheduleForest({ a, step, pos, t, stepDur, lvl, chord }: StepContext): void {
  const root = chord[0];

  // Pad: pairs of detuned triangles for a soft, shimmering wash whose filter opens with intensity.
  if (pos === 0) {
    const bar = stepDur * 16;
    for (let i = 0; i < chord.length; i++) {
      for (const detune of [0.996, 1.004]) {
        a.tone({
          freq: semitone(220, chord[i]) * detune,
          type: 'triangle',
          dur: bar * 1.08,
          attack: bar * 0.35,
          vol: 0.03,
          filter: 600 + lvl * 1800,
          pan: (i - 1) * 0.45 + (detune - 1) * 60,
          when: t,
          bus: 'music',
        });
      }
    }
  }

  // Soft, round kick: four on the floor.
  if (lvl > 0.22 && pos % 4 === 0) {
    a.tone({ freq: 120, endFreq: 45, dur: 0.26, vol: 0.42, type: 'sine', when: t, bus: 'music' });
  }

  // Leaf-rustle hats: band-passed noise on the off-beats, rippling 16ths at high intensity.
  if (lvl > 0.32 && pos % 4 === 2) {
    a.noise({
      dur: 0.08,
      vol: 0.08,
      filterType: 'bandpass',
      filter: 6000,
      endFilter: 4200,
      pan: 0.3,
      when: t,
      bus: 'music',
    });
  } else if (lvl > 0.7 && pos % 2 === 1) {
    a.noise({ dur: 0.035, vol: 0.035, filterType: 'bandpass', filter: 8000, pan: -0.3, when: t, bus: 'music' });
  }

  // Clap on 2 and 4: two quick bursts a few milliseconds apart for a natural flam.
  if (lvl > 0.5 && (pos === 4 || pos === 12)) {
    a.noise({ dur: 0.05, vol: 0.12, filterType: 'bandpass', filter: 1500, when: t, bus: 'music' });
    a.noise({ dur: 0.14, vol: 0.14, filterType: 'bandpass', filter: 1300, when: t + 0.014, bus: 'echo' });
  }

  // Bass: sine sub with a rounded triangle on a syncopated pattern, octave hop near the end of the bar.
  if (lvl > 0.16 && (pos === 0 || pos === 3 || pos === 6 || pos === 10 || pos === 12)) {
    const note = root + (pos === 10 ? 12 : 0);
    a.tone({ freq: semitone(55, note), type: 'sine', dur: stepDur * 1.8, vol: 0.22, when: t, bus: 'music' });
    a.tone({
      freq: semitone(55, note),
      type: 'triangle',
      dur: stepDur * 1.4,
      vol: 0.08,
      filter: 300 + lvl * 500,
      when: t,
      bus: 'music',
    });
  }

  // Glassy plucks rippling through the echo: sine plus a quiet octave partial for sparkle.
  if (lvl > 0.38 && (lvl > 0.62 || pos % 2 === 0)) {
    const idx = FOREST_RIPPLE[pos];
    const note = chord[idx % 3] + 12 * Math.floor(idx / 3);
    const freq = semitone(440, note);
    const pan = Math.sin(step * 0.4) * 0.6;
    a.tone({ freq, type: 'sine', dur: 0.2, vol: 0.045 + lvl * 0.02, pan, when: t, bus: 'echo' });
    a.tone({ freq: freq * 2, type: 'sine', dur: 0.07, vol: 0.012, pan, when: t, bus: 'echo' });
  }

  // Water droplets: little rising blips scattered on a fixed, irregular pattern.
  if (lvl > 0.3 && (step * 7) % 11 === 3) {
    a.tone({
      freq: 1500 + (step % 5) * 180,
      endFreq: 2600,
      dur: 0.06,
      vol: 0.03,
      type: 'sine',
      pan: ((step % 7) - 3) * 0.2,
      when: t,
      bus: 'echo',
    });
  }

  // Counter-melody at high intensity: the chord's top note held over each half bar, an octave up.
  if (lvl > 0.7 && pos % 8 === 0) {
    a.tone({
      freq: semitone(440, chord[2] + (pos === 8 ? 2 : 0)),
      type: 'triangle',
      dur: stepDur * 7.5,
      attack: 0.12,
      vol: 0.04,
      filter: 2400,
      pan: -0.15,
      when: t,
      bus: 'echo',
    });
  }
}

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

// ------------------------------------------------------------------ Crystal: fast music-box electronica

/** Music-box arpeggio: chord-tone indices (3+ climb an octave) up and down two octaves across the bar. */
const CRYSTAL_ARP: readonly number[] = [0, 1, 2, 3, 4, 5, 4, 3, 1, 2, 3, 4, 5, 4, 3, 2];
/** Broken-beat kick: the downbeat, a skip before beat 3, and a push into the next bar. */
const CRYSTAL_KICK = new Set([0, 6, 10]);
/** Bright bell lead at high intensity over Am - C - G - F: [step 0-63, semitones above A4, length in steps]. */
const CRYSTAL_MELODY: readonly (readonly [number, number, number])[] = [
  [0, 12, 3],
  [3, 15, 3],
  [6, 19, 2],
  [8, 17, 4],
  [12, 15, 4],
  [16, 15, 3],
  [19, 19, 3],
  [22, 22, 2],
  [24, 19, 8],
  [32, 14, 3],
  [35, 17, 3],
  [38, 22, 2],
  [40, 19, 4],
  [44, 17, 4],
  [48, 15, 3],
  [51, 17, 3],
  [54, 19, 2],
  [56, 12, 8],
];
const CRYSTAL_MELODY_AT = new Map(CRYSTAL_MELODY.map(([step, note, len]) => [step, { note, len }]));

/** A small glassy bell: a sine with a faint inharmonic partial, like struck ice or a glockenspiel. */
function iceBell(a: AudioEngine, t: number, freq: number, vol: number, dur: number, pan: number): void {
  a.tone({ freq, type: 'sine', dur, attack: 0.002, vol, pan, when: t, bus: 'music' });
  a.tone({
    freq: freq * 2.76,
    type: 'sine',
    dur: dur * 0.3,
    attack: 0.002,
    vol: vol * 0.28,
    pan,
    when: t,
    bus: 'music',
  });
}

function scheduleCrystal({ a, step, pos, t, stepDur, lvl, chord }: StepContext): void {
  const root = chord[0];

  // Pad: detuned sine pairs, a soft shimmering bed that opens up a little with intensity.
  if (pos === 0) {
    const bar = stepDur * 16;
    for (let i = 0; i < chord.length; i++) {
      for (const detune of [0.997, 1.003]) {
        a.tone({
          freq: semitone(220, chord[i]) * detune,
          type: 'sine',
          dur: bar * 1.05,
          attack: bar * 0.2,
          vol: 0.028 + lvl * 0.01,
          pan: (i - 1) * 0.4 + (detune - 1) * 80,
          when: t,
          bus: 'music',
        });
      }
    }
  }

  // Music-box arpeggio: a plucked sine with a faint tine overtone, 8ths at first, racing 16ths as things heat up.
  if (lvl > 0.14 && (pos % 2 === 0 || lvl > 0.45)) {
    const idx = CRYSTAL_ARP[pos];
    const note = chord[idx % 3] + 12 * Math.floor(idx / 3);
    const freq = semitone(440, note);
    const pan = Math.sin(step * 0.5) * 0.45;
    a.tone({
      freq,
      type: 'sine',
      dur: 0.16,
      attack: 0.002,
      vol: pos % 4 === 0 ? 0.06 : 0.042,
      pan,
      when: t,
      bus: 'music',
    });
    a.tone({ freq: freq * 3, type: 'sine', dur: 0.04, attack: 0.002, vol: 0.01, pan, when: t, bus: 'music' });
  }

  // Ice chimes on every beat keep time; the downbeat rings brightest.
  if (lvl > 0.18 && pos % 4 === 0) {
    const beat = pos >> 2;
    const note = chord[beat === 0 ? 2 : beat % 2] + 12;
    iceBell(a, t, semitone(440, note), beat === 0 ? 0.05 : 0.032, 0.6, beat % 2 === 0 ? -0.35 : 0.35);
  }

  // Kick: a broken beat.
  if (lvl > 0.24 && CRYSTAL_KICK.has(pos)) {
    a.tone({ freq: 130, endFreq: 42, dur: 0.2, vol: 0.42, type: 'sine', when: t, bus: 'music' });
  }

  // Snare on 2 and 4 (a frosty bandpassed snap), with ghost notes leading into them at high intensity.
  if (lvl > 0.45 && (pos === 4 || pos === 12)) {
    a.noise({ dur: 0.12, vol: 0.17, filterType: 'bandpass', filter: 2400, endFilter: 1500, when: t, bus: 'music' });
    a.tone({ freq: 210, endFreq: 140, dur: 0.07, vol: 0.1, type: 'triangle', when: t, bus: 'music' });
  } else if (lvl > 0.75 && (pos === 7 || pos === 15)) {
    a.noise({ dur: 0.05, vol: 0.06, filterType: 'bandpass', filter: 2600, when: t, bus: 'music' });
  }

  // Hats: 8ths, then running 16ths with accented off-beats.
  if (lvl > 0.32 && (pos % 2 === 0 || lvl > 0.62)) {
    const accent = pos % 4 === 2;
    a.noise({
      dur: accent ? 0.045 : 0.025,
      vol: accent ? 0.08 : 0.04,
      filterType: 'highpass',
      filter: 9000,
      pan: 0.25,
      when: t,
      bus: 'music',
    });
  }

  // Bass: pulsing 8ths that bounce between the root and its octave.
  if (lvl > 0.16 && pos % 2 === 0) {
    const note = root + (pos % 4 === 2 ? 12 : 0);
    a.tone({
      freq: semitone(55, note),
      type: 'triangle',
      dur: stepDur * 1.5,
      vol: 0.2,
      filter: 300 + lvl * 600,
      when: t,
      bus: 'music',
    });
    if (pos % 4 === 0)
      a.tone({ freq: semitone(55, root), type: 'sine', dur: stepDur * 1.8, vol: 0.14, when: t, bus: 'music' });
  }

  // Bright bell lead through the echo at high intensity.
  const phrase = CRYSTAL_MELODY_AT.get(step);
  if (lvl > 0.6 && phrase) {
    const freq = semitone(440, phrase.note);
    a.tone({
      freq,
      type: 'triangle',
      dur: stepDur * phrase.len * 0.9,
      attack: 0.01,
      vol: 0.045,
      filter: 3200,
      pan: 0.1,
      when: t,
      bus: 'echo',
    });
    a.tone({ freq: freq * 2, type: 'sine', dur: 0.12, attack: 0.002, vol: 0.012, pan: 0.1, when: t, bus: 'echo' });
  }
}

const TRACKS: Readonly<Record<MusicTrackId, TrackDef>> = {
  space: {
    tempo: { menu: 104, game: 122 },
    progressions: {
      menu: [
        [0, 3, 7],
        [-4, 0, 3],
        [3, 7, 10],
        [-2, 2, 5],
      ],
      game: [
        [0, 3, 7],
        [-4, 0, 3],
        [3, 7, 10],
        [-2, 2, 5],
      ],
    },
    schedule: scheduleSpace,
  },
  forest: {
    tempo: { menu: 100, game: 120 },
    progressions: {
      // Am - F - Dm - Em: floating and gentle.
      menu: [
        [0, 3, 7],
        [-4, 0, 3],
        [5, 8, 12],
        [-5, -2, 2],
      ],
      // Am - C - G - D: a bright Dorian lift for play.
      game: [
        [0, 3, 7],
        [3, 7, 10],
        [-2, 2, 5],
        [5, 9, 12],
      ],
    },
    schedule: scheduleForest,
  },
  jungle: {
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
  },
  crystal: {
    tempo: { menu: 108, game: 132 },
    progressions: {
      // Am - Em - F - C: bright and open.
      menu: [
        [0, 3, 7],
        [-5, -2, 2],
        [-4, 0, 3],
        [3, 7, 10],
      ],
      // Am - C - G - F: a quick, glittering climb and fall.
      game: [
        [0, 3, 7],
        [3, 7, 10],
        [-2, 2, 5],
        [-4, 0, 3],
      ],
    },
    schedule: scheduleCrystal,
  },
  desert: {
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
  },
  abyss: {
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
  },
};

/**
 * Generative, adaptive soundtrack. A step sequencer schedules
 * synthesised parts slightly ahead of the audio clock. Layers fade in as
 * `intensity` rises (combo, level progress), so the music follows the
 * action without any pre-rendered stems. Each world picks a `track`.
 */
export class Music {
  mode: MusicMode = 'menu';
  private currentTrack: MusicTrackId = 'space';
  private intensity = 0.15;
  private targetIntensity = 0.15;
  private nextTime = 0;
  private step = 0;

  constructor(private readonly audio: AudioEngine) {}

  get track(): MusicTrackId {
    return this.currentTrack;
  }

  /** Switch soundtrack; a new track starts from its first bar. */
  set track(id: MusicTrackId) {
    if (id === this.currentTrack) return;
    this.currentTrack = id;
    this.step = 0;
  }

  /** 0 = ambient pad only, 1 = everything firing. */
  setIntensity(value: number): void {
    this.targetIntensity = Math.max(0, Math.min(1, value));
  }

  private get stepDuration(): number {
    const { tempo, beat = 4 } = TRACKS[this.currentTrack];
    return 60 / tempo[this.mode] / beat;
  }

  /** First step after the requested delay. Work back from the end of the look-ahead window. */
  cueTiming(delay: number): { start: number; step: number } {
    const earliest = (this.audio.context?.currentTime ?? 0) + delay;
    const step = this.stepDuration;
    const stepsBack = Math.max(0, Math.floor((this.nextTime - earliest) / step));
    return { start: Math.max(earliest, this.nextTime - stepsBack * step), step };
  }

  /** Call once per frame; schedules any steps that fall inside the look-ahead window. */
  update(): void {
    const ctx = this.audio.context;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (this.nextTime < now - 0.2) this.nextTime = now + 0.06; // resync after a stall
    const track = TRACKS[this.currentTrack];
    const stepDur = this.stepDuration;
    const barSteps = 4 * (track.beat ?? 4);
    const chords = track.progressions[this.mode];
    const loop = barSteps * chords.length;
    // The menu's progression may be shorter than the one just left.
    this.step %= loop;
    while (this.nextTime < now + LOOKAHEAD) {
      this.intensity += (this.targetIntensity - this.intensity) * 0.1;
      track.schedule({
        a: this.audio,
        step: this.step,
        pos: this.step % barSteps,
        t: this.nextTime,
        stepDur,
        lvl: this.intensity,
        chord: chords[Math.floor(this.step / barSteps)],
      });
      this.nextTime += stepDur;
      this.step = (this.step + 1) % loop;
    }
  }
}
