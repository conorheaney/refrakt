import type { AudioEngine } from '../../engine/audio/AudioEngine';
import type { EventBus } from '../../engine/core/EventBus';
import type { GameEvents } from '../events';
import type { World } from '../World';
import { hazardOf, type HazardDef, type WorldHazard } from './hazards';
import { IcicleSound } from './icicles/IcicleSound';
import { KrakenSound } from './kraken/KrakenSound';
import { ScarabSound } from './scarabs/ScarabSound';
import { SnakeSound } from './snakes/SnakeSound';
import { WispSound } from './wisps/WispSound';
import { WormholeSound } from './wormholes/WormholeSound';

/**
 * What the game's audio director (app/audio/AudioDirector.ts) hands each hazard's sound: the audio engine, whether
 * sound may play (not on the menu's demo) or is hushed (paused), a per-sound rate limit and the stereo position of a
 * playfield x. Shared with the director's own sounds, so a hazard's sounds are limited and silenced like theirs.
 */
export interface SoundKit {
  readonly audio: AudioEngine;
  /** False on the menu's demo: nothing plays. */
  enabled(): boolean;
  /** Paused: loops are silent until play resumes. */
  hushed(): boolean;
  /** Whether sound `key` may play now: sound is enabled and it last played at least `minInterval` seconds ago. */
  gate(key: string, minInterval: number): boolean;
  /** Stereo position of a playfield x. */
  pan(x: number): number;
}

/**
 * Each kind of hazard's sound, beside its code (snakes/SnakeSound.ts and so on): made once, it binds its own sounds to
 * the world's events, and declares the recordings it plays (loaded only for a world with that hazard).
 */
export interface HazardSound {
  /** Every frame, for sound that follows the hazard as it is (the wisps' whispers). */
  frame?(world: World): void;
  /** Sound was turned on or off, or the game paused or resumed: loops follow over `fade` seconds. */
  refresh?(fade: number): void;
}

export interface HazardSoundType {
  /** Recordings it plays (sources and licences: src/app/audio/SOUND_CREDITS.md), by name. */
  readonly samples: Readonly<Record<string, string>>;
  new (kit: SoundKit, events: EventBus<GameEvents>): HazardSound;
}

/** Each kind of hazard's sound, by the hazard a world names (AuthoredWorld.hazard). */
export const HAZARD_SOUNDS = {
  snakes: SnakeSound,
  icicles: IcicleSound,
  scarabs: ScarabSound,
  wisps: WispSound,
  wormholes: WormholeSound,
  kraken: KrakenSound,
} as const satisfies Record<WorldHazard, HazardSoundType>;

/**
 * The recordings a world's hazards play: loaded when one of its levels loads, so a player who never meets a snake
 * never downloads (or decodes) its hiss.
 */
export function hazardSamples(defs: readonly HazardDef[] | undefined): string[] {
  const names = new Set<string>();
  for (const def of defs ?? []) for (const name of Object.keys(HAZARD_SOUNDS[hazardOf(def)].samples)) names.add(name);
  return [...names];
}
