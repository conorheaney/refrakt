import type { WorldEntry } from '../../content/campaign';
import { AMBIENCE_TYPES } from '../../gameplay/ambience/ambienceTypes';
import { HAZARD_SOUNDS, hazardSamples } from '../../gameplay/hazards/hazardSounds';
import refraktEnd from '../../gameplay/refrakt/sfx/refrakt-end.mp3';
import refraktHum from '../../gameplay/refrakt/sfx/refrakt-hum.mp3';
import refraktShatter from '../../gameplay/refrakt/sfx/refrakt-shatter.mp3';
import refraktStart from '../../gameplay/refrakt/sfx/refrakt-start.mp3';

/**
 * Recorded effects any world can play (sources and licences: src/app/audio/SOUND_CREDITS.md), keyed by the name
 * AudioDirector plays. Each hazard's own are beside it (HAZARD_SOUNDS) and each ambience's beside it (AMBIENCE_TYPES).
 */
export const SAMPLE_URLS = {
  refraktEnd,
  refraktHum,
  refraktShatter,
  refraktStart,
} as const;

export type SampleName = keyof typeof SAMPLE_URLS;

/** Sounds any world can play (Refrakt's): loaded as soon as audio starts. */
export const CORE_SAMPLES: readonly SampleName[] = ['refraktStart', 'refraktEnd', 'refraktHum', 'refraktShatter'];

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
