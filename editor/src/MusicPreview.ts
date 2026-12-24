import { Music } from '../../src/app/audio/Music';
import { renderMusic, toWav } from '../../src/app/audio/renderMusic';
import type { MusicMode } from '../../src/app/audio/tracks/trackKit';
import { MUSIC_TRACKS, type MusicTrackId } from '../../src/content/musicTracks';
import { AudioEngine } from '../../src/engine/audio/AudioEngine';
import { button, download, el, input } from './dom';

const percent = (n: number): string => `${Math.round(n * 100)}%`;

/**
 * The World dialog's music controls: hear the world's soundtrack live, in either part (menu or level) at any
 * intensity, or save a recording of it.
 */
export class MusicPreview {
  /** Made at the first Listen: a browser only lets sound start from a click. */
  private player: { readonly audio: AudioEngine; readonly music: Music } | null = null;
  /** The animation frame keeping it playing; 0 when stopped. */
  private frame = 0;

  constructor(
    private readonly track: () => MusicTrackId,
    private readonly status: (message: string, error?: boolean) => void,
  ) {
    el('listen').addEventListener('click', () => (this.frame ? this.stop() : this.listen()));
    el('music-mode').addEventListener('change', () => {
      if (this.player) this.player.music.mode = this.mode;
    });
    el('music-intensity').addEventListener('input', () => {
      this.showIntensity();
      this.player?.music.setIntensity(this.intensity);
    });
    el('record').addEventListener('click', () => void this.record());
    this.showIntensity();
  }

  /** The world, or its choice of music, may have changed: play the track it has now. */
  follow(): void {
    if (this.player) this.player.music.track = this.track();
  }

  stop(): void {
    if (!this.frame) return;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    const audio = this.player?.audio;
    if (audio && !audio.isMuted) audio.toggleMute();
    el('listen').setAttribute('aria-pressed', 'false');
    el('listen').textContent = '▶ Listen';
  }

  private get mode(): MusicMode {
    return el<HTMLSelectElement>('music-mode').value === 'menu' ? 'menu' : 'game';
  }

  private get intensity(): number {
    return Number(input('music-intensity').value);
  }

  private showIntensity(): void {
    el('music-intensity-value').textContent = percent(this.intensity);
  }

  private listen(): void {
    if (!this.player) {
      const engine = new AudioEngine();
      this.player = { audio: engine, music: new Music(engine) };
    }
    const { audio, music } = this.player;
    audio.unlock();
    if (audio.isMuted) audio.toggleMute();
    music.track = this.track();
    music.mode = this.mode;
    music.setIntensity(this.intensity);
    const tick = (): void => {
      music.update();
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
    el('listen').setAttribute('aria-pressed', 'true');
    el('listen').textContent = '■ Stop';
  }

  /**
   * A minute of the chosen part, easing in from a calm start to the chosen intensity over the first 15 seconds so
   * every layer can be heard arriving.
   */
  private async record(): Promise<void> {
    const { mode, intensity } = this;
    const track = this.track();
    const label = MUSIC_TRACKS.find((item) => item.id === track)?.label.split(' — ')[0] ?? track;
    const part = mode === 'game' ? 'level' : mode;
    const record = button('record');
    record.disabled = true;
    record.textContent = 'Recording…';
    try {
      const buffer = await renderMusic(track, [
        { mode, seconds: 15, from: Math.min(intensity, 0.2), to: intensity },
        { mode, seconds: 45, from: intensity, to: intensity },
      ]);
      download(toWav(buffer), `${label} - ${part} - ${percent(intensity)}.wav`);
      this.status(`Saved a one-minute recording of ${label} (${part}, ${percent(intensity)}) to your downloads.`);
    } catch (error) {
      this.status(`Could not record the music: ${error instanceof Error ? error.message : String(error)}`, true);
    } finally {
      record.disabled = false;
      record.textContent = 'Save recording';
    }
  }
}
