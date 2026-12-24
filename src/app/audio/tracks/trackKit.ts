import type { AudioEngine } from '../../../engine/audio/AudioEngine';

export type MusicMode = 'menu' | 'game';

/** A track: its speed, its chords and the function that plays it, a step at a time. */
export interface TrackDef {
  /** Beats a minute; a bar is four of them. */
  readonly tempo: Readonly<Record<MusicMode, number>>;
  /** Steps in a beat: 4 unless given (3 swings along in 12/8). */
  readonly beat?: number;
  /** One chord a bar, as semitone offsets from A; the track loops when they run out. */
  readonly progressions: Readonly<Record<MusicMode, readonly (readonly number[])[]>>;
  readonly schedule: (s: StepContext) => void;
}

/** Everything a track needs to schedule one step: a 16th note, or a third of a beat in a track in threes. */
export interface StepContext {
  readonly a: AudioEngine;
  /** Counted from the start of the progression (four bars of sixteen steps in most tracks: 0-63). */
  readonly step: number;
  /** Step within the bar, 0-15 (0-11 in threes). */
  readonly pos: number;
  readonly t: number;
  readonly stepDur: number;
  /** Current intensity, 0-1. */
  readonly lvl: number;
  /** This bar's chord, as semitone offsets from A. */
  readonly chord: readonly number[];
}

export function semitone(base: number, n: number): number {
  return base * Math.pow(2, n / 12);
}

/** A pair of slightly detuned horns. */
export function brass(a: AudioEngine, t: number, freq: number, dur: number, vol: number, filter: number): void {
  for (const [detune, pan] of [
    [0.995, -0.2],
    [1.005, 0.2],
  ] as const) {
    a.tone({ freq: freq * detune, type: 'sawtooth', dur, attack: 0.035, vol, filter, pan, when: t, bus: 'music' });
  }
}
