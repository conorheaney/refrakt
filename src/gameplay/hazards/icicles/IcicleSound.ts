import type { EventBus } from '../../../engine/core/EventBus';
import type { GameEvents } from '../../events';
import type { HazardSound, SoundKit } from '../hazardSounds';

/** Falling icicles' sound (gameplay/hazards/icicles/icicles.ts), all synthesised: no recordings to load. */
export class IcicleSound implements HazardSound {
  static readonly samples = {};

  constructor(kit: SoundKit, events: EventBus<GameEvents>) {
    const audio = kit.audio;
    events.on('icicleWarn', ({ x }) => {
      if (!kit.gate('icicleWarn', 0.2)) return;
      const pan = kit.pan(x);
      const t = audio.context!.currentTime;
      // Ice cracking: a few dry ticks, then a bright glint.
      for (let i = 0; i < 4; i++) {
        audio.noise({
          dur: 0.025,
          vol: 0.09 - i * 0.015,
          filterType: 'bandpass',
          filter: 2600 + Math.random() * 1800,
          pan,
          when: t + i * (0.05 + Math.random() * 0.05),
        });
      }
      audio.tone({ freq: 3136, dur: 0.35, vol: 0.035, attack: 0.002, pan, when: t + 0.22 });
    });
    events.on('icicleFall', ({ x }) => {
      if (kit.gate('icicleFall', 0.1))
        audio.tone({ freq: 2200, endFreq: 700, dur: 0.6, vol: 0.04, attack: 0.05, pan: kit.pan(x) });
    });
    events.on('icicleKnocked', ({ x }) => {
      if (!kit.gate('icicleKnocked', 0.08)) return;
      const pan = kit.pan(x);
      const t = audio.context!.currentTime;
      // The snap: a hard, bright crack with a short crunch of ice under it, and a woody knock for weight.
      audio.noise({ dur: 0.035, vol: 0.32, filterType: 'highpass', filter: 5200, pan, when: t });
      audio.noise({ dur: 0.14, vol: 0.2, filterType: 'bandpass', filter: 2400, endFilter: 700, pan, when: t + 0.004 });
      audio.tone({ freq: 900, endFreq: 260, dur: 0.09, vol: 0.12, type: 'triangle', attack: 0.001, pan, when: t });
      // Glassy ring of the freed spike: inharmonic partials like a struck bar, each fading at its own rate.
      const base = 1650 + Math.random() * 350;
      audio.tone({ freq: base, dur: 0.9, vol: 0.05, attack: 0.002, pan, when: t + 0.01 });
      audio.tone({ freq: base * 2.76, dur: 0.55, vol: 0.03, attack: 0.002, pan, when: t + 0.01 });
      audio.tone({ freq: base * 5.4, dur: 0.3, vol: 0.018, attack: 0.002, pan, when: t + 0.01 });
      // Chips and grains of ice skittering after it.
      for (let i = 0; i < 6; i++) {
        audio.noise({
          dur: 0.018,
          vol: 0.07 - i * 0.008,
          filterType: 'bandpass',
          filter: 4500 + Math.random() * 3500,
          pan,
          when: t + 0.05 + i * (0.03 + Math.random() * 0.05),
        });
      }
      // A soft rush of air as it drops.
      audio.noise({ dur: 0.5, vol: 0.05, filterType: 'bandpass', filter: 1800, endFilter: 600, pan, when: t + 0.06 });
    });
    events.on('icicleShatter', ({ x, byBall }) => {
      if (!kit.gate('icicleShatter', 0.06)) return;
      const pan = kit.pan(x);
      const t = audio.context!.currentTime;
      audio.noise({ dur: 0.22, vol: byBall ? 0.22 : 0.17, filterType: 'highpass', filter: 3200, pan, when: t });
      // Glassy pieces tinkling as they scatter, high in A minor pentatonic.
      const notes = [1760, 2093, 2349, 2637, 3136];
      for (let i = 0; i < 4; i++) {
        audio.tone({
          freq: notes[Math.floor(Math.random() * notes.length)],
          dur: 0.18,
          vol: 0.035,
          attack: 0.002,
          pan,
          when: t + 0.02 + i * (0.03 + Math.random() * 0.04),
        });
      }
    });
    events.on('paddleStruck', ({ x }) => {
      if (!kit.enabled()) return;
      const pan = kit.pan(x);
      // Ice smashing on the paddle, a dull thud, and a short low wobble as it rocks.
      audio.noise({ dur: 0.25, vol: 0.28, filterType: 'highpass', filter: 3000, pan });
      audio.tone({ freq: 160, endFreq: 70, dur: 0.25, vol: 0.28, pan });
      audio.tone({ freq: 520, endFreq: 380, dur: 0.45, vol: 0.05, attack: 0.01, type: 'triangle', pan });
    });
  }
}
