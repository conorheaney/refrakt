import { inPlay } from '../../balls/inPlay';
import type { EventBus } from '../../../engine/core/EventBus';
import type { GameEvents } from '../../events';
import type { World } from '../../World';
import type { HazardSound, SoundKit } from '../hazardSounds';
import wormholeCatch from './sfx/wormhole-catch.mp3';
import wormholeClose from './sfx/wormhole-close.mp3';
import wormholeHum from './sfx/wormhole-hum.mp3';
import wormholeOpen from './sfx/wormhole-open.mp3';
import wormholePull from './sfx/wormhole-pull.mp3';
import wormholeSpit from './sfx/wormhole-spit.mp3';

/** The hum's level with one fully open, how much a ball close to an entrance adds, and from how far (world units). */
const HUM = 0.1;
const HUM_NEAR = 0.16;
const NEAR = 8;
/** ...and while a ball is inside, with nothing open. */
const HUM_INSIDE = 0.12;
/** Length of the pull's recording (seconds): it peaks at its very end, as the ball bursts out. */
const PULL = 2.4;

/**
 * Wormholes' sound (gameplay/hazards/wormholes/wormholes.ts), from where each is: a deep whoosh as one snaps open and
 * another as it shuts (an exit's higher), over a hum that follows the one that is out and grows as a ball nears it.
 * A swallowed ball goes with a boom, and the music sinks as if heard from inside while a pull rises, until the ball
 * bursts out. If a recording has not loaded, a synthesised whoosh or thump stands in.
 */
export class WormholeSound implements HazardSound {
  static readonly samples = { wormholeCatch, wormholeClose, wormholeHum, wormholeOpen, wormholePull, wormholeSpit };

  /** The hum as last asked for (before sound being off or paused), in steps of 1/50. */
  private level = 0;

  constructor(
    private readonly kit: SoundKit,
    events: EventBus<GameEvents>,
  ) {
    const audio = kit.audio;
    /** The stand-in whoosh: a band of air sweeping from one pitch to another. */
    const whoosh = (pan: number, filter: number, endFilter: number, attack: number, vol: number): void =>
      audio.swell({
        source: 'noise',
        filterType: 'bandpass',
        filter,
        endFilter,
        q: 1.2,
        vol,
        attack,
        hold: 0.02,
        release: 0.45,
        pan,
      });
    const thump = (pan: number, vol: number): void =>
      audio.tone({ freq: 95, endFreq: 48, dur: 0.28, vol, type: 'sine', attack: 0.008, pan });

    events.on('wormholeAppear', ({ x, exit, volume }) => {
      if (!kit.gate('wormholeAppear', 0.08)) return;
      const pan = kit.pan(x);
      if (!audio.sample('wormholeOpen', { vol: 0.5 * volume, rate: exit ? 1.18 : 1, pan }))
        whoosh(pan, exit ? 520 : 380, exit ? 3400 : 2600, 0.16, 0.7 * volume);
    });
    events.on('wormholeVanish', ({ x, exit, volume }) => {
      if (!kit.gate('wormholeVanish', 0.08)) return;
      const pan = kit.pan(x);
      if (!audio.sample('wormholeClose', { vol: 0.32 * volume, rate: exit ? 1.18 : 1, pan }))
        whoosh(pan, exit ? 2800 : 2200, exit ? 420 : 300, 0.07, 0.6 * volume);
    });
    events.on('wormholeCatch', ({ x, inside, volume }) => {
      if (!kit.gate('wormholeCatch', 0.08)) return;
      const pan = kit.pan(x) * 0.5;
      if (!audio.sample('wormholeCatch', { vol: 0.8 * volume, pan })) thump(pan, 0.3 * volume);
      if (volume <= 0) return;
      audio.sample('wormholePull', { vol: 0.6 * volume, offset: Math.max(0, PULL - inside) });
      audio.duckMusic(0.35, inside);
      audio.muffleMusic(320, inside, 0.15);
    });
    events.on('wormholeSpit', ({ x, volume }) => {
      if (!kit.gate('wormholeSpit', 0.08)) return;
      const pan = kit.pan(x) * 0.7;
      if (!audio.sample('wormholeSpit', { vol: 0.6 * volume, pan })) thump(pan, 0.34 * volume);
    });
  }

  frame(world: World): void {
    const w = world.wormholes;
    let level = w.aperture * HUM;
    if (w.phase === 'open' && !w.exit) {
      let near = 0;
      for (const b of world.balls.items)
        if (inPlay(b)) near = Math.max(near, 1 - Math.hypot(b.x - w.x, b.y - w.y) / NEAR);
      level += w.aperture * near * HUM_NEAR;
    }
    if (w.carried) level = Math.max(level, HUM_INSIDE);
    if (level > 0) this.kit.audio.setLoopPan('wormholeHum', w.phase === 'hidden' ? 0 : this.kit.pan(w.x), 0.1);
    const stepped = Math.round(level * w.settings.volume * 50) / 50;
    if (stepped === this.level) return;
    this.level = stepped;
    this.refresh(0.12);
  }

  refresh(fade: number): void {
    const kit = this.kit;
    kit.audio.setLoop('wormholeHum', kit.enabled() && !kit.hushed() ? this.level : 0, fade, 'sfx');
  }
}
