import { semitone, type StepContext, type TrackDef } from './trackKit';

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

export const FOREST_TRACK: TrackDef = {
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
};
