import { expect, it } from 'vitest';
import { CORE_SAMPLES, SAMPLE_URLS, worldSamples, worldSounds, type SampleName } from '../src/app/audio/samples';
import { AMBIENCE_TYPES } from '../src/gameplay/ambience/ambienceTypes';
import { SHIPPED_CAMPAIGN } from './support/worlds';

const byWorld = Object.fromEntries(SHIPPED_CAMPAIGN.worlds.map((w) => [w.def.name, worldSamples(w).sort()]));

it("loads each world's hazard sounds with it, and only those", () => {
  expect(byWorld['Jungle Ruins']).toEqual(['snakeBite', 'snakeRattle', 'snakeStrike']);
  expect(byWorld['Pharoughs Tomb']).toEqual(['scarabCrunch']);
  expect(byWorld['Verdant Hollow']).toEqual(['wispArrive', 'wispDissolve', 'wispHover', 'wispPull']);
  for (const name of ['Frozen Sanctuary', 'Outer Space', 'Sunken Citadel', 'Volcanic Forge'])
    expect(byWorld[name]).toEqual([]);
});

it('gives every recorded sound a reason to load (core, or a hazard that uses it)', () => {
  const covered = new Set<SampleName>(CORE_SAMPLES);
  const world = { hazards: [{ kind: 'snake' }, { kind: 'scarabs' }, { kind: 'wisps' }] } as unknown as Parameters<
    typeof worldSamples
  >[0];
  for (const name of worldSamples(world)) covered.add(name);
  expect([...covered].sort()).toEqual(Object.keys(SAMPLE_URLS).sort());
});

it("keeps each ambience's recordings with the ambience, under names no other sound uses", () => {
  const names = Object.values(AMBIENCE_TYPES).flatMap((w) => Object.keys(w.samples));
  expect(new Set(names).size).toBe(names.length);
  for (const name of names) expect(name in SAMPLE_URLS).toBe(false);
  expect(Object.keys(AMBIENCE_TYPES.rain.samples).sort()).toEqual(
    ['rainHeavy', 'thunderClose', 'thunderDistant1', 'thunderDistant2'].sort(),
  );
  expect(Object.keys(AMBIENCE_TYPES.snow.samples)).toEqual(['winterStorm']);
  expect(Object.keys(AMBIENCE_TYPES.dust.samples)).toEqual(['stoneGate']);
  expect(Object.keys(AMBIENCE_TYPES.fog.samples).sort()).toEqual(
    ['bellToll', 'fogDrone', 'foghornEcho', 'foghornFar', 'whispers'].sort(),
  );
});

it("keeps a world's core, hazard and ambience recordings while it is played, and no other world's", () => {
  const sounds = (name: string) => worldSounds(SHIPPED_CAMPAIGN.worlds.find((w) => w.def.name === name)!).sort();
  expect(sounds('Verdant Hollow')).toEqual(
    [...CORE_SAMPLES, ...byWorld['Verdant Hollow'], ...Object.keys(AMBIENCE_TYPES.fog.samples)].sort(),
  );
  expect(sounds('Outer Space')).toEqual([...CORE_SAMPLES].sort());
  expect(sounds('Jungle Ruins')).not.toContain('fogDrone');
});
