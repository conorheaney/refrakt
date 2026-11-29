import type { WorldEntry } from '../../content/campaign';
import { AMBIENCE_TYPES } from '../../gameplay/ambience/ambienceTypes';
import refraktEnd from '../../gameplay/refrakt/sfx/refrakt-end.mp3';
import refraktHum from '../../gameplay/refrakt/sfx/refrakt-hum.mp3';
import refraktShatter from '../../gameplay/refrakt/sfx/refrakt-shatter.mp3';
import refraktStart from '../../gameplay/refrakt/sfx/refrakt-start.mp3';
import scarabCrunch from '../../gameplay/hazards/scarabs/sfx/scarab-crunch.wav';
import snakeBite from '../../gameplay/hazards/snakes/sfx/snake-bite.wav';
import snakeRattle from '../../gameplay/hazards/snakes/sfx/snake-rattle.wav';
import snakeStrike from '../../gameplay/hazards/snakes/sfx/snake-strike.wav';
import wispArrive from '../../gameplay/hazards/wisps/sfx/wisp-arrive.mp3';
import wispDissolve from '../../gameplay/hazards/wisps/sfx/wisp-dissolve.mp3';
import wispHover from '../../gameplay/hazards/wisps/sfx/wisp-hover.mp3';
import wispPull from '../../gameplay/hazards/wisps/sfx/wisp-pull.mp3';

/** Recorded effects (sources and licences: src/app/audio/SOUND_CREDITS.md), keyed by the name AudioDirector plays. */
export const SAMPLE_URLS = {
  refraktEnd,
  refraktHum,
  refraktShatter,
  refraktStart,
  scarabCrunch,
  snakeBite,
  snakeRattle,
  snakeStrike,
  wispArrive,
  wispDissolve,
  wispHover,
  wispPull,
} as const;

export type SampleName = keyof typeof SAMPLE_URLS;

/** Sounds any world can play (Refrakt's): loaded as soon as audio starts. */
export const CORE_SAMPLES: readonly SampleName[] = ['refraktStart', 'refraktEnd', 'refraktHum', 'refraktShatter'];

/** The will-o'-the-wisps' sounds (also wanted by the wisp debug panel when it forces wisps on in any world). */
export const WISP_SAMPLES: readonly SampleName[] = ['wispArrive', 'wispDissolve', 'wispHover', 'wispPull'];

/**
 * The recorded sounds a world's hazards need beyond the core ones: loaded when one of its levels loads, so a
 * player who never meets a snake never downloads (or decodes) its hiss. Ambience loads its own the same way
 * (each ambience class's samples, in gameplay/ambience/).
 */
export function worldSamples(world: Pick<WorldEntry, 'hazards'>): SampleName[] {
  const names = new Set<SampleName>();
  for (const hazard of world.hazards ?? []) {
    if (hazard.kind === 'snake')
      for (const name of ['snakeBite', 'snakeRattle', 'snakeStrike'] as const) names.add(name);
    if (hazard.kind === 'scarabs') names.add('scarabCrunch');
    if (hazard.kind === 'wisps') for (const name of WISP_SAMPLES) names.add(name);
  }
  return [...names];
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
