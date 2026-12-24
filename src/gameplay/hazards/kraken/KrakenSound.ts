import { clamp } from '../../../engine/core/math';
import type { EventBus } from '../../../engine/core/EventBus';
import type { GameEvents } from '../../events';
import type { HazardSound, SoundKit } from '../hazardSounds';
import krakenBoil from './sfx/kraken-boil.mp3';
import krakenBurst from './sfx/kraken-burst.mp3';
import krakenGrab from './sfx/kraken-grab.mp3';
import krakenHurt from './sfx/kraken-hurt.mp3';
import krakenRelease from './sfx/kraken-release.mp3';
import krakenSlam from './sfx/kraken-slam.mp3';
import krakenStir from './sfx/kraken-stir.mp3';
import krakenStrain from './sfx/kraken-strain.mp3';

/** The boil's recording swells for about this long before it falls away. */
const BOIL_SWELL = 1.25;

/**
 * The kraken's sound: a long groan from the deep as it stirs, the floor boiling where a tentacle is coming (swelling
 * just as it bursts through), a heavy wet blow as it comes down, its coils closing on the paddle and stretching at
 * each wrench, and its cry when it is wrenched off. Held, the music goes under water. Each falls back to a
 * synthesised version until its recording has loaded; all are scaled by the world's kraken volume.
 */
export class KrakenSound implements HazardSound {
  static readonly samples = {
    krakenBoil,
    krakenBurst,
    krakenGrab,
    krakenHurt,
    krakenRelease,
    krakenSlam,
    krakenStir,
    krakenStrain,
  };

  constructor(kit: SoundKit, events: EventBus<GameEvents>) {
    const audio = kit.audio;
    const vary = (by: number) => 1 - by + Math.random() * 2 * by;
    events.on('krakenStir', ({ volume: v }) => {
      if (v <= 0 || !kit.gate('krakenStir', 1)) return;
      if (audio.sample('krakenStir', { vol: 0.75 * v, rate: vary(0.05) })) return;
      audio.tone({ freq: 70, endFreq: 48, dur: 3, vol: 0.3 * v, type: 'sawtooth', attack: 0.8, filter: 260 });
    });
    events.on('krakenBoil', ({ x, time, volume: v }) => {
      if (v <= 0 || !kit.gate('krakenBoil', 0.1)) return;
      const pan = kit.pan(x);
      // Faster for a shorter warning, so it always swells to the burst.
      const rate = clamp(BOIL_SWELL / time, 0.8, 1.6);
      if (audio.sample('krakenBoil', { vol: 0.8 * v, pan, rate })) return;
      audio.noise({ dur: time, vol: 0.2 * v, filterType: 'bandpass', filter: 300, endFilter: 900, pan });
    });
    events.on('krakenBurst', ({ x, volume: v }) => {
      if (v <= 0 || !kit.gate('krakenBurst', 0.1)) return;
      const pan = kit.pan(x);
      if (audio.sample('krakenBurst', { vol: 0.6 * v, pan, rate: vary(0.08) })) return;
      audio.noise({ dur: 0.6, vol: 0.35 * v, filter: 1600, endFilter: 200, pan });
    });
    events.on('krakenSlam', ({ x, caught, volume: v }) => {
      if (v <= 0 || !kit.gate('krakenSlam', 0.05)) return;
      const pan = kit.pan(x);
      if (audio.sample('krakenSlam', { vol: (caught ? 0.65 : 0.8) * v, pan, rate: vary(0.07) })) return;
      audio.tone({ freq: 110, endFreq: 42, dur: 0.5, vol: 0.45 * v, type: 'sine', pan });
      audio.noise({ dur: 0.25, vol: 0.3 * v, filter: 900, endFilter: 200, pan });
    });
    events.on('krakenGrab', ({ x, volume: v }) => {
      if (!kit.enabled() || v <= 0) return;
      const pan = kit.pan(x);
      audio.muffleMusic(700, 0.7, 0.8);
      if (audio.sample('krakenGrab', { vol: 0.8 * v, pan })) return;
      audio.noise({ dur: 0.35, vol: 0.3 * v, filterType: 'bandpass', filter: 900, endFilter: 300, pan });
    });
    events.on('krakenWrench', ({ x, way, volume: v }) => {
      if (v <= 0 || !kit.gate('krakenWrench', 0.07)) return;
      const pan = kit.pan(x + way * 2);
      if (audio.sample('krakenStrain', { vol: 0.5 * v, pan, rate: (way > 0 ? 1.12 : 0.95) * vary(0.05) })) return;
      audio.noise({ dur: 0.18, vol: 0.18 * v, filterType: 'bandpass', filter: 1400, endFilter: 700, pan });
    });
    events.on('krakenRelease', ({ x, forced, volume: v }) => {
      if (v <= 0 || !kit.gate('krakenRelease', 0.1)) return;
      const pan = kit.pan(x);
      if (!audio.sample('krakenRelease', { vol: 0.8 * v, pan }))
        audio.noise({ dur: 0.4, vol: 0.2 * v, filterType: 'bandpass', filter: 500, endFilter: 1600, pan });
      if (!forced || audio.sample('krakenHurt', { vol: 0.6 * v, pan, rate: vary(0.08) })) return;
      audio.tone({ freq: 420, endFreq: 150, dur: 0.6, vol: 0.2 * v, type: 'sawtooth', filter: 900, pan });
    });
    events.on('krakenBrushed', ({ x, volume: v }) => {
      if (v <= 0 || !kit.gate('krakenBrushed', 0.15)) return;
      const pan = kit.pan(x);
      if (audio.sample('krakenStrain', { vol: 0.25 * v, pan, rate: 1.35 * vary(0.08) })) return;
      audio.noise({ dur: 0.12, vol: 0.08 * v, filterType: 'bandpass', filter: 1600, endFilter: 800, pan });
    });
  }
}
