import type { WorldEntry } from '../../content/campaign';
import { AMBIENCE_TYPES } from '../../gameplay/ambience/ambienceTypes';
import { HAZARD_SOUNDS, hazardSamples } from '../../gameplay/hazards/hazardSounds';
import brickExplosion from '../../gameplay/bricks/sfx/brick-explosion.wav';
import bubblePop from '../../gameplay/powerups/sfx/bubble-pop.wav';
import refraktEnd from '../../gameplay/refrakt/sfx/refrakt-end.mp3';
import refraktHum from '../../gameplay/refrakt/sfx/refrakt-hum.mp3';
import refraktShatter from '../../gameplay/refrakt/sfx/refrakt-shatter.mp3';
import refraktStart from '../../gameplay/refrakt/sfx/refrakt-start.mp3';
import comboVoice from './sfx/combo-voice.mp3';
import refraktVoice from '../../gameplay/refrakt/sfx/refrakt-voice.mp3';
import rewardJingle from './sfx/reward-jingle.mp3';
import rewardOpen from './sfx/reward-open.mp3';
import rewardPing from './sfx/reward-ping.mp3';
import rewardRow from './sfx/reward-row.mp3';
import rewardStamp from './sfx/reward-stamp.mp3';
import rewardThud from './sfx/reward-thud.mp3';
import rewardTick from './sfx/reward-tick.wav';
import rewardTotal from './sfx/reward-total.mp3';

/**
 * Recorded effects any world can play (sources and licences: src/app/audio/SOUND_CREDITS.md), keyed by the name
 * AudioDirector plays. Each hazard's own are beside it (HAZARD_SOUNDS) and each ambience's beside it (AMBIENCE_TYPES).
 */
export const SAMPLE_URLS = {
  brickExplosion,
  bubblePop,
  comboVoice,
  refraktEnd,
  refraktHum,
  refraktShatter,
  refraktStart,
  refraktVoice,
  rewardJingle,
  rewardOpen,
  rewardPing,
  rewardRow,
  rewardStamp,
  rewardThud,
  rewardTick,
  rewardTotal,
} as const;

export type SampleName = keyof typeof SAMPLE_URLS;

/** The rewards screen's count (AudioDirector.rewardCue). */
export const REWARD_SAMPLES: readonly SampleName[] = [
  'rewardOpen',
  'rewardRow',
  'rewardTick',
  'rewardJingle',
  'rewardPing',
  'rewardThud',
  'rewardTotal',
  'rewardStamp',
];

/**
 * Sounds any world can play (the combo's voice, Refrakt's, an explosive brick's, a power-up's and the rewards screen's): loaded as
 * soon as audio starts.
 */
export const CORE_SAMPLES: readonly SampleName[] = [
  'refraktStart',
  'refraktEnd',
  'refraktHum',
  'refraktShatter',
  'refraktVoice',
  'comboVoice',
  'brickExplosion',
  'bubblePop',
  ...REWARD_SAMPLES,
];

/** The will-o'-the-wisps' sounds (also wanted by the wisp debug panel when it forces them on). */
export const WISP_SAMPLES: readonly string[] = Object.keys(HAZARD_SOUNDS.wisps.samples);

/**
 * The recorded sounds a world's hazards need beyond the core ones: loaded when one of its levels loads, so a
 * player who never meets a snake never downloads (or decodes) its hiss. Ambience loads its own the same way
 * (each ambience class's samples, in gameplay/ambience/).
 */
export function worldSamples(world: Pick<WorldEntry, 'hazards'>): string[] {
  return hazardSamples(world.hazards);
}

/**
 * Every recording a world can play: the core ones, its hazards' and its ambience's. When one of its levels loads,
 * these are kept and the rest let go (AudioEngine.retain), so only the world being played holds decoded audio.
 */
export function worldSounds(world: Pick<WorldEntry, 'hazards' | 'ambience'>): string[] {
  const names: string[] = [...CORE_SAMPLES, ...worldSamples(world)];
  if (world.ambience) names.push(...Object.keys(AMBIENCE_TYPES[world.ambience.kind].samples));
  return names;
}
