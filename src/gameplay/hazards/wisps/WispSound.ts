import type { World } from '../../World';
import type { HazardSound, SoundKit } from '../hazardSounds';
import wispWhispers from './sfx/whispers.mp3';

/**
 * The whispers' level with one wisp fully out, the most they rise to with more, and how much a wisp pulling the ball
 * adds.
 */
const WISP_WHISPERS = 0.3;
const WISP_WHISPERS_MOST = 0.5;
const WISP_WHISPERS_PULL = 0.2;

/**
 * Will-o'-the-wisps' sound: one recording of whispers, looped, that follows them each frame. It fades in as they
 * appear, grows with more of them and with a pull, follows them across the stereo field, and fades away as they
 * dissolve. They make no other sound: arriving, pulling and dissolving are carried by the whispers.
 */
export class WispSound implements HazardSound {
  static readonly samples = { wispWhispers };

  /** The whispers as last asked for (before sound being off or paused), in steps of 1/50. */
  private level = 0;

  constructor(private readonly kit: SoundKit) {}

  frame(world: World): void {
    const wisps = world.wisps;
    let presence = 0;
    let pull = 0;
    let x = 0;
    for (const w of wisps.items) {
      if (!w.active) continue;
      presence += w.presence;
      x += w.x * w.presence;
      pull = Math.max(pull, w.influence);
    }
    this.hear(presence, pull, presence > 0 ? x / presence : 0, wisps.settings.volume);
  }

  /**
   * How much of them there is (the sum of their presences, 0-1 each), how hard the strongest is pulling (0-1), where
   * they are on average (x) and their world's wisp volume.
   */
  hear(presence: number, pull: number, x: number, volume: number): void {
    const level =
      presence > 0 ? Math.min(WISP_WHISPERS_MOST, WISP_WHISPERS * Math.sqrt(presence)) + pull * WISP_WHISPERS_PULL : 0;
    if (presence > 0) this.kit.audio.setLoopPan('wispWhispers', this.kit.pan(x));
    const stepped = Math.round(level * volume * 50) / 50;
    if (stepped === this.level) return;
    this.level = stepped;
    this.refresh(0.6);
  }

  refresh(fade: number): void {
    const kit = this.kit;
    kit.audio.setLoop('wispWhispers', kit.enabled() && !kit.hushed() ? this.level : 0, fade, 'sfx');
  }
}
