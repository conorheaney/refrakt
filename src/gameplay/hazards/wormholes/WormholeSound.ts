import type { EventBus } from '../../../engine/core/EventBus';
import type { GameEvents } from '../../events';
import type { HazardSound, SoundKit } from '../hazardSounds';

/**
 * Wormholes' sound (gameplay/hazards/wormholes/wormholes.ts), synthesised: a whoosh rushing up as one snaps open, and
 * one falling away as it shuts, from where it is. An exit's are a little higher, so the ball's return stands out.
 * Swallowing and spitting out a ball are heard in the whooshes that go with them, with a soft thump under each.
 */
export class WormholeSound implements HazardSound {
  static readonly samples = {};

  constructor(kit: SoundKit, events: EventBus<GameEvents>) {
    const audio = kit.audio;
    /** A band of air sweeping from one pitch to another, with a lower, wider one under it for body. */
    const whoosh = (x: number, from: number, to: number, attack: number, release: number, vol: number): void => {
      const pan = kit.pan(x);
      const air = { source: 'noise', filterType: 'bandpass', attack, hold: 0.02, release, pan } as const;
      audio.swell({ ...air, filter: from, endFilter: to, q: 1.4, vol });
      audio.swell({ ...air, filter: from * 0.4, endFilter: to * 0.4, q: 0.8, vol: vol * 0.8 });
    };
    const thump = (x: number, vol: number): void =>
      audio.tone({ freq: 95, endFreq: 48, dur: 0.28, vol, type: 'sine', attack: 0.008, pan: kit.pan(x) * 0.5 });

    events.on('wormholeAppear', ({ x, exit, volume }) => {
      if (kit.gate('wormholeAppear', 0.08)) whoosh(x, exit ? 520 : 380, exit ? 3400 : 2600, 0.16, 0.4, 0.7 * volume);
    });
    events.on('wormholeVanish', ({ x, exit, volume }) => {
      if (kit.gate('wormholeVanish', 0.08)) whoosh(x, exit ? 2800 : 2200, exit ? 420 : 300, 0.07, 0.5, 0.6 * volume);
    });
    events.on('wormholeCatch', ({ x, volume }) => {
      if (kit.gate('wormholeCatch', 0.08)) thump(x, 0.3 * volume);
    });
    events.on('wormholeSpit', ({ x, volume }) => {
      if (kit.gate('wormholeSpit', 0.08)) thump(x, 0.34 * volume);
    });
  }
}
