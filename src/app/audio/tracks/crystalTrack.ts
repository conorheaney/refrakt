import type { AudioEngine } from '../../../engine/audio/AudioEngine';
import { semitone, type StepContext, type TrackDef } from './trackKit';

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

export const CRYSTAL_TRACK: TrackDef = {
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
};
