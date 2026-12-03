import type { EventBus } from '../../../engine/core/EventBus';
import type { GameEvents } from '../../events';
import type { HazardSound, SoundKit } from '../hazardSounds';
import snakeBite from './sfx/snake-bite.wav';
import snakeRattle from './sfx/snake-rattle.wav';
import snakeStrike from './sfx/snake-strike.wav';

/**
 * Wall snakes' sound: a recorded rattle (with a breathy hiss on top) over the warning, a whoosh for the lunge and a
 * wet bite when it connects. Each falls back to a synthesised version until its clip has loaded. Every sound is
 * scaled by the world's snake volume (`volume`, snakeInfo.ts).
 */
export class SnakeSound implements HazardSound {
  static readonly samples = { snakeBite, snakeRattle, snakeStrike };

  constructor(kit: SoundKit, events: EventBus<GameEvents>) {
    const audio = kit.audio;
    events.on('snakeWarn', ({ x, volume: v }) => {
      if (v <= 0 || !kit.gate('snakeWarn', 0.2)) return;
      const pan = kit.pan(x);
      // The rattle lasts about as long as a first-level warning; it fades out around when the lunge begins.
      if (audio.sample('snakeRattle', { vol: 0.5 * v, pan, rate: 0.95 + Math.random() * 0.1, dur: 0.6 })) {
        audio.noise({ dur: 0.55, vol: 0.14 * v, filterType: 'highpass', filter: 4200, endFilter: 6500, pan });
      } else {
        audio.noise({ dur: 0.6, vol: 0.3 * v, filterType: 'highpass', filter: 4200, endFilter: 6500, pan });
        audio.noise({ dur: 0.45, vol: 0.14 * v, filterType: 'bandpass', filter: 7000, pan });
      }
    });
    events.on('snakeStrike', ({ x, volume: v }) => {
      if (v <= 0 || !kit.gate('snakeStrike', 0.1)) return;
      const pan = kit.pan(x);
      if (!audio.sample('snakeStrike', { vol: 0.6 * v, pan, rate: 1.1 + Math.random() * 0.15 })) {
        audio.noise({ dur: 0.12, vol: 0.35 * v, filterType: 'bandpass', filter: 1800, endFilter: 600, pan });
      }
    });
    events.on('paddleBitten', ({ x, volume: v }) => {
      if (!kit.enabled() || v <= 0) return;
      const pan = kit.pan(x);
      if (audio.sample('snakeBite', { vol: 0.7 * v, pan, rate: 0.85 })) {
        // A sour, sinking tone under the bite.
        audio.tone({ freq: 620, endFreq: 300, dur: 0.7, vol: 0.12 * v, type: 'sine', pan });
        audio.tone({ freq: 180, endFreq: 70, dur: 0.4, vol: 0.25 * v, type: 'sawtooth', filter: 700, pan });
      } else {
        audio.tone({ freq: 240, endFreq: 90, dur: 0.35, vol: 0.3 * v, type: 'sawtooth', filter: 900, pan });
        audio.tone({ freq: 620, endFreq: 380, dur: 0.5, vol: 0.08 * v, type: 'sine', pan });
        audio.noise({ dur: 0.15, vol: 0.2 * v, filter: 3000, pan });
      }
    });
  }
}
