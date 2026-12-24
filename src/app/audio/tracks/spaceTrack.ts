import { semitone, type StepContext, type TrackDef } from './trackKit';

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

export const SPACE_TRACK: TrackDef = {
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
};
