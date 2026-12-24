import type { AudioEngine } from '../../engine/audio/AudioEngine';
import type { MusicTrackId } from '../../content/musicTracks';
import { ABYSS_TRACK } from './tracks/abyssTrack';
import { CRYSTAL_TRACK } from './tracks/crystalTrack';
import { DESERT_TRACK } from './tracks/desertTrack';
import { FOREST_TRACK } from './tracks/forestTrack';
import { JUNGLE_TRACK } from './tracks/jungleTrack';
import { SPACE_TRACK } from './tracks/spaceTrack';
import type { MusicMode, TrackDef } from './tracks/trackKit';

/**
 * How far ahead (seconds) notes are scheduled. The scheduler runs once per display frame, so a main-thread stall
 * longer than this (shader compiles on a world switch, a slow frame) would leave a gap; changes of intensity or
 * mode are heard up to this much later, which their gradual fades hide.
 */
const LOOKAHEAD = 0.35;

/** Every track, by the name a world gives it; each is its own file in tracks/. */
const TRACKS: Readonly<Record<MusicTrackId, TrackDef>> = {
  space: SPACE_TRACK,
  forest: FOREST_TRACK,
  jungle: JUNGLE_TRACK,
  crystal: CRYSTAL_TRACK,
  desert: DESERT_TRACK,
  abyss: ABYSS_TRACK,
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
